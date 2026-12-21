"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { ReportSpecRequest } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { AI_REPORT_INSPECT_TARGET_ID } from "@/utils/ai-report-ui-types";
import { cn } from "@/utils/cn";
import {
  DEFAULT_REPORT_CATEGORIES,
  formatGroupingSummary,
  formatTimeWindowLabel,
} from "@/app/(app)/reports/utils/report-viewer-helpers";
import { ReportDataTable } from "@/app/(app)/reports/components/report-data-table";
import { ReportFilterBar } from "@/app/(app)/reports/components/report-filter-bar";

export interface AiBuilderPreviewPaneProps {
  dialogTitle: string;
  spec: ReportSpecRequest;
  preview: ReportExecutionResponse | null;
  isLiveData: boolean;
  previewLoading: boolean;
  previewError: string | null;
  saving: boolean;
  saveError: string | null;
  confirmingDiscard: boolean;
  page: number;
  visibleOnMobile: boolean;
  onToggleLiveData: () => void;
  onCancel: () => void;
  onSave: () => void;
  onKeepEditing: () => void;
  onDiscardDraft: () => void;
  onDismissSaveError: () => void;
  onDismissPreviewError: () => void;
  onUpdateFilters: (patch: Partial<ReportSpecRequest["filters"]>) => void;
  onResetFilters: () => void;
  onSortChange: (field: string) => void;
  onPageChange: (page: number) => void;
}

export function AiBuilderPreviewPane({
  dialogTitle,
  spec,
  preview,
  isLiveData,
  previewLoading,
  previewError,
  saving,
  saveError,
  confirmingDiscard,
  page,
  visibleOnMobile,
  onToggleLiveData,
  onCancel,
  onSave,
  onKeepEditing,
  onDiscardDraft,
  onDismissSaveError,
  onDismissPreviewError,
  onUpdateFilters,
  onResetFilters,
  onSortChange,
  onPageChange,
}: AiBuilderPreviewPaneProps) {
  const columns = preview?.data.columns ?? [];
  const rows = React.useMemo(
    () => preview?.data.rows ?? [],
    [preview?.data.rows],
  );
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
        "dialog-split-preview-pane min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-card border border-hairline bg-canvas text-on-surface shadow-xl lg:flex",
        visibleOnMobile ? "flex" : "hidden",
      )}
    >
      <header
        data-report-inspect={AI_REPORT_INSPECT_TARGET_ID.TITLE_SUMMARY}
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-divider-soft bg-canvas px-4 py-3.5 sm:px-6 sm:py-4"
      >
        <div className="min-w-0 space-y-1">
          <h2 className="font-display text-headline-md font-semibold leading-snug tracking-tight text-on-surface">
            {dialogTitle}
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              data-report-inspect={AI_REPORT_INSPECT_TARGET_ID.TIME_WINDOW}
              className="inline-flex"
            >
              <Badge tone="neutral" size="sm">
                Window: {formatTimeWindowLabel(spec.timeWindow)}
              </Badge>
            </span>
            <span
              data-report-inspect={AI_REPORT_INSPECT_TARGET_ID.GROUPING_METRICS}
              className="inline-flex"
            >
              <Badge tone="neutral" size="sm">
                {formatGroupingSummary(spec.groupBy)}
              </Badge>
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {previewLoading ? (
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin text-primary"
              aria-hidden="true"
            />
          ) : null}
          <Switch
            id="ai-builder-test-live-btn"
            data-testid="ai-builder-test-live-btn"
            checked={isLiveData}
            onCheckedChange={() => onToggleLiveData()}
            label={isLiveData ? "Live Data" : "Use Live Data"}
            tone="success"
            size="md"
            disabled={previewLoading}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4 sm:p-5">
        {confirmingDiscard && (
          <AlertBanner
            id="ai-builder-discard-guard"
            data-testid="ai-builder-discard-guard"
            tone="warning"
            title="Discard unsaved AI draft?"
            aria-label="Discard unsaved AI draft?"
            description="Closing now will lose your current AI conversation and unsaved report draft."
            action={
              <div className="flex items-center gap-2">
                <Button
                  id="ai-builder-keep-editing-btn"
                  data-testid="ai-builder-keep-editing-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label="Keep Editing"
                  onClick={onKeepEditing}
                >
                  Keep Editing
                </Button>
                <Button
                  id="ai-builder-discard-draft-btn"
                  data-testid="ai-builder-discard-draft-btn"
                  type="button"
                  variant="danger"
                  size="sm"
                  aria-label="Discard Draft"
                  onClick={onDiscardDraft}
                >
                  Discard Draft
                </Button>
              </div>
            }
          />
        )}

        {saveError && (
          <AlertBanner
            id="ai-builder-save-error"
            data-testid="ai-builder-save-error"
            tone="error"
            title="Unable to save template"
            aria-label="Unable to save template"
            description={saveError}
            onDismiss={onDismissSaveError}
          />
        )}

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

        <div data-report-inspect={AI_REPORT_INSPECT_TARGET_ID.FILTER_BAR}>
          <ReportFilterBar
            compact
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
                  ? [
                      next as NonNullable<
                        ReportSpecRequest["filters"]["splitMethods"]
                      >[number],
                    ]
                  : undefined,
              })
            }
            onIsLockedChange={(next) => onUpdateFilters({ isLocked: next })}
            onSearchChange={(next) =>
              onUpdateFilters({ search: next || undefined })
            }
            onReset={onResetFilters}
          />
        </div>

        <div
          data-report-inspect={AI_REPORT_INSPECT_TARGET_ID.DATA_TABLE}
          className="flex min-h-0 flex-1 flex-col"
        >
          <ReportDataTable
            scrollable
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
            emptyDescription="Send a prompt on the right or toggle Live Data to inspect matching expenses."
          />
        </div>
      </div>

      <footer className="flex shrink-0 items-center justify-end gap-2.5 border-t border-divider-soft bg-canvas px-4 py-3 sm:px-6 sm:py-4">
        <Button
          id="ai-builder-cancel-btn"
          data-testid="ai-builder-cancel-btn"
          type="button"
          variant="secondary"
          size="md"
          aria-label="Cancel"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          id="ai-builder-save-btn"
          data-testid="ai-builder-save-btn"
          type="button"
          variant="primary"
          size="md"
          aria-label="Save & Build Report"
          loading={saving}
          onClick={onSave}
        >
          Save &amp; Build Report
        </Button>
      </footer>
    </section>
  );
}
