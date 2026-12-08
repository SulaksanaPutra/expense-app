"use client";

import * as React from "react";
import {
  CheckCircle2,
  Download,
  PlusSquare,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  Dialog,
  SearchInput,
  SegmentedControl,
  TabPanel,
} from "@/components/ui";
import { cn } from "@/utils/cn";
import type { BadgeTone, SegmentedOption } from "@/components/ui";
import type {
  GroupAuditLogResource,
  ListGroupAuditLogsRequest,
} from "@/dto/audit-logs";
import type { GroupResource } from "@/dto/groups";
import {
  buildAuditLogExportPayload,
  filterAuditLogEntries,
} from "./group-ui-helpers";

type AuditLogUiFilter = NonNullable<ListGroupAuditLogsRequest["filter"]>;
type GroupAuditLogEntry = GroupAuditLogResource;
type SplitGroupDetail = GroupResource;

export interface AuditLogDrawerProps {
  open: boolean;
  onClose: () => void;
  group: SplitGroupDetail;
}

const FILTER_OPTIONS: Array<SegmentedOption<AuditLogUiFilter>> = [
  { value: "ALL", label: "All Events", panelId: "audit-log-panel-ALL" },
  { value: "EXPENSES", label: "Expenses", panelId: "audit-log-panel-EXPENSES" },
  { value: "RULES", label: "Rules", panelId: "audit-log-panel-RULES" },
  { value: "SETTLEMENTS", label: "Settlements", panelId: "audit-log-panel-SETTLEMENTS" },
];

function getEntryBadgeMeta(entry: GroupAuditLogEntry): {
  label: string;
  tone: BadgeTone;
} {
  switch (entry.eventType) {
    case "EXPENSE_ADDED":
      return { label: "Expense Added", tone: "neutral" };
    case "EXPENSE_REVISION":
      return { label: "Expense Edited", tone: "warning" };
    case "SETTLEMENT_RECORDED":
      return { label: "Settled", tone: "success" };
    case "RATIOS_UPDATED":
    case "SPLIT_MODE_CHANGED":
    case "NEEDS_RATIO_UPDATE_CLEARED":
    case "NEEDS_RATIO_UPDATE_FLAGGED":
      return { label: "Rule Updated", tone: "info" };
    case "MEMBER_JOINED":
      return { label: "Member Joined", tone: "neutral" };
    case "MEMBER_REMOVED":
    case "MEMBER_LEFT":
      return { label: "Member Removed", tone: "warning" };
    case "INVITE_LINK_REGENERATED":
      return { label: "Invite Updated", tone: "info" };
    case "GROUP_CREATED":
      return { label: "Group Created", tone: "info" };
    case "GROUP_ARCHIVED":
      return { label: "Archived", tone: "warning" };
    default:
      return { label: "Event", tone: "neutral" };
  }
}

function renderEntryIcon(entry: GroupAuditLogEntry) {
  if (
    entry.eventType === "EXPENSE_ADDED" ||
    entry.eventType === "EXPENSE_REVISION"
  ) {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <PlusSquare className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (entry.eventType === "SETTLEMENT_RECORDED") {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (
    entry.eventType === "MEMBER_JOINED" ||
    entry.eventType === "MEMBER_REMOVED" ||
    entry.eventType === "MEMBER_LEFT"
  ) {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant">
        <UserPlus className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
      <Settings className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

function formatAuditTimestamp(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed);
}

function sanitizeAuditDetail(detail: string): string {
  return detail.replaceAll(
    "Existing Expense.split_breakdown snapshots remain untouched.",
    "Existing expense split records remain unchanged.",
  );
}

function mergeAuditEntries(
  primary: GroupAuditLogEntry[],
  secondary: GroupAuditLogEntry[],
): GroupAuditLogEntry[] {
  const byId = new Map<string, GroupAuditLogEntry>();
  for (const item of secondary) {
    byId.set(item.id, item);
  }
  for (const item of primary) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export function AuditLogDrawer({ open, onClose, group }: AuditLogDrawerProps) {
  const [filter, setFilter] = React.useState<AuditLogUiFilter>("ALL");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [fetchedState, setFetchedState] = React.useState<{
    groupId: string;
    entries: GroupAuditLogEntry[];
  } | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const response = await fetch(
          `/api/audit-logs?groupId=${encodeURIComponent(group.id)}`,
        );
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(payload.error || "Unable to load audit log.");
        }
        const payload = (await response.json()) as {
          data?: GroupAuditLogEntry[];
        };
        if (!cancelled) {
          setFetchedState({
            groupId: group.id,
            entries: Array.isArray(payload.data) ? payload.data : [],
          });
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : "Unable to load audit log history.",
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [group.id, open, refreshTick]);

  const handleRefresh = React.useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const hasFetchedCurrentGroup = fetchedState?.groupId === group.id;
  const showInitialSkeleton = open && (isLoading || !hasFetchedCurrentGroup) && !loadError;

  const entries = React.useMemo(() => {
    const localEntries = group.auditLogs ?? [];
    const merged = !hasFetchedCurrentGroup
      ? localEntries
      : mergeAuditEntries(localEntries, fetchedState.entries);
    return merged.map((entry) => ({
      ...entry,
      details: entry.details.map(sanitizeAuditDetail),
    }));
  }, [fetchedState, group.auditLogs, hasFetchedCurrentGroup]);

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
      open={open}
      onClose={onClose}
      title={`Audit Log · ${group.name}`}
      description="Chronological record of group expenses, split edits, and settlements."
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
      <div data-testid="audit-log-drawer" className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedControl
            id="audit-log-filter-tabs"
            idPrefix="audit-log-filter-tabs"
            ariaLabel="Filter audit log events"
            variant="pill-tabs"
            options={FILTER_OPTIONS}
            value={filter}
            onChange={(val) => setFilter(val)}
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
                  <div className="h-8 w-8 shrink-0 animate-pulse motion-reduce:animate-none rounded-full bg-surface-container-low" />
                  <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
                    <div className="h-3.5 w-3/4 animate-pulse motion-reduce:animate-none rounded-sm bg-hairline" />
                    <div className="h-3 w-1/2 animate-pulse motion-reduce:animate-none rounded-sm bg-hairline/70" />
                  </div>
                </div>
                <div className="h-5 w-24 shrink-0 animate-pulse motion-reduce:animate-none rounded-pill bg-surface-container-low" />
              </div>
            ))}
            <span className="sr-only">Loading audit history...</span>
          </div>
        )}

        {loadError && entries.length === 0 && (
          <AlertBanner
            tone="error"
            title="Could not load audit history"
            description={loadError}
            action={
              <Button
                id="audit-log-retry-btn"
                type="button"
                variant="secondary"
                size="sm"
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

        {!showInitialSkeleton && !loadError && filteredEntries.length === 0 && (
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
            {filteredEntries.map((entry) => {
              const badgeMeta = getEntryBadgeMeta(entry);
              const primaryDetail = entry.details[0];
              return (
                <li
                  key={entry.id}
                  className="flex flex-col justify-between gap-2.5 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {renderEntryIcon(entry)}
                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm font-medium leading-snug text-on-surface">
                        {entry.summary}
                      </p>
                      <p className="mt-0.5 text-xs text-outline tabular-nums">
                        {primaryDetail ? `${primaryDetail} · ` : ""}
                        <time dateTime={entry.createdAt}>
                          {formatAuditTimestamp(entry.createdAt)}
                        </time>
                      </p>
                      {entry.details.length > 1 && (
                        <ul className="mt-1 space-y-0.5 text-label-sm text-on-surface-variant">
                          {entry.details.slice(1).map((detail, idx) => (
                            <li key={`${entry.id}-detail-${idx}`}>{detail}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 self-start sm:self-center">
                    <Badge tone={badgeMeta.tone} size="sm">
                      {badgeMeta.label}
                    </Badge>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        </TabPanel>
      </div>
    </Dialog>
  );
}
