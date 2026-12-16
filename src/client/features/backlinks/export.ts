import {
  fetchAllExportRows,
  type ExportControls,
} from "@/client/lib/exportRows";
import type { CsvValue } from "@/client/lib/csv";
import type {
  BacklinksRow,
  BacklinksSearchState,
  BacklinksTabRows,
} from "./backlinksPageTypes";

export function fetchBacklinkExportRows(
  fetchPage: (
    page: number,
    token?: string,
  ) => Promise<{
    rows: BacklinksRow[];
    totalCount: number | null;
    hasMore: boolean;
    searchAfterToken?: string;
  }>,
  mode: "one_per_domain" | "as_is",
  options: ExportControls & { pageSize: number },
) {
  let token: string | undefined;
  const usedTokens = new Set<string>();
  return fetchAllExportRows(
    async (page) => {
      const result = await fetchPage(page, token);
      if (result.hasMore) {
        token = result.searchAfterToken;
        if (!token || usedTokens.has(token)) {
          throw new Error(
            "被リンクの続きを取得できません。再度エクスポートしてください。",
          );
        }
        usedTokens.add(token);
      }
      return result;
    },
    {
      ...options,
      // DataForSEO returns one representative link per source page in as_is mode.
      rowKey: (row) =>
        mode === "one_per_domain" ? row.domainFrom?.toLowerCase() : row.urlFrom,
    },
  );
}

/** Builds the export table for the active tab, matching the on-screen table. */
export function buildBacklinksTabExport(args: {
  tab: BacklinksSearchState["tab"];
  rows: BacklinksTabRows;
}): { headers: string[]; rows: CsvValue[][] } {
  const { tab, rows } = args;

  if (tab === "backlinks") {
    return {
      headers: [
        "ドメイン",
        "リンク元URL",
        "リンク先URL",
        "アンカーテキスト",
        "種類",
        "Dofollow",
        "rel属性",
        "ドメインランク",
        "リンク元ページランク",
        "リンク先ランク",
        "スパムスコア",
        "初回検出日",
        "最終検出日",
        "消失",
        "リンク切れ",
        "リンク数",
      ],
      rows: rows.backlinks.map((row) => [
        row.domainFrom,
        row.urlFrom,
        row.urlTo,
        row.anchor,
        row.itemType,
        row.isDofollow,
        row.relAttributes.join(", "),
        row.domainFromRank,
        row.pageFromRank,
        row.rank,
        row.spamScore,
        row.firstSeen,
        row.lastSeen,
        row.isLost,
        row.isBroken,
        row.linksCount,
      ]),
    };
  }

  if (tab === "domains") {
    return {
      headers: [
        "ドメイン",
        "被リンク",
        "参照元ページ",
        "ランク",
        "スパムスコア",
        "初回検出日",
        "リンク切れの被リンク",
        "リンク切れのページ",
      ],
      rows: rows.referringDomains.map((row) => [
        row.domain,
        row.backlinks,
        row.referringPages,
        row.rank,
        row.spamScore,
        row.firstSeen,
        row.brokenBacklinks,
        row.brokenPages,
      ]),
    };
  }

  return {
    headers: [
      "ページ",
      "被リンク",
      "参照元ドメイン",
      "ランク",
      "リンク切れの被リンク",
    ],
    rows: rows.topPages.map((row) => [
      row.page,
      row.backlinks,
      row.referringDomains,
      row.rank,
      row.brokenBacklinks,
    ]),
  };
}

export function buildBacklinksTabFilename(
  tab: BacklinksSearchState["tab"],
  target: string,
) {
  const tabPrefix =
    tab === "backlinks"
      ? "backlinks"
      : tab === "domains"
        ? "referring-domains"
        : "top-pages";
  const normalizedTarget = target
    .toLowerCase()
    .trim()
    .replace(/https?:\/\//g, "")
    .replace(/[^a-z0-9.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return `backlinks-${tabPrefix}${normalizedTarget ? `-${normalizedTarget}` : ""}`;
}
