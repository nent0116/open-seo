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

function renderTable(
  client: QueryClient,
  page: number,
  pageSize: number,
  onPageChange: (page: number) => void = vi.fn(),
  target = "example.com",
) {
  let data!: ReturnType<typeof useBacklinksPageData>;
  function Table() {
    data = useBacklinksPageData({
      projectId: "project",
      onPageChange,
      filters: useBacklinksFilters(),
      searchState: {
        target,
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

it.each([200, 202])(
  "rejects a first block reporting %i instead of the displayed 201, then reconciles on explicit refresh",
  async (firstTotal) => {
    const client = new QueryClient();
    const onPageChange = vi.fn();
    const getRows = vi.mocked(getBacklinksRows);
    getRows
      .mockResolvedValueOnce(block(2, 201))
      .mockResolvedValueOnce(block(2, 201))
      .mockResolvedValueOnce(block(1, firstTotal));
    const other = renderTable(client, 5, 50, vi.fn(), "other.org");
    await other.rowsQuery.refetch();
    await renderTable(client, 5, 50).rowsQuery.refetch();
    const table = renderTable(client, 5, 50, onPageChange);
    expect(table.rowsQuery.data?.rows[0].domainFrom).toBe("source200.org");
    await expect(table.fetchAllTabRows(controls)).rejects.toBeInstanceOf(
      ExportConsistencyError,
    );
    expect(onPageChange).not.toHaveBeenCalled();
    expect(getRows).toHaveBeenCalledTimes(3);

    getRows.mockResolvedValueOnce(block(1, 200));
    const fresh = await table.fetchAllTabRows({ ...controls, refresh: true });
    expect(fresh.backlinks).toHaveLength(200);
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(4);
    const last = renderTable(client, 4, 50);
    expect(last.rowsQuery.data?.rows.at(-1)?.domainFrom).toBe("source199.org");
    expect(last.rowsQuery.data?.hasMore).toBe(false);
    expect(renderTable(client, 5, 50).rowsQuery.data).toBeUndefined();
    expect(
      renderTable(client, 5, 50, vi.fn(), "other.org").rowsQuery.data
        ?.totalCount,
    ).toBe(201);
    expect(await last.fetchAllTabRows(controls)).toEqual(fresh);
    expect(getRows).toHaveBeenCalledTimes(4);
  },
);

it.each([
  [150, 3],
  [0, 1],
])(
  "clamps the displayed page within a block after refreshing to %i rows",
  async (total, expectedPage) => {
    const client = new QueryClient();
    const onPageChange = vi.fn();
    const table = renderTable(client, 4, 50, onPageChange);
    vi.mocked(getBacklinksRows).mockResolvedValueOnce(block(1, total));
    await table.fetchAllTabRows({ ...controls, refresh: true });
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(expectedPage);
    expect(
      renderTable(client, expectedPage, 50).rowsQuery.data?.totalCount,
    ).toBe(total);
  },
);

it("keeps a shared page request alive when the export is canceled", async () => {
  const client = new QueryClient();
  const controller = new AbortController();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const getRows = vi.mocked(getBacklinksRows);
  getRows
    .mockResolvedValueOnce(block(1, 401))
    .mockImplementationOnce(async ({ signal }) => {
      await pending;
      signal?.throwIfAborted();
      return block(2, 401);
    });

  const table = renderTable(client, 4, 50);
  await table.rowsQuery.refetch();
  const csv = table.fetchAllTabRows({ ...controls, signal: controller.signal });
  await vi.waitFor(() => expect(getRows).toHaveBeenCalledTimes(2));
  const visible = renderTable(client, 5, 50).rowsQuery.refetch();
  controller.abort();
  finish();

  await expect(csv).rejects.toMatchObject({ name: "AbortError" });
  expect((await visible).data?.rows[0].domainFrom).toBe("source200.org");
  expect(getRows).toHaveBeenCalledTimes(2);
});
