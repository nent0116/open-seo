import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ExportConsistencyError,
  exportRows,
  type ExportControls,
} from "@/client/lib/exportRows";
import {
  copyLines,
  ExportMenu,
  fmtInt,
  Seg,
  type GridSort,
} from "@/client/components/optic";
import type { BacklinksTab } from "@/types/schemas/backlinks";
import type { ResearchScope } from "@/shared/researchScope";
import {
  backlinksFilterConditionLimit,
  EMPTY_BACKLINKS_FILTERS,
  EMPTY_REFERRING_DOMAINS_FILTERS,
  EMPTY_TOP_PAGES_FILTERS,
  type BacklinksTabFilterValues,
  type ReferringDomainsFilterValues,
  type TopPagesFilterValues,
} from "../backlinksFilterTypes";
import type { BacklinksTabRows } from "../backlinksPageTypes";
import { buildBacklinksTabExport, buildBacklinksTabFilename } from "../export";
import type { BacklinksDomainExpansion } from "../useBacklinksDomainExpansion";
import type { BacklinksFiltersState } from "../useBacklinksFilters";
import { DomainsTable } from "./DomainsTable";
import { FilterControls } from "./FilterControls";
import { DOMAIN_GROUPS, LINK_GROUPS, PAGE_GROUPS } from "./filterGroups";
import { LinksTable } from "./LinksTable";
import { PagesTable } from "./PagesTable";
import { rowNoun } from "./shared";
import { ResultsBody, ResultsFooter, type ResultsStatus } from "./ResultsBody";

const VIEW_LABEL: Record<BacklinksTab, string> = {
  backlinks: "Links",
  domains: "参照ドメイン",
  pages: "Top pages",
};

/**
 * Who links here, at three grains: links, referring domains, and the site's
 * top pages. One panel, one view at a time; each keeps its own filters.
 */
export function ResultsPanel({
  tab,
  scope,
  allLinks,
  spamHidden,
  rows,
  targetHost,
  exportTarget,
  exportKey,
  fetchAllTabRows,
  filters,
  sort,
  onSort,
  expansion,
  status,
  pagination,
  onTabChange,
  onAllLinksChange,
  onApplyFilters,
  onPageChange,
  onPageSizeChange,
  onLookUp,
}: {
  tab: BacklinksTab;
  scope: ResearchScope;
  allLinks: boolean;
  spamHidden: boolean;
  rows: BacklinksTabRows;
  targetHost: string;
  exportTarget: string;
  exportKey: string;
  fetchAllTabRows: (controls: ExportControls) => Promise<BacklinksTabRows>;
  filters: BacklinksFiltersState;
  sort: GridSort;
  onSort: (field: string) => void;
  expansion: BacklinksDomainExpansion;
  status: ResultsStatus;
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number | null;
    hasMore: boolean;
  };
  onTabChange: (tab: BacklinksTab) => void;
  onAllLinksChange: (allLinks: boolean) => void;
  /** Applies one view's filters, and the spam switch on the links view. */
  onApplyFilters: (
    next:
      | { tab: "backlinks"; values: BacklinksTabFilterValues }
      | { tab: "domains"; values: ReferringDomainsFilterValues }
      | { tab: "pages"; values: TopPagesFilterValues },
    spamHidden: boolean,
  ) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  /** Opens a new lookup of a linking site. */
  onLookUp: (domain: string) => void;
}) {
  const noun = rowNoun(tab, allLinks);
  const filtered = filters[tab].activeFilterCount > 0;

  const exportTable = useMemo(
    () => buildBacklinksTabExport({ tab, rows }),
    [tab, rows],
  );
  const exportOptions = {
    feature: `backlinks_${tab}`,
    filename: buildBacklinksTabFilename(tab, exportTarget),
  };
  const controller = useRef<AbortController | null>(null);
  const [exportedCount, setExportedCount] = useState(0);
  useEffect(() => {
    return () => controller.current?.abort();
  }, [exportKey]);

  const exportAll = useMutation({
    mutationKey: ["backlinksExport", exportKey],
    mutationFn: async (controls: ExportControls) => {
      const allRows = await fetchAllTabRows(controls);
      controls.signal.throwIfAborted();
      await exportRows({
        ...exportOptions,
        format: "csv",
        ...buildBacklinksTabExport({ tab, rows: allRows }),
      });
    },
    retry: false,
    onError: (error, { signal }) => {
      if (signal.aborted || error instanceof ExportConsistencyError) return;
      toast.error(getStandardErrorMessage(error, "全件を出力できませんでした"));
    },
  });
  function startExport(refresh: boolean) {
    controller.current = new AbortController();
    setExportedCount(0);
    exportAll.mutate({
      signal: controller.current.signal,
      refresh,
      onProgress: setExportedCount,
    });
  }
  const shown = status.hasRows ? exportTable.rows.length : 0;
  const limit = (hideSpam: boolean) =>
    backlinksFilterConditionLimit(scope, tab === "backlinks" && hideSpam);

  const views = (["backlinks", "domains", "pages"] as const).filter(
    // Referring domains can't be narrowed to a subfolder.
    (view) => !(scope === "subfolder" && view === "domains"),
  );

  const head = ({ button, chips }: { button: ReactNode; chips: ReactNode }) => (
    <>
      <header className="o-res-head bl-res-head">
        <h2 className="o-sr" id="bl-res-title">
          {VIEW_LABEL[tab]}
        </h2>
        <div className="bl-head-main">
          <Seg
            label="表示"
            value={tab}
            onChange={onTabChange}
            options={views.map((view) => ({
              value: view,
              label: VIEW_LABEL[view],
            }))}
          />
          <span className="bl-head-sep" aria-hidden />
          {button}
        </div>
        <div className="bl-head-tools">
          {tab === "backlinks" ? (
            <Seg
              size="sm"
              label="Links per domain"
              value={allLinks ? "all" : "one"}
              onChange={(value) => onAllLinksChange(value === "all")}
              options={[
                { value: "one", label: "ドメインごとに1件" },
                { value: "all", label: "すべてのリンク" },
              ]}
            />
          ) : null}
          {exportAll.isPending ? (
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={() => controller.current?.abort()}
            >
              {fmtInt(exportedCount)}件取得済み・キャンセル
            </button>
          ) : (
            <ExportMenu
              disabled={shown === 0 || status.refreshing}
              label={`現在のページ（${fmtInt(shown)}件）`}
              onExportAllCsv={() => startExport(false)}
              onExport={(format) =>
                void exportRows({ format, ...exportOptions, ...exportTable })
              }
              onCopy={() =>
                void copyLines(
                  exportTable.rows
                    .map((row) => row[0])
                    .filter(
                      (value): value is string => typeof value === "string",
                    ),
                  tab === "pages"
                    ? { one: "URL", many: "URLs" }
                    : { one: "domain", many: "domains" },
                )
              }
              copyLabel={tab === "pages" ? "Copy URLs" : "Copy domains"}
            />
          )}
        </div>
      </header>
      {exportAll.error instanceof ExportConsistencyError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"
        >
          <span>
            {exportAll.error.message}
            CSVは保存されていません。全件を再取得すると追加のAPI利用料が発生します。
          </span>
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={() => startExport(true)}
          >
            最新データを再取得してCSV出力
          </button>
        </div>
      ) : null}
      {chips ? <div className="o-filters bl-chips">{chips}</div> : null}
    </>
  );

  return (
    <section
      className="o-panel o-results o-thick o-cast"
      aria-labelledby="bl-res-title"
      aria-busy={status.loading || status.refreshing}
    >
      {tab === "backlinks" ? (
        <FilterControls
          key="backlinks"
          noun="links"
          groups={LINK_GROUPS}
          values={filters.backlinks.values}
          empty={EMPTY_BACKLINKS_FILTERS}
          limit={limit}
          spamHidden={spamHidden}
          onApply={(values, hideSpam) =>
            onApplyFilters({ tab: "backlinks", values }, hideSpam)
          }
        >
          {head}
        </FilterControls>
      ) : tab === "domains" ? (
        <FilterControls
          key="domains"
          noun="referring domains"
          groups={DOMAIN_GROUPS}
          values={filters.domains.values}
          empty={EMPTY_REFERRING_DOMAINS_FILTERS}
          limit={limit}
          onApply={(values) =>
            onApplyFilters({ tab: "domains", values }, spamHidden)
          }
        >
          {head}
        </FilterControls>
      ) : (
        <FilterControls
          key="pages"
          noun="top pages"
          groups={PAGE_GROUPS}
          values={filters.pages.values}
          empty={EMPTY_TOP_PAGES_FILTERS}
          limit={limit}
          onApply={(values) =>
            onApplyFilters({ tab: "pages", values }, spamHidden)
          }
        >
          {head}
        </FilterControls>
      )}

      <ResultsBody
        tab={tab}
        status={status}
        filtered={filtered}
        spamHidden={tab === "backlinks" && spamHidden}
        onShowSpam={() =>
          onApplyFilters(
            { tab: "backlinks", values: filters.backlinks.values },
            false,
          )
        }
        noun={noun}
        onClearFilters={() => {
          if (tab === "backlinks")
            onApplyFilters({ tab, values: EMPTY_BACKLINKS_FILTERS }, false);
          else if (tab === "domains")
            onApplyFilters(
              { tab, values: EMPTY_REFERRING_DOMAINS_FILTERS },
              spamHidden,
            );
          else
            onApplyFilters(
              { tab, values: EMPTY_TOP_PAGES_FILTERS },
              spamHidden,
            );
        }}
        isEmpty={
          (tab === "backlinks"
            ? rows.backlinks
            : tab === "domains"
              ? rows.referringDomains
              : rows.topPages
          ).length === 0
        }
      >
        {tab === "backlinks" ? (
          <LinksTable
            rows={rows.backlinks}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
            expansion={allLinks ? null : expansion}
            onLookUp={onLookUp}
          />
        ) : tab === "domains" ? (
          <DomainsTable
            rows={rows.referringDomains}
            sort={sort}
            onSort={onSort}
            onLookUp={onLookUp}
          />
        ) : (
          <PagesTable
            rows={rows.topPages}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
          />
        )}
      </ResultsBody>

      {/* Paging stays on a failed later page, so there is a way back. */}
      {status.loading ||
      status.budgetError ||
      (shown === 0 && pagination.page === 1) ? null : (
        <ResultsFooter
          noun={noun}
          shown={shown}
          refreshing={status.refreshing}
          pagination={pagination}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      )}
    </section>
  );
}
