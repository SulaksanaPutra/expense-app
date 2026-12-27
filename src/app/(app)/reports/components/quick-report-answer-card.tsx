"use client";

import * as React from "react";
import { BookmarkPlus, Check, Download, Sparkles } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableLoading,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AiQuickChatDataResource } from "@/dto/ai-reports";
import type { ReportSpecResource } from "@/dto/report-templates";
import { cn } from "@/utils/cn";
import { downloadDynamicReportCsv } from "@/utils/export";
import {
  getReportColumnAlignClass,
  indexReportEntities,
} from "@/app/(app)/reports/utils/report-viewer-helpers";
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

  if (!isLoading && previewRows.length === 0) {
    return (
      <div
        data-testid={`quick-chat-answer-card-${turnId}`}
        className="w-fit max-w-xs self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2 text-sm text-on-surface sm:max-w-md"
      >
        <p className="leading-relaxed">{data.assistantMessage}</p>
      </div>
    );
  }

  return (
    <div
      data-testid={`quick-chat-answer-card-${turnId}`}
      className="overflow-hidden rounded-card border border-hairline bg-canvas"
    >
      <div className="flex flex-col gap-2 border-b border-divider-soft p-4">
        <p className="text-body-sm leading-relaxed text-on-surface">
          {data.assistantMessage}
        </p>
        {isTruncated && (
          <div className="flex flex-wrap items-center gap-1.5">
            {isTruncated && (
              <Badge
                tone="warning"
                size="sm"
                data-testid={`quick-chat-truncation-${turnId}`}
                className="tabular-nums"
              >
                {totalRowCount > previewRows.length
                  ? `Showing ${previewRows.length} of ${totalRowCount} rows`
                  : "Results truncated"}
              </Badge>
            )}
          </div>
        )}
      </div>

      {data.columns.length > 0 && (
        <Table
          id={`quick-chat-table-${turnId}`}
          aria-label={data.suggestedName ?? "Quick report results"}
          bordered={false}
        >
          <TableHeader>
            <TableRow>
              {data.columns.map((column) => (
                <TableHead
                  key={column.key}
                  className={cn(
                    "whitespace-nowrap text-label-sm uppercase tracking-wider",
                    getReportColumnAlignClass(column),
                  )}
                >
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableLoading
                colSpan={Math.max(1, data.columns.length)}
                rows={3}
                label="Loading quick report results..."
              />
            ) : previewRows.length === 0 ? (
              <TableEmpty
                aria-label="No matching rows"
                colSpan={Math.max(1, data.columns.length)}
                title="No matching rows"
              />
            ) : (
              previewRows.map((row) => (
                <TableRow key={row.rowKey}>
                  {data.columns.map((column) => (
                    <TableCell
                      key={`${row.rowKey}-${column.key}`}
                      className={cn(
                        "whitespace-nowrap text-body-sm",
                        getReportColumnAlignClass(column),
                      )}
                    >
                      <ReportCellRenderer
                        column={column}
                        row={row}
                        entityMap={entityMap}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-divider-soft bg-surface-pearl px-4 py-3">
        {data.spec && (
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
        )}
        {data.spec && (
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
        )}
        {data.columns.length > 0 && previewRows.length > 0 && (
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
        )}
      </div>
    </div>
  );
}
