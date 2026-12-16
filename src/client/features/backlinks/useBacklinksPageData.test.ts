import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  buildPageResult,
  mapBacklinksRows,
} from "@/server/features/backlinks/services/backlinksRowMappers";
import { getBacklinksRows } from "@/serverFunctions/backlinks";
import { ExportConsistencyError } from "@/client/lib/exportRows";
import { useBacklinksFilters } from "./useBacklinksFilters";
import { useBacklinksPageData } from "./useBacklinksPageData";

vi.mock("@/serverFunctions/backlinks", () => ({ getBacklinksRows: vi.fn() }));

function renderTable(client: QueryClient, page: number, pageSize: number) {
  let data!: ReturnType<typeof useBacklinksPageData>;
  function Table() {
    data = useBacklinksPageData({
      projectId: "project",
      filters: useBacklinksFilters(),
      searchState: {
        target: "example.com",
        scope: "domain",
        tab: "backlinks",
        page,
        pageSize,
      },
    });
    return null;
  }
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(Table)),
  );
  return data;
}

function block(page: number, totalCount: number) {
  const offset = (page - 1) * 200;
  const rows = mapBacklinksRows(
    Array.from({ length: Math.min(200, totalCount - offset) }, (_, i) => ({
      domain_from: `source${offset + i}.org`,
    })),
  );
  return buildPageResult({ page, pageSize: 200 }, offset, { rows, totalCount });
}

const controls = { signal: new AbortController().signal, onProgress: vi.fn() };

it("shares fetched ranges across display sizes, page boundaries and full exports", async () => {
  const client = new QueryClient();
  const getRows = vi.mocked(getBacklinksRows);
  getRows
    .mockResolvedValueOnce(block(1, 201))
    .mockResolvedValueOnce(block(2, 201));
  const table = renderTable(client, 2, 50);
  const visible = (await table.rowsQuery.refetch()).data;
  expect(visible?.rows).toHaveLength(50);
  expect(visible?.rows[0].domainFrom).toBe("source50.org");
  expect(visible?.hasMore).toBe(true);
  const first = await table.fetchAllTabRows(controls);
  expect(first.backlinks).toHaveLength(201);
  const resized = renderTable(client, 2, 100);
  expect(resized.rowsQuery.data?.rows[0].domainFrom).toBe("source100.org");
  const last = renderTable(client, 2, 200);
  expect(last.rowsQuery.data?.rows[0].domainFrom).toBe("source200.org");
  expect(last.rowsQuery.data?.hasMore).toBe(false);
  expect(await last.fetchAllTabRows(controls)).toEqual(first);
  expect(
    getRows.mock.calls.map(([{ data }]) => [data.page, data.pageSize]),
  ).toEqual([
    [1, 200],
    [2, 200],
  ]);
});

it("only refreshes inconsistent results on request and reuses the corrected pages", async () => {
  const table = renderTable(new QueryClient(), 1, 50);
  const getRows = vi.mocked(getBacklinksRows);
  getRows
    .mockResolvedValueOnce(block(1, 201))
    .mockResolvedValueOnce(block(2, 202))
    .mockResolvedValueOnce(block(1, 202))
    .mockResolvedValueOnce(block(2, 202));
  await table.rowsQuery.refetch();
  await expect(table.fetchAllTabRows(controls)).rejects.toBeInstanceOf(
    ExportConsistencyError,
  );
  expect(getRows).toHaveBeenCalledTimes(2);
  const fresh = await table.fetchAllTabRows({ ...controls, refresh: true });
  expect(fresh.backlinks).toHaveLength(202);
  expect(await table.fetchAllTabRows(controls)).toEqual(fresh);
  expect(getRows.mock.calls.map(([{ data }]) => Boolean(data.refresh))).toEqual(
    [false, false, true, true],
  );
});
