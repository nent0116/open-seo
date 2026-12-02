import { z } from "zod";
import { SERP_ANALYSIS_DEPTH } from "@/server/lib/dataforseo";
import { buildCacheKey } from "@/server/lib/r2-cache";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta } from "@/server/mcp/context";
import {
  serpSchema,
  type serpItemSchema,
  type paaQuestionSchema,
} from "@/shared/mcp-contracts";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { resolveMarket } from "@/shared/keyword-locations";
import { assertLocalResearchLocation } from "@/server/features/keywords/services/research/local-volume";
import { readSerps } from "@/server/features/keywords/services/research/serpReads";
import { toolErrorMessage } from "@/server/mcp/tool-error-message";
import {
  formatMcpTable,
  sectionTableBudget,
  truncatedCell,
  type McpTableColumn,
} from "@/server/mcp/table";
import {
  languageCodeSchema,
  locationCodeSchema,
  projectIdSchema,
} from "@/server/mcp/schemas";

const providerQuestionSchema = z.object({
  title: z.string().trim().min(1),
  expanded_element: z.array(z.unknown()).nullish(),
});
const providerSourceSchema = z.object({
  title: z.string().nullish(),
  url: z.string().trim().min(1),
});
const providerAnswerSchema = z.object({
  description: z.string().nullish(),
  text: z.string().nullish(),
  markdown: z.string().nullish(),
  title: z.string().nullish(),
  url: z.string().nullish(),
  references: z.array(z.unknown()).nullish(),
  items: z.array(z.unknown()).nullish(),
  components: z.array(z.unknown()).nullish(),
});

// PAA may already contain a regular snippet or a nested AI answer. Only read
// what the original SERP returned; never expand questions or fetch source URLs.
function readPaaAnswers(
  elements: unknown[],
): z.infer<typeof paaQuestionSchema>["answers"] {
  return elements.flatMap((element) => {
    const parsed = providerAnswerSchema.safeParse(element);
    if (!parsed.success) return [];
    const answer = parsed.data;
    const text =
      answer.description?.trim() ||
      answer.text?.trim() ||
      answer.markdown?.trim() ||
      null;
    const sources = [answer, ...(answer.references ?? [])].flatMap((source) => {
      const parsedSource = providerSourceSchema.safeParse(source);
      return parsedSource.success
        ? [
            {
              title: parsedSource.data.title ?? null,
              url: parsedSource.data.url,
            },
          ]
        : [];
    });
    return [
      ...(text || sources.length ? [{ text, sources }] : []),
      ...readPaaAnswers([
        ...(answer.items ?? []),
        ...(answer.components ?? []),
      ]),
    ];
  });
}

function readPaaQuestions(items: unknown): z.infer<typeof paaQuestionSchema>[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const parsed = providerQuestionSchema.safeParse(item);
    return parsed.success
      ? [
          {
            question: parsed.data.title,
            answers: readPaaAnswers(parsed.data.expanded_element ?? []),
          },
        ]
      : [];
  });
}

type SerpItem = z.infer<typeof serpItemSchema>;

// `type` is load-bearing: the advanced SERP is a mixed list, so without it a
// featured_snippet or people_also_ask row (which has no domain/title/url) reads
// as an unlabeled organic position. Snippets are trimmed so the prose column
// can't dominate the table — the full text stays in structuredContent.
const SERP_ITEM_COLUMNS: McpTableColumn<SerpItem>[] = [
  { header: "position", value: (item) => item.position },
  { header: "type", value: (item) => item.type },
  { header: "domain", value: (item) => item.domain },
  { header: "title", value: (item) => item.title },
  { header: "url", value: (item) => item.url },
  {
    header: "description",
    value: (item) => item.description,
    format: truncatedCell(120),
  },
];

const querySchema = z.object({
  keyword: z.string().min(1).describe("Search query to fetch the SERP for."),
  locationCode: locationCodeSchema.optional(),
  languageCode: languageCodeSchema.optional(),
  locationName: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional city, county, or region inside the query's country, for a local SERP. Call search_serp_locations first and pass its locationName verbatim. Same price as a national SERP.",
    ),
  device: z
    .enum(["desktop", "mobile"])
    .optional()
    .describe(
      "Device to fetch the SERP for, default desktop. Use mobile to compare against a mobile rank tracker. Same price.",
    ),
});

const inputSchema = {
  projectId: projectIdSchema,
  includePaa: z
    .boolean()
    .optional()
    .describe(
      "Include People Also Ask questions, available answer snippets, and source URLs from the same SERP response. Default false. No extra clicks or API requests; answers may be empty. Shares the same cached SERP reads as the default output.",
    ),
  queries: z
    .array(querySchema)
    .min(1)
    .max(10)
    .describe(
      "1-10 queries. Bulk-friendly — prefer this over multiple single-query calls.",
    ),
  depth: z
    .number()
    .int()
    .min(10)
    .max(100)
    .multipleOf(10)
    .optional()
    .describe(
      "How many Google results to read per keyword — a multiple of 10 from 10 to 100, default 10 (page 1). Google has no offset, so a deeper read re-fetches the top too: each additional 10 adds ~1.2 credits per keyword. Only raise it when you need ranks past page 1.",
    ),
  finalUrls: z
    .boolean()
    .optional()
    .describe(
      "Set true to get each result's page URL instead of a google.com/goto redirect. The search then takes a few minutes instead of seconds: the first call starts it and answers that it is still running, and the same call again 2-3 minutes later returns the results at no extra charge. For batch jobs, not while someone waits. Costs about half the credits.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const getSerpResultsTool = {
  name: "get_serp_results",
  config: {
    title: "Get Google SERP results",
    description:
      "Get live Google organic search results for 1-10 keywords. Use it to see who ranks for a query, verify competitors, compare SERPs across keywords, or gather source URLs before content planning. Rows come in page order, and `position` is a site's organic position. Google sometimes serves automated searches a page that leaves out sites that really rank; each search is checked for that and repaired, so expect 10-30 seconds. `url` can be a google.com/goto redirect that a plain fetch won't follow; `domain` is the reliable field, and finalUrls returns the page URLs for a job that can wait a few minutes. Costs ~4 credits per keyword at the default depth 10, and each additional 10 of depth adds ~1.2. Repeating the same call within 12 hours returns the same results at no charge, so if a response is lost or a keyword is still running, wait a minute and repeat it. Per-keyword errors don't fail the batch. For a site's position over time, use get_rank_tracker or get_search_console_performance.",
    inputSchema,
    outputSchema: serpSchema,
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const depth = args.depth ?? SERP_ANALYSIS_DEPTH;
    const lookups = await Promise.all(
      args.queries.map(async (q) => {
        try {
          const market = resolveMarket(q, context.project);
          const device = q.device ?? "desktop";
          if (q.locationName) {
            await assertLocalResearchLocation(
              market.locationCode,
              q.locationName,
            );
          }
          return {
            ok: true as const,
            keyword: q.keyword,
            scope: { ...market, locationName: q.locationName, device },
            query: {
              keyword: q.keyword,
              ...market,
              locationName: q.locationName,
              depth,
              device,
              finalUrls: args.finalUrls,
            },
            receiptKey: await buildCacheKey("mcp:serp-reads", {
              organizationId: context.billing.organizationId,
              projectId: args.projectId,
              keyword: q.keyword,
              ...market,
              locationName: q.locationName,
              depth,
              device,
              // Only when set, so a call without it keeps its receipt key.
              ...(args.finalUrls && { finalUrls: true }),
            }),
          };
        } catch (error) {
          return { ok: false as const, keyword: q.keyword, error };
        }
      }),
    );

    const requests = lookups.flatMap((lookup) => (lookup.ok ? [lookup] : []));
    const outcomes = await readSerps(context.billing, requests);

    const results = lookups.map((lookup) => {
      if (!lookup.ok) {
        return {
          keyword: lookup.keyword,
          ok: false as const,
          error: toolErrorMessage(lookup.error),
        };
      }
      const outcome = outcomes[requests.indexOf(lookup)];
      if (outcome.status === "failed") {
        return {
          keyword: lookup.keyword,
          ok: false as const,
          error: toolErrorMessage(outcome.error),
        };
      }
      if (outcome.status === "processing") {
        return {
          keyword: lookup.keyword,
          ok: false as const,
          error: args.finalUrls
            ? "Reading final URLs takes a few minutes. Call get_serp_results again with the same arguments in 2-3 minutes to collect this search at no extra charge."
            : "This search is still running. Call get_serp_results again with the same arguments in about a minute to collect it at no extra charge.",
        };
      }
      return {
        keyword: lookup.keyword,
        ok: true as const,
        // Trim noise — return only essentials per item.
        items: outcome.items.map((item) => ({
          type: item.type,
          position: item.type === "organic" ? (item.rank_group ?? null) : null,
          title: item.title ?? null,
          url: item.url ?? null,
          domain: item.domain ?? null,
          description: item.description ?? null,
          ...(args.includePaa && item.type === "people_also_ask"
            ? { questions: readPaaQuestions(item.items) }
            : {}),
        })),
        ...lookup.scope,
      };
    });

    const okCount = results.filter((r) => r.ok).length;
    // One budget for the whole response: ten queries split it, so a 10 × depth
    // 100 call can't render 300k characters of text.
    const budget = sectionTableBudget(results.length);
    const text =
      results
        .map((r) => {
          if (!r.ok) {
            return `"${r.keyword}": FAILED — ${r.error}`;
          }
          if (r.items.length === 0) {
            return `"${r.keyword}" (0 results)`;
          }
          const questions = r.items.flatMap((item) => item.questions ?? []);
          const tableBudget = Math.floor(budget / (questions.length ? 2 : 1));
          const paaText = questions.length
            ? `\n\nPeople Also Ask:\n${formatMcpTable(
                questions,
                [
                  { header: "question", value: (q) => q.question },
                  { header: "answers", value: (q) => q.answers },
                ],
                tableBudget,
              )}`
            : "";
          return `"${r.keyword}" (${r.items.length} results):\n${formatMcpTable(r.items, SERP_ITEM_COLUMNS, tableBudget)}${paaText}`;
        })
        .join("\n\n") +
      `\n\n${okCount} of ${results.length} queries succeeded.`;

    return mcpResponse({
      text,
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/keywords`,
      ),
      structuredContent: { results },
    });
  }),
};
