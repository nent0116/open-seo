import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { downloadFile } from "@/client/lib/download";
import { exportTableToSheets } from "@/client/lib/exportToSheets";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  fetchAllExportRows,
  exportRows,
  type ExportFormat,
} from "./exportRows";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/client/lib/download", () => ({ downloadFile: vi.fn() }));
vi.mock("@/client/lib/exportToSheets", () => ({
  exportTableToSheets: vi.fn(),
}));
vi.mock("@/client/lib/posthog", () => ({ captureClientEvent: vi.fn() }));

const writeText = vi.fn();

describe("exportRows", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { clipboard: { writeText } });
  });

  it.each<ExportFormat>(["csv", "excel", "json", "copy-json", "sheets"])(
    "refuses to export zero rows as %s",
    async (format) => {
      await exportRows({
        format,
        feature: "test",
        headers: ["キーワード"],
        rows: [],
        filename: "empty",
      });

      expect(toast.error).toHaveBeenCalledWith("出力するデータがありません");
      expect(downloadFile).not.toHaveBeenCalled();
      expect(exportTableToSheets).not.toHaveBeenCalled();
      expect(writeText).not.toHaveBeenCalled();
      expect(captureClientEvent).not.toHaveBeenCalled();
    },
  );

  it.each(["csv", "excel"] as const)(
    "downloads %s with a UTF-8 BOM for Japanese text",
    async (format) => {
      await exportRows({
        format,
        feature: "domain_overview",
        headers: ["キーワード"],
        rows: [["日本語の検索"]],
        filename: "openseo.so-keywords",
      });

      expect(downloadFile).toHaveBeenCalledWith(
        '\uFEFF"キーワード"\n"日本語の検索"',
        `openseo.so-keywords.${format === "excel" ? "xls" : "csv"}`,
        "text/csv",
      );
      expect(captureClientEvent).toHaveBeenCalledWith("data:export", {
        source_feature: "domain_overview",
        format,
        result_count: 1,
      });
    },
  );
});

describe("fetchAllExportRows", () => {
  it("rejects overlapping pages even when the total matches", async () => {
    const pages = [
      { rows: ["a", "b"], hasMore: true, totalCount: 3 },
      { rows: ["b"], hasMore: false, totalCount: 3 },
    ];
    await expect(
      fetchAllExportRows(async (page) => pages[page - 1], {
        pageSize: 2,
        signal: new AbortController().signal,
        onProgress: vi.fn(),
        rowKey: (domain) => domain,
      }),
    ).rejects.toThrow("ページ間でデータが重複");
  });

  it("rejects a short intermediate page before skipping a fixed offset", async () => {
    const fetchPage = vi.fn(async () => ({
      rows: [1],
      hasMore: true,
      totalCount: 3,
    }));
    await expect(
      fetchAllExportRows(fetchPage, {
        pageSize: 2,
        signal: new AbortController().signal,
        onProgress: vi.fn(),
      }),
    ).rejects.toThrow("取得件数が一致しません");
    expect(fetchPage).toHaveBeenCalledOnce();
  });

  it("checks the first known total even when the last page omits it", async () => {
    const pages = [
      { rows: [1, 2], hasMore: true, totalCount: 4 },
      { rows: [3], hasMore: false, totalCount: null },
    ];
    await expect(
      fetchAllExportRows(async (page) => pages[page - 1]),
    ).rejects.toThrow("取得件数が一致しません");
  });

  it("reports completed rows and stops if cancelled during the next request", async () => {
    const controller = new AbortController();
    const onProgress = vi.fn();
    const fetchPage = vi.fn(async (page: number) => {
      if (page === 2) controller.abort();
      return { rows: [page], hasMore: page < 3 };
    });
    await expect(
      fetchAllExportRows(fetchPage, {
        pageSize: 1,
        signal: controller.signal,
        onProgress,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(1);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });
});
