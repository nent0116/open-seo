import {
  fetchAllExportRows,
  type ExportControls,
} from "@/client/lib/exportRows";
import { fetchBacklinkExportRows } from "./export";
import { useEffect, useMemo, useRef } from "react";
import {
  hashKey,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import type {
  BacklinksTabRows,
  BacklinksPageProps,
  BacklinksSearchState,
} from "./backlinksPageTypes";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import {
  getBacklinksOverview,
  getBacklinksReferringDomains,
  getBacklinksRows,
  getBacklinksTopPages,
} from "@/serverFunctions/backlinks";
import {
  BACKLINKS_DEFAULT_SORT,
  BACKLINKS_PAGE_SIZES,
  backlinksRowsSortFieldSchema,
  referringDomainsSortFieldSchema,
  topPagesSortFieldSchema,
  type BacklinksSortOrder,
} from "@/types/schemas/backlinks";
import {
  toBacklinksFiltersPayload,
  backlinksFilterBudgetError,
  toReferringDomainsFiltersPayload,
  toTopPagesFiltersPayload,
} from "./backlinksFilterTypes";
import type { BacklinksFiltersState } from "./useBacklinksFilters";
import { toScopeSearchParam } from "@/shared/researchScope";

type UseBacklinksPageDataArgs = {
  projectId: string;
  searchState: BacklinksSearchState;
  filters: BacklinksFiltersState;
  onPageChange: (page: number) => void;
};

// Five-minute client staleness on top of the server's 6h R2 cache, so window
// refocus doesn't re-run the server functions for bytes that can't change.
const BACKLINKS_QUERY_STALE_TIME_MS = 5 * 60 * 1000;

function getBacklinksErrorMessage(
  error: unknown,
  fallback: string,
): string | null {
  if (!error) return null;
  if (getErrorCode(error) === "VALIDATION_ERROR") {
    return "有効なドメインまたはページURLを入力してください。";
  }

  return getStandardErrorMessage(error, fallback);
}

/**
 * Maps the URL's sort/order params to a request's sortField/sortOrder pair.
 * The sort param is checked against the tab's allowed sort fields; anything
 * unexpected falls back to the tab's default sort.
 */
function toSort<T extends string>(
  sortParam: string | undefined,
  orderParam: BacklinksSortOrder | undefined,
  allowedFields: readonly T[],
  fallback: { field: T; order: BacklinksSortOrder },
): { field: T; order: BacklinksSortOrder } {
  const field = sortParam
    ? allowedFields.find((candidate) => candidate === sortParam)
    : undefined;
  if (!field) return fallback;
  return { field, order: orderParam ?? "desc" };
}

// Every supported display size divides a single cached block.
const BLOCK_SIZE = Math.max(...BACKLINKS_PAGE_SIZES);

export function useBacklinksPageData({
  projectId,
  searchState,
  filters,
  onPageChange,
}: UseBacklinksPageDataArgs) {
  const searchCardInitialValues = useMemo(
    () => ({
      target: searchState.target,
      scope: searchState.scope,
    }),
    [searchState.scope, searchState.target],
  );

  const {
    target,
    scope,
    tab,
    page: currentPage,
    pageSize: currentPageSize,
    sort,
    order,
    view,
  } = searchState;
  const rowsMode: "as_is" | "one_per_domain" =
    view === "all" ? "as_is" : "one_per_domain";
  const targetReady = Boolean(target);
  const baseQueryKeyParts = [projectId, scope, target] as const;
  const queryClient = useQueryClient();
  const pageInputBase = { projectId, target, scope, pageSize: BLOCK_SIZE };
  const offset = (currentPage - 1) * currentPageSize;
  const block = Math.floor(offset / BLOCK_SIZE) + 1;
  const start = offset % BLOCK_SIZE;
  function selectPage<T>(result: {
    rows: T[];
    page: number;
    pageSize: number;
    totalCount: number | null;
    hasMore: boolean;
    fetchedAt: string;
  }) {
    const end = start + currentPageSize;
    return {
      ...result,
      page: currentPage,
      pageSize: currentPageSize,
      rows: result.rows.slice(start, end),
      hasMore: end < result.rows.length || result.hasMore,
    };
  }
  // Keep the current table on screen while paging, sorting or filtering the
  // same target. A new target shows the loading state instead. Each tab has
  // its own query, so switching tabs never shows another tab's rows.
  const keepSameTarget = <T>(
    previous: T | undefined,
    previousQuery: { queryKey: QueryKey } | undefined,
  ) =>
    baseQueryKeyParts.every(
      (part, index) => previousQuery?.queryKey[index + 1] === part,
    )
      ? previous
      : undefined;

  const overviewQuery = useQuery({
    queryKey: ["backlinksOverview", ...baseQueryKeyParts],
    enabled: targetReady,
    staleTime: BACKLINKS_QUERY_STALE_TIME_MS,
    queryFn: () => getBacklinksOverview({ data: { projectId, target, scope } }),
  });

  const rowsSort = toSort(
    sort,
    order,
    backlinksRowsSortFieldSchema.options,
    BACKLINKS_DEFAULT_SORT.backlinks,
  );
  const rowsFilters = useMemo(
    () => toBacklinksFiltersPayload(filters.backlinks.values),
    [filters.backlinks.values],
  );
  const rowsFilterError = backlinksFilterBudgetError(
    filters.backlinks.values,
    scope,
    !searchState.includeSpam,
  );
  const rowsOptions = (page: number, controls?: ExportControls) => {
    const data = {
      ...pageInputBase,
      sortField: rowsSort.field,
      sortOrder: rowsSort.order,
      filters: rowsFilters,
      mode: rowsMode,
      hideSpam: !searchState.includeSpam,
    } as const;
    return {
      queryKey: ["backlinksRows", ...baseQueryKeyParts, data, page],
      staleTime: BACKLINKS_QUERY_STALE_TIME_MS,
      queryFn: () =>
        getBacklinksRows({
          data: { ...data, page, refresh: controls?.refresh },
          signal: controls?.signal,
        }),
    };
  };
  const rowsQuery = useQuery({
    ...rowsOptions(block),
    select: selectPage,
    enabled: targetReady && tab === "backlinks" && !rowsFilterError,
    // Over-budget filters never run the query, so no rows (and no export) may
    // stand in for them.
    placeholderData: rowsFilterError ? undefined : keepSameTarget,
  });

  const domainsSort = toSort(
    sort,
    order,
    referringDomainsSortFieldSchema.options,
    BACKLINKS_DEFAULT_SORT.domains,
  );
  const domainsFilters = useMemo(
    () => toReferringDomainsFiltersPayload(filters.domains.values),
    [filters.domains.values],
  );
  const domainsOptions = (page: number, controls?: ExportControls) => {
    const data = {
      ...pageInputBase,
      sortField: domainsSort.field,
      sortOrder: domainsSort.order,
      filters: domainsFilters,
    };
    return {
      queryKey: ["backlinksReferringDomains", ...baseQueryKeyParts, data, page],
      staleTime: BACKLINKS_QUERY_STALE_TIME_MS,
      queryFn: () =>
        getBacklinksReferringDomains({
          data: { ...data, page, refresh: controls?.refresh },
          signal: controls?.signal,
        }),
    };
  };
  const referringDomainsQuery = useQuery({
    ...domainsOptions(block),
    select: selectPage,
    enabled: targetReady && tab === "domains",
    placeholderData: keepSameTarget,
  });

  const pagesSort = toSort(
    sort,
    order,
    topPagesSortFieldSchema.options,
    BACKLINKS_DEFAULT_SORT.pages,
  );
  const pagesFilters = useMemo(
    () => toTopPagesFiltersPayload(filters.pages.values),
    [filters.pages.values],
  );
  const pagesOptions = (page: number, controls?: ExportControls) => {
    const data = {
      ...pageInputBase,
      sortField: pagesSort.field,
      sortOrder: pagesSort.order,
      filters: pagesFilters,
    };
    return {
      queryKey: ["backlinksTopPages", ...baseQueryKeyParts, data, page],
      staleTime: BACKLINKS_QUERY_STALE_TIME_MS,
      queryFn: () =>
        getBacklinksTopPages({
          data: { ...data, page, refresh: controls?.refresh },
          signal: controls?.signal,
        }),
    };
  };
  const topPagesQuery = useQuery({
    ...pagesOptions(block),
    select: selectPage,
    enabled: targetReady && tab === "pages",
    placeholderData: keepSameTarget,
  });

  const activeOptions =
    tab === "backlinks"
      ? rowsOptions
      : tab === "domains"
        ? domainsOptions
        : pagesOptions;
  const exportPrefix = activeOptions(1).queryKey.slice(0, -1);
  const exportKey = hashKey(exportPrefix);
  // Paging and resizing can continue while an export is in flight.
  const pagination = useRef({ currentPage, currentPageSize, onPageChange });
  useEffect(() => {
    pagination.current = { currentPage, currentPageSize, onPageChange };
  }, [currentPage, currentPageSize, onPageChange]);

  async function fetchAllTabRows(
    controls: ExportControls,
  ): Promise<BacklinksTabRows> {
    const options = {
      ...controls,
      pageSize: BLOCK_SIZE,
      // A shorter first block can end the export before it reaches the visible page.
      expectedTotal: controls.refresh
        ? undefined
        : activeTabQuery.data?.totalCount,
    };
    // Normal requests can also be serving the table. Only explicit refreshes
    // belong exclusively to the export and can abort their network request.
    const requestControls = controls.refresh ? controls : undefined;
    async function getBlock<T>(query: {
      queryKey: QueryKey;
      queryFn: () => Promise<T>;
    }) {
      if (!controls.refresh)
        return queryClient.ensureQueryData({ ...query, retry: false });
      // Never retain a paid refresh as the query function for future refetches.
      const fresh = await query.queryFn();
      queryClient.setQueryData(query.queryKey, fresh);
      return fresh;
    }
    const result = {
      backlinks:
        tab === "backlinks"
          ? await fetchBacklinkExportRows(
              (page) => getBlock(rowsOptions(page, requestControls)),
              rowsMode,
              options,
            )
          : [],
      referringDomains:
        tab === "domains"
          ? await fetchAllExportRows(
              (page) => getBlock(domainsOptions(page, requestControls)),
              { ...options, rowKey: (row) => row.domain?.toLowerCase() },
            )
          : [],
      topPages:
        tab === "pages"
          ? await fetchAllExportRows(
              (page) => getBlock(pagesOptions(page, requestControls)),
              { ...options, rowKey: (row) => row.page },
            )
          : [],
    };
    if (controls.refresh) {
      controls.signal.throwIfAborted();
      const total =
        result.backlinks.length +
        result.referringDomains.length +
        result.topPages.length;
      const lastBlock = Math.max(1, Math.ceil(total / BLOCK_SIZE));
      queryClient.removeQueries({
        queryKey: exportPrefix,
        predicate: ({ queryKey }) => {
          const page = queryKey.at(-1);
          return (
            typeof page === "number" &&
            page > lastBlock &&
            hashKey(queryKey.slice(0, -1)) === exportKey
          );
        },
      });
      const latest = pagination.current;
      const lastPage = Math.max(1, Math.ceil(total / latest.currentPageSize));
      if (latest.currentPage > lastPage) latest.onPageChange(lastPage);
    }
    return result;
  }

  const overviewErrorMessage = getBacklinksErrorMessage(
    overviewQuery.error,
    "被リンクデータを読み込めませんでした。",
  );
  const activeTabQuery =
    tab === "backlinks"
      ? rowsQuery
      : tab === "domains"
        ? referringDomainsQuery
        : topPagesQuery;
  const activeTabFilterError = tab === "backlinks" ? rowsFilterError : null;
  const activeTabErrorMessage =
    activeTabFilterError ??
    getBacklinksErrorMessage(
      activeTabQuery.error,
      "このタブのデータを読み込めませんでした。",
    );

  return {
    exportKey,
    fetchAllTabRows,
    activeTabErrorMessage,
    activeTabFilterError,
    activeTabQuery,
    overviewErrorMessage,
    overviewQuery,
    referringDomainsQuery,
    rowsQuery,
    searchCardInitialValues,
    topPagesQuery,
  };
}

export function navigateToBacklinksSearch(
  navigate: BacklinksPageProps["navigate"],
  values: Pick<BacklinksSearchState, "target" | "scope">,
) {
  navigate({
    search: (prev) => ({
      ...prev,
      target: values.target,
      scope: toScopeSearchParam(values.target, values.scope),
      tab: undefined,
      page: undefined,
      sort: undefined,
      order: undefined,
    }),
    replace: true,
  });
}
