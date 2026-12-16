import { describe, expect, it } from "vitest";
import { buildCsv } from "@/client/lib/csv";
import type { BacklinksRow, ReferringDomainRow } from "./backlinksPageTypes";
import {
  fetchBacklinkExportRows,
  buildBacklinksTabFilename,
  buildBacklinksTabExport,
} from "./export";

function makeBacklinkRow(overrides: Partial<BacklinksRow> = {}): BacklinksRow {
  return {
    domainFrom: "example.org",
    urlFrom: "https://example.org/post",
    urlTo: "https://example.com/path",
    anchor: "Example",
    itemType: "organic",
    isDofollow: true,
    relAttributes: ["noopener", "noreferrer"],
    rank: 123,
    domainFromRank: 45,
    pageFromRank: 12,
    spamScore: 10,
    firstSeen: "2025-01-01",
    lastSeen: "2025-01-15",
    isLost: false,
    isBroken: false,
    linksCount: 2,
    ...overrides,
  };
}

function makeReferringDomainRow(
  overrides: Partial<ReferringDomainRow> = {},
): ReferringDomainRow {
  return {
    domain: "source.com",
    backlinks: 12,
    referringPages: 7,
    rank: 101,
    spamScore: 4,
    firstSeen: "2024-05-10",
    brokenBacklinks: 1,
    brokenPages: 0,
    ...overrides,
  };
}

function buildTabCsv(
  ...args: Parameters<typeof buildBacklinksTabExport>
): string {
  const { headers, rows } = buildBacklinksTabExport(...args);
  return buildCsv(headers, rows);
}

describe("buildBacklinksTabFilename", () => {
  it("normalizes the target into the filename per tab", () => {
    expect(
      buildBacklinksTabFilename("backlinks", "https://Example.com/path?q=1"),
    ).toBe("backlinks-backlinks-example.com-path-q-1");
    expect(buildBacklinksTabFilename("domains", "Example.com")).toBe(
      "backlinks-referring-domains-example.com",
    );
    expect(buildBacklinksTabFilename("pages", "docs.example.com")).toBe(
      "backlinks-top-pages-docs.example.com",
    );
  });
});

describe("buildBacklinksTabExport", () => {
  it("builds backlinks csv with backlink-specific columns", () => {
    const content = buildTabCsv({
      tab: "backlinks",
      rows: {
        backlinks: [makeBacklinkRow()],
        referringDomains: [],
        topPages: [],
      },
    });

    expect(content).toContain('"ドメイン","リンク元URL","リンク先URL"');
    expect(content).toContain('"example.org"');
    expect(content).toContain('"noopener, noreferrer"');
  });

  it("builds referring domains csv", () => {
    const content = buildTabCsv({
      tab: "domains",
      rows: {
        backlinks: [],
        referringDomains: [makeReferringDomainRow()],
        topPages: [],
      },
    });

    expect(content).toContain('"ドメイン","被リンク","参照元ページ"');
    expect(content).toContain('"source.com"');
  });

  it("builds top pages csv", () => {
    const content = buildTabCsv({
      tab: "pages",
      rows: {
        backlinks: [],
        referringDomains: [],
        topPages: [
          {
            page: "https://docs.example.com/start",
            backlinks: 22,
            referringDomains: 9,
            rank: 88,
            brokenBacklinks: 0,
          },
        ],
      },
    });

    expect(content).toContain(
      '"ページ","被リンク","参照元ドメイン","ランク","リンク切れの被リンク"',
    );
    expect(content).toContain('"https://docs.example.com/start"');
  });
});

describe("fetchBacklinkExportRows", () => {
  const options = {
    pageSize: 1,
    signal: new AbortController().signal,
    onProgress: () => {},
  };

  it("continues past the provider offset limit using each previous token", async () => {
    const totalCount = 20201;
    const rows = await fetchBacklinkExportRows(
      async (page, token) => {
        expect(token).toBe(page === 1 ? undefined : String(page - 1));
        const start = (page - 1) * 200;
        return {
          rows: Array.from(
            { length: Math.min(200, totalCount - start) },
            (_, i) => makeBacklinkRow({ domainFrom: `source${start + i}.org` }),
          ),
          totalCount,
          hasMore: start + 200 < totalCount,
          searchAfterToken: String(page),
        };
      },
      "one_per_domain",
      { ...options, pageSize: 200 },
    );
    expect(rows).toHaveLength(totalCount);
    expect(rows.at(-1)?.domainFrom).toBe("source20200.org");
  });

  it("rejects a repeated source page even if the representative link changed", async () => {
    await expect(
      fetchBacklinkExportRows(
        async (page) => ({
          rows: [
            makeBacklinkRow({
              urlTo: `https://target.org/${page}`,
              anchor: String(page),
            }),
          ],
          totalCount: 2,
          hasMore: page === 1,
          searchAfterToken: "next",
        }),
        "as_is",
        options,
      ),
    ).rejects.toThrow("ページ間でデータが重複");
  });

  it.each([undefined, "stuck"])(
    "stops on a missing or repeated cursor (%s)",
    async (token) => {
      await expect(
        fetchBacklinkExportRows(
          async (page) => ({
            rows: [makeBacklinkRow({ domainFrom: `source${page}.org` })],
            totalCount: 3,
            hasMore: page < 3,
            searchAfterToken: token,
          }),
          "one_per_domain",
          options,
        ),
      ).rejects.toThrow("被リンクの続きを取得できません");
    },
  );
});
