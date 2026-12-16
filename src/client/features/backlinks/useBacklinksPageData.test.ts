import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  buildPageResult,
  mapBacklinksRows,
} from "@/server/features/backlinks/services/backlinksRowMappers";
import { getBacklinksRows } from "@/serverFunctions/backlinks";
import { useBacklinksFilters } from "./useBacklinksFilters";
import { useBacklinksPageData } from "./useBacklinksPageData";

vi.mock("@/serverFunctions/backlinks", () => ({ getBacklinksRows: vi.fn() }));

it.each([50, 100, 200])(
  "fetches only missing pages for export at table size %i",
  async (pageSize) => {
    const client = new QueryClient();
    let data!: ReturnType<typeof useBacklinksPageData>;
    function Table() {
      data = useBacklinksPageData({
        projectId: "project",
        filters: useBacklinksFilters(),
        searchState: {
          target: "example.com",
          scope: "domain",
          tab: "backlinks",
          page: 2,
          pageSize,
        },
      });
      return null;
    }
    renderToStaticMarkup(
      createElement(QueryClientProvider, { client }, createElement(Table)),
    );
    const totalCount = pageSize + 1;
    vi.mocked(getBacklinksRows).mockImplementation(async ({ data: input }) => {
      const page = input.page ?? 1;
      const offset = (page - 1) * pageSize;
      const rows = mapBacklinksRows(
        Array.from(
          { length: Math.min(pageSize, totalCount - offset) },
          (_, i) => ({ domain_from: `source${offset + i}.org` }),
        ),
      );
      return buildPageResult({ page, pageSize }, offset, { rows, totalCount });
    });

    await data.rowsQuery.refetch();
    const controls = {
      signal: new AbortController().signal,
      onProgress: vi.fn(),
    };
    const first = await data.fetchAllTabRows(controls);
    const second = await data.fetchAllTabRows(controls);
    expect(first.backlinks).toHaveLength(totalCount);
    expect(second).toEqual(first);
    expect(
      vi
        .mocked(getBacklinksRows)
        .mock.calls.map(([request]) => request.data.page),
    ).toEqual([2, 1]);
  },
);
