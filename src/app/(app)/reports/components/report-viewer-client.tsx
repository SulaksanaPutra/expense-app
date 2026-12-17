"use client";

import * as React from "react";
import Link from "next/link";
import { Download, RefreshCw, Sparkles } from "lucide-react";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { AiReportBuilderModal } from "@/app/(app)/reports/components/ai-report-builder-modal";
import { ReportDataTable } from "@/app/(app)/reports/components/report-data-table";
import { ReportFilterBar } from "@/app/(app)/reports/components/report-filter-bar";
import { ReportKpiStrip } from "@/app/(app)/reports/components/report-kpi-strip";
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
  const { activeGroupId, activeGroup, cycle, buildNavHref } = useActiveGroup();
  const [editModalOpen, setEditModalOpen] = React.useState(false);

  const state = useReportViewerState({
    template,
    initialExecution,
    initialSearch,
    activeGroupId,
    cycle,
    onExportCsv,
    onRefresh,
  });

  const columns = state.execution?.data.columns ?? [];
  const rows = state.execution?.data.rows ?? [];
  const summary = state.execution?.data.summary ?? [];
  const entities = state.execution?.data.entities ?? [];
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
    <div className="flex flex-col gap-6" data-testid="report-viewer-root">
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
        <nav aria-label="Breadcrumb" className="min-w-0 text-body-sm">
          <ol className="flex min-w-0 items-center gap-1.5">
            <li className="shrink-0">
              <Link
                id="report-viewer-breadcrumb-reports"
                data-testid="report-viewer-breadcrumb-reports"
                href={buildNavHref("/reports")}
                className="font-medium text-outline transition-colors hover:text-primary"
              >
                Reports
              </Link>
            </li>
            <li aria-hidden="true" className="shrink-0 text-outline">
              /
            </li>
            <li
              aria-current="page"
              className="min-w-0 truncate font-medium text-ink"
            >
              {template.name}
            </li>
          </ol>
        </nav>

        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0 space-y-1">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {template.name}
            </h1>
            <p
              data-testid="report-viewer-subtitle"
              className="text-sm text-outline tabular-nums"
            >
              {formatGroupingSummary(template.spec.groupBy)} ·{" "}
              {activeGroup?.name ?? "All Groups"} · {formatCycleLabel(cycle)} (
              {formatTimeWindowLabel(template.spec.timeWindow)}) ·{" "}
              <span data-testid="report-viewer-last-synced">
                {formatSyncedTimestamp(state.execution?.meta?.lastSyncedAt)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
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

      <ReportKpiStrip
        summary={summary}
        entities={entities}
        totalCount={totalCount}
      />

      <ReportFilterBar
        categories={state.categories}
        availableCategories={state.availableCategories}
        paidById={state.paidById}
        availablePayers={state.availablePayers}
        splitMethod={state.splitMethod}
        isLocked={state.isLocked}
        searchQuery={state.searchQuery}
        hasActiveOverrides={state.hasActiveOverrides}
        disabled={state.loading}
        onCategoriesChange={state.setCategories}
        onPaidByChange={state.setPaidById}
        onSplitMethodChange={state.setSplitMethod}
        onIsLockedChange={state.setIsLocked}
        onSearchChange={state.setSearchQuery}
        onReset={state.handleReset}
      />

      <ReportDataTable
        columns={columns}
        rows={rows}
        entities={entities}
        sortField={state.sortField}
        sortDirection={state.sortDirection}
        onSortChange={state.handleSortChange}
        currentPage={state.page}
        totalPages={totalPages}
        totalCount={totalCount}
        pageSize={state.pageSize}
        onPageChange={state.setPage}
        loading={state.loading}
        onResetFilters={state.hasActiveOverrides ? state.handleReset : undefined}
      />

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
