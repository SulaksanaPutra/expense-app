"use client";

import * as React from "react";
import { Download, Play } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ReportSpecRequest } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { cn } from "@/utils/cn";
import {
  DEFAULT_REPORT_CATEGORIES,
  formatSyncedTimestamp,
} from "@/app/(app)/reports/utils/report-viewer-helpers";
import { ReportDataTable } from "@/app/(app)/reports/components/report-data-table";
import { ReportFilterBar } from "@/app/(app)/reports/components/report-filter-bar";
import { ReportKpiStrip } from "@/app/(app)/reports/components/report-kpi-strip";

export interface AiBuilderPreviewPaneProps {
  spec: ReportSpecRequest;
  preview: ReportExecutionResponse | null;
  previewLoading: boolean;
  previewError: string | null;
  page: number;
  visibleOnMobile: boolean;
  onTestLiveData: (targetPage?: number) => void;
  onExportCsv: () => void;
  onDismissPreviewError: () => void;
  onUpdateFilters: (patch: Partial<ReportSpecRequest["filters"]>) => void;
  onResetFilters: () => void;
  onSortChange: (field: string) => void;
  onPageChange: (page: number) => void;
}

export function AiBuilderPreviewPane({
  spec,
  preview,
  previewLoading,
  previewError,
  page,
  visibleOnMobile,
  onTestLiveData,
  onExportCsv,
  onDismissPreviewError,
  onUpdateFilters,
  onResetFilters,
  onSortChange,
  onPageChange,
}: AiBuilderPreviewPaneProps) {
  const isMock = !preview || Boolean(preview.meta?.isMock);
  const columns = preview?.data.columns ?? [];
  const rows = React.useMemo(
    () => preview?.data.rows ?? [],
    [preview?.data.rows],
  );
  const summary = preview?.data.summary ?? [];
  const entities = React.useMemo(
    () => preview?.data.entities ?? [],
    [preview?.data.entities],
  );
  const pageSize = preview?.meta?.pagination?.pageSize ?? 25;
  const totalCount =
    preview?.meta?.pagination?.totalItems ??
    preview?.meta?.totalCount ??
    rows.length;
  const totalPages =
    preview?.meta?.pagination?.totalPages ??
    Math.max(1, Math.ceil(totalCount / pageSize));

  const categories = React.useMemo(
    () => spec.filters.categories ?? [],
    [spec.filters.categories],
  );
  const paidById = spec.filters.paidByIds?.[0] ?? "";
  const splitMethod = spec.filters.splitMethods?.[0] ?? "";
  const isLocked = spec.filters.isLocked ?? null;
  const searchQuery = spec.filters.search ?? "";

  const availableCategories = React.useMemo(() => {
    const set = new Set<string>([...DEFAULT_REPORT_CATEGORIES, ...categories]);
    for (const row of rows) {
      if (row.category) set.add(row.category);
    }
    return Array.from(set);
  }, [categories, rows]);

  const availablePayers = React.useMemo(
    () => entities.filter((e) => e.entityType === "USER"),
    [entities],
  );

  const hasFilters =
    categories.length > 0 ||
    Boolean(paidById) ||
    Boolean(splitMethod) ||
    isLocked !== null ||
    Boolean(searchQuery);

  return (
    <section
      aria-label="Report preview"
      data-testid="ai-builder-preview-pane"
      className={cn(
        "flex min-w-0 flex-col gap-4 lg:col-span-3 lg:flex",
        visibleOnMobile ? "flex" : "hidden",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-hairline bg-surface-pearl px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {isMock ? (
            <Badge
              tone="warning"
              size="sm"
              data-testid="ai-builder-sample-badge"
            >
              Sample Data Preview
            </Badge>
          ) : (
            <>
              <Badge
                tone="success"
                size="sm"
                data-testid="ai-builder-live-badge"
              >
                Live Data
              </Badge>
              <span
                data-testid="ai-builder-last-synced"
                className="text-xs text-outline tabular-nums"
              >
                {formatSyncedTimestamp(preview?.meta?.lastSyncedAt)}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            id="ai-builder-test-live-btn"
            data-testid="ai-builder-test-live-btn"
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
            loading={previewLoading}
            onClick={() => onTestLiveData(1)}
          >
            Test with Live Data
          </Button>
          <Button
            id="ai-builder-export-csv-btn"
            data-testid="ai-builder-export-csv-btn"
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            disabled={isMock || previewLoading}
            onClick={onExportCsv}
          >
            Export CSV
          </Button>
        </div>
      </div>

      {previewError && (
        <AlertBanner
          id="ai-builder-preview-error"
          data-testid="ai-builder-preview-error"
          tone="error"
          title="Live preview failed"
          description={previewError}
          onDismiss={onDismissPreviewError}
        />
      )}

      {preview?.meta?.truncated && (
        <AlertBanner
          id="ai-builder-preview-truncated"
          data-testid="ai-builder-preview-truncated"
          tone="warning"
          title="Preview results truncated"
          description="This preview exceeded the display row cap. Narrow your filters or active group to inspect all entries."
        />
      )}

      <ReportFilterBar
        categories={categories}
        availableCategories={availableCategories}
        paidById={paidById}
        availablePayers={availablePayers}
        splitMethod={splitMethod}
        isLocked={isLocked}
        searchQuery={searchQuery}
        hasActiveOverrides={hasFilters}
        disabled={previewLoading}
        onCategoriesChange={(next) =>
          onUpdateFilters({ categories: next.length > 0 ? next : undefined })
        }
        onPaidByChange={(next) =>
          onUpdateFilters({ paidByIds: next ? [next] : undefined })
        }
        onSplitMethodChange={(next) =>
          onUpdateFilters({
            splitMethods: next
              ? [next as NonNullable<ReportSpecRequest["filters"]["splitMethods"]>[number]]
              : undefined,
          })
        }
        onIsLockedChange={(next) => onUpdateFilters({ isLocked: next })}
        onSearchChange={(next) =>
          onUpdateFilters({ search: next || undefined })
        }
        onReset={onResetFilters}
      />

      <ReportKpiStrip
        summary={summary}
        entities={entities}
        totalCount={totalCount}
      />

      <ReportDataTable
        columns={columns}
        rows={rows}
        entities={entities}
        sortField={spec.sort.field}
        sortDirection={spec.sort.direction}
        onSortChange={onSortChange}
        currentPage={page}
        totalPages={totalPages}
        totalCount={totalCount}
        pageSize={pageSize}
        onPageChange={onPageChange}
        loading={previewLoading}
        emptyTitle="No preview rows yet"
        emptyDescription="Send a prompt on the left or click Test with Live Data to inspect matching expenses."
      />
    </section>
  );
}
