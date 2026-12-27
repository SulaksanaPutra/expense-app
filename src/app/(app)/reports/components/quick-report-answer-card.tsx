"use client";

import * as React from "react";
import { BookmarkPlus, Check, Download, Sparkles } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AiQuickChatDataResource } from "@/dto/ai-reports";
import type { ReportSpecResource } from "@/dto/report-templates";
import { downloadDynamicReportCsv } from "@/utils/export";
import { indexReportEntities } from "@/app/(app)/reports/utils/report-viewer-helpers";
import { ReportCellRenderer } from "@/app/(app)/reports/components/report-cell-renderer";

export interface QuickReportAnswerCardProps {
  turnId: string;
  isLoading?: boolean;
  data: AiQuickChatDataResource;
  meta?: {
    truncated?: boolean;
    totalCount?: number;
    cycleSlug?: string;
    lastSyncedAt?: string | null;
  } | null;
  cycleSlug?: string;
  isSaving?: boolean;
  isSaved?: boolean;
  rejectedOffline?: boolean;
  isLatestClarify?: boolean;
  quickChips?: string[];
  onCancelClarify?: () => void;
  onSelectCandidate: (label: string) => void;
  onSaveTemplate: () => void;
  onOpenInBuilder: (spec: ReportSpecResource, suggestedTitle?: string) => void;
}

export function QuickReportAnswerCard({
  turnId,
  isLoading = false,
  data,
  meta = null,
  cycleSlug,
  isSaving = false,
  isSaved = false,
  rejectedOffline = false,
  isLatestClarify = false,
  quickChips = [],
  onCancelClarify,
  onSelectCandidate,
  onSaveTemplate,
  onOpenInBuilder,
}: QuickReportAnswerCardProps): React.JSX.Element {
  const entityMap = React.useMemo(
    () => indexReportEntities(data.entities),
    [data.entities],
  );
  const previewRows = React.useMemo(
    () => data.rows.filter((_, idx) => idx < 10),
    [data.rows],
  );
  const displayColumns = React.useMemo(() => {
    const currencyKeysUsedByMoney = new Set(
      data.columns
        .filter((col) => col.type === "MONEY" && Boolean(col.currencyKey))
        .map((col) => col.currencyKey as string),
    );
    return data.columns.filter((col) => !currencyKeysUsedByMoney.has(col.key));
  }, [data.columns]);

  if (data.status === "UNSUPPORTED") {
    return (
      <AlertBanner
        id={`quick-chat-unsupported-${turnId}`}
        data-testid={`quick-chat-unsupported-${turnId}`}
        tone={rejectedOffline ? "warning" : "info"}
        title={rejectedOffline ? "Live AI unavailable" : "Unsupported in v1"}
        description={data.assistantMessage}
      />
    );
  }

  if (data.status === "CLARIFY") {
    const hasChips =
      data.clarificationCandidates.length > 0 || quickChips.length > 0;
    const canCancelClarify =
      isLatestClarify && hasChips && Boolean(onCancelClarify);
    return (
      <div
        data-testid={`quick-chat-clarify-${turnId}`}
        className="flex flex-col items-start gap-2"
      >
        <div className="w-fit max-w-xs self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2 text-sm text-on-surface sm:max-w-md">
          <p className="leading-relaxed">
            {data.assistantMessage}
            {canCancelClarify ? (
              <>
                {" "}
                <button
                  id="quick-chat-inline-cancel"
                  data-testid="quick-chat-inline-cancel"
                  type="button"
                  aria-label="Cancel current step"
                  onClick={onCancelClarify}
                  className="inline-flex min-h-11 cursor-pointer items-center px-2 font-medium text-danger underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary-focus sm:min-h-8"
                >
                  cancel
                </button>
              </>
            ) : null}
          </p>
        </div>
        {hasChips && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {data.clarificationCandidates.map((candidate) => (
              <Button
                key={`${candidate.entityType}-${candidate.id}`}
                id={`quick-chat-candidate-${turnId}-${candidate.id}`}
                data-testid={`quick-chat-candidate-${candidate.id}`}
                type="button"
                variant="secondary"
                size="sm"
                aria-label={candidate.label}
                onClick={() => onSelectCandidate(candidate.label)}
              >
                {candidate.label}
              </Button>
            ))}
            {quickChips.map((chip, idx) => (
              <Button
                key={`chip-${idx}-${chip}`}
                id={`quick-chat-clarify-chip-${turnId}-${idx}`}
                data-testid={`quick-chat-clarify-chip-${idx}`}
                type="button"
                variant="secondary"
                size="sm"
                aria-label={chip}
                onClick={() => onSelectCandidate(chip)}
              >
                {chip}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const totalRowCount =
    typeof meta?.totalCount === "number" ? meta.totalCount : data.rows.length;
  const isTruncated =
    Boolean(meta?.truncated) || totalRowCount > previewRows.length;
  const effectiveCycleSlug =
    data.scopeOverride?.cycleSlug ?? meta?.cycleSlug ?? cycleSlug;
  const showArtifactCard =
    isLoading ||
    previewRows.length > 0 ||
    displayColumns.length > 0 ||
    Boolean(data.spec);

  return (
    <div className="flex w-full flex-col items-start gap-2">
      <div
        data-testid={`quick-chat-bubble-${turnId}`}
        className="w-fit max-w-xs self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface sm:max-w-md"
      >
        <p className="leading-relaxed">{data.assistantMessage}</p>
      </div>

      {showArtifactCard ? (
        <div
          data-testid={`quick-chat-answer-card-${turnId}`}
          className="w-full overflow-hidden rounded-card border border-hairline bg-canvas"
        >
          <div className="flex items-center justify-between gap-2 border-b border-divider-soft px-4 py-3">
            <h3 className="min-w-0 truncate text-body-sm font-semibold text-ink">
              {data.suggestedName ?? "Report Summary"}
            </h3>
            {isTruncated ? (
              <Badge
                tone="warning"
                size="sm"
                data-testid={`quick-chat-truncation-${turnId}`}
                className="shrink-0 tabular-nums"
              >
                {totalRowCount > previewRows.length
                  ? `Showing ${previewRows.length} of ${totalRowCount} rows`
                  : "Results truncated"}
              </Badge>
            ) : null}
          </div>

          {isLoading ? (
            <div
              id={`quick-chat-loading-list-${turnId}`}
              role="status"
              aria-label="Loading quick report results..."
              className="px-4 py-3 text-body-sm text-outline"
            >
              Loading quick report results...
            </div>
          ) : previewRows.length > 0 && displayColumns.length > 0 ? (
            <div
              id={`quick-chat-cards-${turnId}`}
              data-testid={`quick-chat-cards-${turnId}`}
              aria-label={data.suggestedName ?? "Quick report results"}
              className="divide-y divide-divider-soft"
            >
              {previewRows.map((row) => (
                <dl
                  key={row.rowKey}
                  data-testid={`quick-chat-card-item-${row.rowKey}`}
                  className="flex flex-col gap-2 px-4 py-3"
                >
                  {displayColumns.map((column) => (
                    <div
                      key={`${row.rowKey}-${column.key}`}
                      className="flex items-center justify-between gap-3"
                    >
                      <dt className="shrink-0 text-label-sm font-medium text-on-surface-variant">
                        {column.label}
                      </dt>
                      <dd className="min-w-0 text-right text-body-sm text-ink">
                        <ReportCellRenderer
                          column={column}
                          row={row}
                          entityMap={entityMap}
                        />
                      </dd>
                    </div>
                  ))}
                </dl>
              ))}
            </div>
          ) : displayColumns.length > 0 ? (
            <div
              id={`quick-chat-empty-${turnId}`}
              role="status"
              className="px-4 py-3 text-body-sm text-outline"
            >
              No matching rows
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 border-t border-divider-soft bg-surface-pearl px-3.5 py-2.5">
            {data.spec ? (
              <Button
                id={`quick-chat-save-btn-${turnId}`}
                data-testid={`quick-chat-save-btn-${turnId}`}
                type="button"
                variant="secondary"
                size="sm"
                aria-label={isSaved ? "Saved" : "Save as Template"}
                loading={isSaving}
                disabled={isSaving || isSaved}
                leftIcon={
                  isSaved ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  )
                }
                onClick={onSaveTemplate}
              >
                {isSaved ? "Saved" : "Save as Template"}
              </Button>
            ) : null}
            {data.spec ? (
              <Button
                id={`quick-chat-builder-btn-${turnId}`}
                data-testid={`quick-chat-builder-btn-${turnId}`}
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() =>
                  data.spec &&
                  onOpenInBuilder(data.spec, data.suggestedName ?? undefined)
                }
              >
                Open in AI Builder
              </Button>
            ) : null}
            {data.columns.length > 0 && previewRows.length > 0 ? (
              <Button
                id={`quick-chat-export-btn-${turnId}`}
                data-testid={`quick-chat-export-btn-${turnId}`}
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() =>
                  downloadDynamicReportCsv({
                    templateName: data.suggestedName ?? "quick-report-chat",
                    cycleSlug: effectiveCycleSlug,
                    columns: data.columns,
                    rows: previewRows,
                    entities: data.entities,
                  })
                }
              >
                Export CSV
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
