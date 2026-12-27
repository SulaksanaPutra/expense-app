"use client";
import { groupKeys } from "@/utils/query-keys";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { ListGroupAuditLogsRequest } from "@/dto/audit-logs";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, RefreshCw, ShieldCheck } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/input";
import { SegmentedControl, TabPanel } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import { cn } from "@/utils/cn";
import { fetchJsonOrEmptyList } from "@/utils/http";
import { AuditLogEntryRow } from "@/app/(app)/split-groups/components/audit-log-entry-row";
import {
  buildAuditLogExportPayload,
  filterAuditLogEntries,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";

export interface AuditLogDrawerProps {
  open: boolean;
  onClose: () => void;
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
}

const FILTER_OPTIONS: Array<
  SegmentedOptionProps<NonNullable<ListGroupAuditLogsRequest["filter"]>>
> = [
  { value: "ALL", label: "All Events", panelId: "audit-log-panel-ALL" },
  { value: "EXPENSES", label: "Expenses", panelId: "audit-log-panel-EXPENSES" },
  { value: "RULES", label: "Rules", panelId: "audit-log-panel-RULES" },
  {
    value: "SETTLEMENTS",
    label: "Settlements",
    panelId: "audit-log-panel-SETTLEMENTS",
  },
];

function sanitizeAuditDetail(detail: string): string {
  return detail.replaceAll(
    "Existing Expense.split_breakdown snapshots remain untouched.",
    "Existing expense split records remain unchanged.",
  );
}

function mergeAuditEntries(
  primary: GroupAuditLogResource[],
  secondary: GroupAuditLogResource[],
): GroupAuditLogResource[] {
  const byId = new Map<string, GroupAuditLogResource>();
  const serverKeys = new Set<string>();
  for (const item of secondary) {
    byId.set(item.id, item);
    serverKeys.add(`${item.groupId}|${item.category}|${item.summary}`);
  }
  for (const item of primary) {
    if (
      item.id.startsWith("audit-ratios-") &&
      serverKeys.has(`${item.groupId}|${item.category}|${item.summary}`)
    ) {
      continue;
    }
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export function AuditLogDrawer({ open, onClose, group }: AuditLogDrawerProps) {
  const [filter, setFilter] =
    React.useState<NonNullable<ListGroupAuditLogsRequest["filter"]>>("ALL");
  const [searchQuery, setSearchQuery] = React.useState("");
  const auditLogsQuery = useQuery({
    queryKey: groupKeys.auditLogs(group.id),
    queryFn: async ({ signal }) => {
      const payload = await fetchJsonOrEmptyList<{
        data: GroupAuditLogResource[];
      }>(`/api/audit-logs?groupId=${encodeURIComponent(group.id)}`, signal);
      return Array.isArray(payload.data) ? payload.data : [];
    },
    enabled: open,
    staleTime: 30_000,
  });

  const handleRefresh = React.useCallback(() => {
    void auditLogsQuery.refetch();
  }, [auditLogsQuery]);

  const hasFetchedCurrentGroup = auditLogsQuery.data !== undefined;
  const loadError =
    auditLogsQuery.error instanceof Error
      ? auditLogsQuery.error.message
      : auditLogsQuery.isError
        ? "Unable to load audit log history."
        : null;
  const showInitialSkeleton =
    open &&
    (auditLogsQuery.isPending ||
      auditLogsQuery.isFetching ||
      !hasFetchedCurrentGroup) &&
    !loadError;

  const entries = React.useMemo(() => {
    const localEntries = group.auditLogs ?? [];
    const merged = !hasFetchedCurrentGroup
      ? localEntries
      : mergeAuditEntries(localEntries, auditLogsQuery.data);
    return merged.map((entry) => ({
      ...entry,
      details: entry.details.map(sanitizeAuditDetail),
    }));
  }, [auditLogsQuery.data, group.auditLogs, hasFetchedCurrentGroup]);

  const filteredEntries = React.useMemo(
    () => filterAuditLogEntries(entries, filter, searchQuery),
    [entries, filter, searchQuery],
  );

  const handleExportLog = React.useCallback(() => {
    const payload = buildAuditLogExportPayload(group.name, filteredEntries);
    const blob = new Blob([payload], { type: "application/json" });
    if (typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${group.slug || "group"}-audit-log.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
  }, [filteredEntries, group.name, group.slug]);

  return (
    <Dialog
      id="audit-log-dialog"
      open={open}
      onClose={onClose}
      title={`Audit Log · ${group.name}`}
      ariaDescribedBy="audit-log-description"
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-outline tabular-nums">
            Showing {filteredEntries.length} of {entries.length}{" "}
            {entries.length === 1 ? "event" : "events"}
          </span>
          <div className="flex items-center gap-2">
            <Button
              id="audit-log-export-btn"
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              disabled={filteredEntries.length === 0}
              onClick={handleExportLog}
            >
              Export Log
            </Button>
            <Button
              id="audit-log-close-btn"
              type="button"
              variant="primary"
              size="sm"
              onClick={onClose}
            >
              Close
            </Button>
          </div>
        </div>
      }
    >
      <div data-testid="audit-log-drawer" className="flex flex-col gap-2.5 sm:gap-4">
        <p
          id="audit-log-description"
          className="line-clamp-2 text-body-sm leading-relaxed text-on-surface-variant sm:line-clamp-none"
        >
          Chronological record of group expenses, split edits, and settlements.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <SegmentedControl
            id="audit-log-filter-tabs"
            idPrefix="audit-log-filter-tabs"
            ariaLabel="Filter audit log events"
            variant="pill-tabs"
            options={FILTER_OPTIONS}
            value={filter}
            onChange={setFilter}
            className="w-full sm:w-auto"
          />
          <SearchInput
            id="audit-log-search-input"
            size="sm"
            aria-label="Filter log"
            placeholder="Filter log..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => setSearchQuery("")}
            containerClassName="w-full sm:w-52"
          />
        </div>

        <TabPanel
          id={`audit-log-panel-${filter}`}
          tabId={`audit-log-filter-tabs-tab-${filter}`}
          active
        >
          {showInitialSkeleton && entries.length === 0 && (
            <div
              id="audit-log-loading-skeleton"
              data-testid="audit-log-loading-skeleton"
              role="status"
              aria-busy="true"
              aria-label="Loading audit history"
              className="flex min-h-64 flex-col divide-y divide-outline-variant/40"
            >
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-surface-container-low motion-reduce:animate-none" />
                    <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
                      <div className="h-3.5 w-3/4 animate-pulse rounded-sm bg-hairline motion-reduce:animate-none" />
                      <div className="h-3 w-1/2 animate-pulse rounded-sm bg-hairline/70 motion-reduce:animate-none" />
                    </div>
                  </div>
                  <div className="h-5 w-24 shrink-0 animate-pulse rounded-pill bg-surface-container-low motion-reduce:animate-none" />
                </div>
              ))}
              <span className="sr-only">Loading audit history...</span>
            </div>
          )}

          {loadError && entries.length === 0 && (
            <AlertBanner
              id="audit-log-error-banner"
              aria-label="Could not load audit history"
              tone="error"
              title="Could not load audit history"
              description={loadError}
              action={
                <Button
                  id="audit-log-retry-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label="Retry loading audit history"
                  leftIcon={
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={handleRefresh}
                >
                  Retry
                </Button>
              }
            />
          )}

          {!showInitialSkeleton &&
            !loadError &&
            filteredEntries.length === 0 && (
              <Card
                variant="sub-card"
                padding="md"
                className="flex flex-col items-center gap-2 py-10 text-center"
              >
                <ShieldCheck
                  className="h-6 w-6 text-outline"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-on-surface">
                  No matching audit events
                </p>
                <p className="max-w-xs text-xs leading-relaxed text-outline">
                  {searchQuery.trim()
                    ? "Try clearing your search text or switching event filters."
                    : filter === "ALL"
                      ? "Expenses, split rule updates, member joins, and settlements will appear here."
                      : "Switch to All Events or perform an action in this category to see history."}
                </p>
              </Card>
            )}

          {filteredEntries.length > 0 && (
            <ol
              aria-label="Group audit log entries"
              className={cn(
                "divide-y divide-outline-variant/40",
                !showInitialSkeleton && "motion-page-reveal",
              )}
            >
              {filteredEntries.map((entry) => (
                <AuditLogEntryRow key={entry.id} entry={entry} />
              ))}
            </ol>
          )}
        </TabPanel>
      </div>
    </Dialog>
  );
}
