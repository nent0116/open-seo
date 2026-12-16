import { toast } from "sonner";
import { buildCsv, type CsvValue } from "@/client/lib/csv";
import { downloadFile } from "@/client/lib/download";
import { exportTableToSheets } from "@/client/lib/exportToSheets";
import { captureClientEvent } from "@/client/lib/posthog";
import { copyText } from "@/client/lib/clipboard";

export type ExportFormat = "csv" | "excel" | "json" | "copy-json" | "sheets";

export class ExportConsistencyError extends Error {}

export type ExportControls = {
  refresh?: boolean;
  signal: AbortSignal;
  onProgress: (count: number) => void;
};

export async function fetchAllExportRows<T>(
  fetchPage: (
    page: number,
  ) => Promise<{ rows: T[]; hasMore: boolean; totalCount?: number | null }>,
  options?: ExportControls & {
    pageSize: number;
    expectedTotal?: number | null;
    rowKey?: (row: T) => string | null | undefined;
  },
) {
  const rows: T[] = [];
  const seen = new Set<string>();
  let expected = options?.expectedTotal ?? undefined;
  for (let page = 1; ; page++) {
    options?.signal.throwIfAborted();
    const result = await fetchPage(page);
    options?.signal.throwIfAborted();
    expected ??= result.totalCount ?? undefined;
    rows.push(...result.rows);

    // Fixed-offset pagination skips rows after a short non-final page.
    if (
      (result.hasMore && options && result.rows.length !== options.pageSize) ||
      (result.totalCount != null && result.totalCount !== expected) ||
      (!result.hasMore && expected != null && rows.length !== expected)
    ) {
      throw new ExportConsistencyError("取得件数が一致しません。");
    }
    // Only compare pages. Identical links within one provider response can be legitimate.
    if (options?.rowKey) {
      const keys = result.rows.map(options.rowKey);
      for (const key of keys) {
        if (key && seen.has(key)) {
          throw new ExportConsistencyError("ページ間でデータが重複しました。");
        }
      }
      for (const key of keys) {
        if (key) seen.add(key);
      }
    }
    options?.onProgress(rows.length);
    if (!result.hasMore) return rows;
    if (!result.rows.length) throw new Error("全件を取得できませんでした。");
  }
}

/**
 * One entry point for every table export, so each format shares the empty
 * check and the analytics event.
 */
export async function exportRows(args: {
  format: ExportFormat;
  /** PostHog `source_feature`. */
  feature: string;
  headers: string[];
  rows: CsvValue[][];
  /** File name without the extension. */
  filename: string;
  /** Records for the JSON formats. Defaults to `rows` keyed by `headers`. */
  records?: unknown[];
  /** Set when the export is the user's row selection. */
  scope?: "selection";
}): Promise<void> {
  const { format, feature, headers, rows, filename, scope } = args;
  if (rows.length === 0) {
    toast.error("出力するデータがありません");
    return;
  }

  // Sheets fires its own `data:export_sheets` event.
  if (format === "sheets") {
    await exportTableToSheets({ headers, rows, feature });
    return;
  }

  const records =
    args.records ??
    rows.map((row) =>
      Object.fromEntries(headers.map((header, i) => [header, row[i]])),
    );

  if (format === "copy-json") {
    try {
      await copyText(JSON.stringify(records, null, 2));
      toast.success("データをコピーしました");
    } catch {
      toast.error("クリップボードにコピーできませんでした");
      return;
    }
  } else if (format === "json") {
    downloadFile(
      JSON.stringify(records, null, 2),
      `${filename}.json`,
      "application/json",
    );
  } else {
    // "Excel" is the same CSV with an .xls extension, which Excel opens.
    downloadFile(
      // Excel needs a BOM to recognize Japanese text as UTF-8.
      `\uFEFF${buildCsv(headers, rows)}`,
      `${filename}.${format === "excel" ? "xls" : "csv"}`,
      "text/csv",
    );
  }

  captureClientEvent("data:export", {
    source_feature: feature,
    format,
    result_count: rows.length,
    scope,
  });
}
