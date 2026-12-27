"use client";

import * as React from "react";
import { Download, RefreshCw, Sparkles } from "lucide-react";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { AiReportBuilderModal } from "@/app/(app)/reports/components/ai-report-builder-modal";
import { ReportDataTable } from "@/app/(app)/reports/components/report-data-table";
import { ReportFilterBar } from "@/app/(app)/reports/components/report-filter-bar";
import {
  formatGroupingSummary,
  formatSyncedTimestamp,
  formatTimeWindowLabel,
} from "@/app/(app)/reports/utils/report-viewer-helpers";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import type { ReportTemplateResource } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { formatCycleLabel } from "@/utils/url-state";
import { useReportViewerState } from "../hooks/use-report-viewer-state";

export interface ReportViewerClientProps {
  template: ReportTemplateResource;
  initialExecution?: ReportExecutionResponse | null;
  initialSearch?: string;
  onEditWithAi?: (template: ReportTemplateResource) => void;
  onExportCsv?: (params: {
    template: ReportTemplateResource;
    queryString: string;
  }) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
}

export function ReportViewerClient({
  template,
  initialExecution = null,
  initialSearch,
  onEditWithAi,
  onExportCsv,
  onRefresh,
}: ReportViewerClientProps) {
  const { activeGroupId, activeGroup, groups, cycle } = useActiveGroup();
  const [editModalOpen, setEditModalOpen] = React.useState(false);

  const state = useReportViewerState({
    template,
    initialExecution,
    initialSearch,
    activeGroupId,
    groups,
    cycle,
    onExportCsv,
    onRefresh,
  });

  const columns = state.execution?.data.columns ?? [];
  const rows = state.execution?.data.rows ?? [];
  const entities = state.entities;
  const isMock = state.execution?.meta?.isMock ?? false;
  const totalCount =
    state.execution?.meta?.pagination?.totalItems ??
    state.execution?.meta?.totalCount ??
    rows.length;
  const totalPages =
    state.execution?.meta?.pagination?.totalPages ??
    Math.max(1, Math.ceil(totalCount / state.pageSize));

  const statusAnnouncement = state.loading
    ? "Loading report data..."
    : state.errorMessage
      ? `Report error: ${state.errorMessage}`
      : `Showing ${rows.length} of ${totalCount} ${totalCount === 1 ? "row" : "rows"}${state.hasActiveOverrides ? " with active filters" : ""}.`;

  return (
    <div
      className="flex flex-col gap-6"
      data-testid="report-viewer-root"
      aria-busy={state.loading || state.refreshing}
    >
      <div
        id="report-viewer-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label="Report loading and filter status"
        data-testid="report-viewer-status"
        className="sr-only"
      >
        {statusAnnouncement}
      </div>

      <section className="space-y-2">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <h1
              title={template.name}
              className="truncate font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
            >
              {template.name}
            </h1>
            <p
              data-testid="report-viewer-subtitle"
              className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-outline tabular-nums"
            >
              <span className="whitespace-nowrap">
                {formatGroupingSummary(template.spec.groupBy).replace(
                  /^Grouped by /i,
                  "By ",
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap">
                {activeGroup?.name ?? "All Groups"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap">
                {template.spec.timeWindow === "SINGLE_CYCLE"
                  ? formatCycleLabel(cycle)
                  : `${formatCycleLabel(cycle)} · ${formatTimeWindowLabel(template.spec.timeWindow)}`}
              </span>
              {state.execution?.meta?.lastSyncedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    data-testid="report-viewer-last-synced"
                    className="whitespace-nowrap"
                  >
                    {formatSyncedTimestamp(state.execution.meta.lastSyncedAt)}
                  </span>
                </>
              )}
            </p>
          </div>

          <div data-tour="report-viewer-actions" className="flex flex-wrap items-center gap-2.5 lg:shrink-0 lg:flex-nowrap">
            <div className="hidden lg:inline-flex">
              <Button
                id="report-viewer-edit-ai-btn"
                data-testid="report-viewer-edit-ai-btn"
                type="button"
                variant="secondary"
                size="md"
                leftIcon={
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                }
                onClick={() => {
                  if (onEditWithAi) {
                    onEditWithAi(template);
                  } else {
                    setEditModalOpen(true);
                  }
                }}
              >
                Edit with AI
              </Button>
            </div>
            <Button
              id="report-viewer-export-csv-btn"
              data-testid="report-viewer-export-csv-btn"
              type="button"
              variant="secondary"
              size="md"
              leftIcon={
                <Download className="h-4 w-4 text-outline" aria-hidden="true" />
              }
              disabled={isMock || state.loading || state.exporting}
              loading={state.exporting}
              onClick={state.handleExportCsv}
            >
              Export CSV
            </Button>
            <Button
              id="report-viewer-refresh-btn"
              data-testid="report-viewer-refresh-btn"
              type="button"
              variant="icon-circle"
              size="md"
              aria-label="Refresh report"
              loading={state.refreshing}
              onClick={state.handleRefresh}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </section>

      {state.errorMessage && (
        <AlertBanner
          id="report-viewer-error-banner"
          tone="error"
          title="Unable to run report"
          aria-label="Unable to run report"
          description={state.errorMessage}
          action={
            <Button
              id="report-viewer-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Retry"
              onClick={() => {
                state.setErrorMessage(null);
                void state.handleRefresh();
              }}
            >
              Retry
            </Button>
          }
        />
      )}

      {(state.execution?.meta?.truncated || state.exportTruncated) && (
        <AlertBanner
          id="report-viewer-truncated-banner"
          tone="warning"
          title="Results truncated"
          description="This report exceeded the display or export row cap. Narrow your inline filters or active group to view all entries."
        />
      )}

      <div data-tour="report-viewer-filters">
      <ReportFilterBar
        controls={Object.entries(template.spec.filterControlTypes ?? {}).flatMap(
          ([key, control]) =>
            control
              ? [
                  {
                    key: key as keyof typeof template.spec.filterControlTypes,
                    label: template.spec.filterControlLabels?.[key as keyof typeof template.spec.filterControlTypes] ?? key,
                    control,
                    ...(key === "search" &&
                    template.spec.filterSearchFields?.length
                      ? { searchFields: [...template.spec.filterSearchFields] }
                      : {}),
                  },
                ]
              : [],
        )}
        date={state.date}
        dateFrom={state.dateFrom}
        dateTo={state.dateTo}
        categories={state.categories}
        availableCategories={state.availableCategories}
        paidById={state.paidById}
        paidByIds={state.paidByIds}
        availablePayers={state.availablePayers}
        splitMethod={state.splitMethod}
        splitMethods={state.splitMethods}
        isLocked={state.isLocked}
        searchQuery={state.searchQuery}
        hasActiveOverrides={state.hasActiveOverrides}
        disabled={state.loading}
        onDateChange={state.setDate}
        onDateFromChange={state.setDateFrom}
        onDateToChange={state.setDateTo}
        onCategoriesChange={state.setCategories}
        onPaidByChange={state.setPaidById}
        onPaidByIdsChange={state.setPaidByIds}
        onSplitMethodChange={state.setSplitMethod}
        onSplitMethodsChange={state.setSplitMethods}
        onIsLockedChange={state.setIsLocked}
        onSearchChange={state.setSearchQuery}
        onReset={state.handleReset}
      />
      </div>

      <div data-tour="report-viewer-table" className="min-h-0">
      <ReportDataTable
        scrollable
        className="max-h-screen"
        columns={columns}
        rows={rows}
        entities={entities}
        sortField={state.sortField}
        sortDirection={state.sortDirection}
        allowedSortFields={template.spec.allowedSortFields ?? []}
        onSortChange={state.handleSortChange}
        currentPage={state.page}
        totalPages={totalPages}
        totalCount={totalCount}
        pageSize={state.pageSize}
        onPageChange={state.setPage}
        loading={state.loading}
        hasActiveFilters={state.hasActiveOverrides}
        hasError={Boolean(state.errorMessage)}
        onResetFilters={state.hasActiveOverrides ? state.handleReset : undefined}
      />
      </div>

      {editModalOpen && (
        <AiReportBuilderModal
          key={`edit-${template.id}-${template.updatedAt}`}
          open={editModalOpen}
          mode="edit"
          initialTemplate={template}
          onClose={() => setEditModalOpen(false)}
        />
      )}
    </div>
  );
}
