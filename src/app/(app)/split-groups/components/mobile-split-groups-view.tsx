"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Archive, Plus, RefreshCw, Users } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { formatMinorUnits } from "@/utils/money";
import { MobileArchivedList } from "@/app/(app)/split-groups/components/mobile-archived-list";
import { MobileGroupDetail } from "@/app/(app)/split-groups/components/mobile-group-detail";
import {
  getNetAmountColorClass,
  MobileGroupList,
} from "@/app/(app)/split-groups/components/mobile-group-list";

export interface MobileSplitGroupsViewProps {
  isLoading?: boolean;
  viewTab: "active" | "archived";
  viewOptions: Array<SegmentedOptionProps<"active" | "archived">>;
  onViewTabChange: (tab: "active" | "archived") => void;
  activeGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  archivedGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  selectedGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  spotlightTab: "members" | "rules";
  onSpotlightTabChange: (tab: "members" | "rules") => void;
  currentUserId?: string;
  loadError?: string | null;
  onRetry: () => void;
  onCreateGroup: () => void;
  onSelectGroup: (groupId: string) => void;
  onEditGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onOpenSplitRules: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onOpenAuditLog: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onArchiveGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onOpenEditRatios: () => void;
  inspectedArchivedId: string | null;
  onViewFinalLedger: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onClearInspectedArchived: () => void;
  restoringGroupId: string | null;
  onRestoreGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onDeleteGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  simplifiedTransfers: {
    payer: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
    recipient: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
    amountCents: number;
  }[];
  sendingReminderKeys: Record<string, boolean>;
  getActiveCooldown: (
    groupId: string,
    debtorId: string,
  ) => ReminderCooldownResource | null;
  onSendReminder: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number],
  ) => void;
  onRemoveMember: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number],
  ) => void;
  onOpenSettlementModal: (debtKey: string) => void;
  copiedGroupId: string | null;
  copyStatusText: string;
  onCopyInviteLink: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onLeaveGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onRulesSaved: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    },
  ) => void;
  onRegisterRulesGuard?: (
    guard: {
      hasPending: boolean;
      canFlush: boolean;
      flush: () => Promise<boolean>;
      discard: () => void;
    } | null,
  ) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function MobileSplitGroupsView({
  isLoading = false,
  viewTab,
  onViewTabChange,
  activeGroups,
  archivedGroups,
  selectedGroup,
  currentUserId,
  loadError,
  onRetry,
  onCreateGroup,
  onSelectGroup,
  onOpenEditRatios,
  inspectedArchivedId,
  onViewFinalLedger,
  onClearInspectedArchived,
  restoringGroupId,
  onRestoreGroup,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  onSendReminder,
  onOpenSettlementModal,
  copiedGroupId,
  copyStatusText,
  onCopyInviteLink,
}: MobileSplitGroupsViewProps) {
  const searchParams = useSearchParams();
  const urlGroupId = searchParams.get("group");
  const initialOpenGroupId =
    urlGroupId && urlGroupId !== "all" ? urlGroupId : null;
  const [openGroupId, setOpenGroupId] = React.useState<string | null>(
    initialOpenGroupId,
  );
  const topAnchorRef = React.useRef<HTMLDivElement | null>(null);
  const detailCardRef = React.useRef<HTMLElement | null>(null);

  const focusDetail = React.useCallback(() => {
    requestAnimationFrame(() => {
      detailCardRef.current?.focus({ preventScroll: true });
      topAnchorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, []);

  const handleOpenMobileGroup = React.useCallback(
    (groupId: string) => {
      setOpenGroupId(groupId);
      onSelectGroup(groupId);
      focusDetail();
    },
    [focusDetail, onSelectGroup],
  );

  const handleBackToAllGroups = React.useCallback(() => {
    setOpenGroupId(null);
    if (viewTab === "archived" && inspectedArchivedId !== null) {
      onClearInspectedArchived();
    }
    topAnchorRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, [inspectedArchivedId, onClearInspectedArchived, viewTab]);

  const showDetailView =
    !isLoading &&
    Boolean(selectedGroup) &&
    ((viewTab === "active" &&
      openGroupId !== null &&
      selectedGroup?.id === openGroupId) ||
      (viewTab === "archived" && inspectedArchivedId !== null));

  const visibleGroups = viewTab === "active" ? activeGroups : archivedGroups;
  const displayCurrency =
    visibleGroups[0]?.baseCurrency ??
    activeGroups[0]?.baseCurrency ??
    archivedGroups[0]?.baseCurrency ??
    "USD";
  const totalTurnoverCents = visibleGroups.reduce(
    (sum, g) =>
      sum +
      (viewTab === "active"
        ? g.cycleTurnoverCents
        : (g.totalSettledCents ?? 0)),
    0,
  );
  const totalNetCents = visibleGroups.reduce(
    (sum, g) => sum + g.userNetLedgerCents,
    0,
  );
  const netDisplay = `${formatMinorUnits(totalNetCents, displayCurrency, {
    showPlus: totalNetCents !== 0,
  })} net`;
  const groupCountLabel = `${visibleGroups.length} ${
    visibleGroups.length === 1 ? "GROUP" : "GROUPS"
  }`;

  return (
    <div className="flex flex-col gap-3.5 pb-12 tabular-nums lg:hidden">
      <div ref={topAnchorRef} aria-hidden="true" />

      {showDetailView && selectedGroup ? (
        <MobileGroupDetail
          detailCardRef={detailCardRef}
          group={selectedGroup}
          currentUserId={currentUserId}
          simplifiedTransfers={simplifiedTransfers}
          sendingReminderKeys={sendingReminderKeys}
          getActiveCooldown={getActiveCooldown}
          copiedGroupId={copiedGroupId}
          copyStatusText={copyStatusText}
          onBackToAllGroups={handleBackToAllGroups}
          onOpenEditRatios={onOpenEditRatios}
          onSendReminder={onSendReminder}
          onOpenSettlementModal={onOpenSettlementModal}
          onCopyInviteLink={onCopyInviteLink}
        />
      ) : (
        <>
          <header className="flex items-center justify-between gap-2">
            <h1 className="font-display text-headline-lg font-semibold tracking-tight text-on-surface">
              Split Groups
            </h1>
          </header>

          <section className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface-container-lowest px-4 py-3">
            <div className="min-w-0">
              <p className="text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
                {viewTab === "active" ? "ACTIVE" : "ARCHIVED"} ·{" "}
                {groupCountLabel}
              </p>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-headline-sm font-semibold text-ink tabular-nums">
                <span>
                  {formatMinorUnits(totalTurnoverCents, displayCurrency)}
                </span>
                <span className={getNetAmountColorClass(totalNetCents)}>
                  ({netDisplay})
                </span>
              </p>
            </div>
            <Button
              id="mobile-split-groups-toggle-view-btn"
              type="button"
              variant="secondary"
              size="sm"
              aria-label={
                viewTab === "active"
                  ? `View archived groups (${archivedGroups.length})`
                  : `View active groups (${activeGroups.length})`
              }
              leftIcon={
                viewTab === "active" ? (
                  <Archive
                    className="h-3.5 w-3.5 text-primary"
                    aria-hidden="true"
                  />
                ) : (
                  <Users
                    className="h-3.5 w-3.5 text-primary"
                    aria-hidden="true"
                  />
                )
              }
              onClick={() => {
                setOpenGroupId(null);
                onViewTabChange(viewTab === "active" ? "archived" : "active");
              }}
              className="h-11 shrink-0 bg-surface-pearl px-3.5 text-xs font-semibold text-ink sm:h-8 sm:px-3"
            >
              <span>{viewTab === "active" ? "Archived" : "Active"}</span>
              {viewTab === "active" && archivedGroups.length > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-label-sm font-semibold text-on-primary tabular-nums">
                  {archivedGroups.length}
                </span>
              )}
            </Button>
          </section>

          {viewTab === "active" && (
            <Button
              id="mobile-split-groups-create-btn"
              type="button"
              variant="primary"
              size="md"
              fullWidth
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={onCreateGroup}
              aria-label="New Group"
            >
              New Group
            </Button>
          )}

          {loadError && (
            <AlertBanner
              id="mobile-split-groups-error-banner"
              aria-label="Could not load split groups"
              tone="error"
              title="Could not load split groups"
              description={loadError}
              action={
                <Button
                  id="mobile-split-groups-retry-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label="Retry"
                  leftIcon={
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={onRetry}
                >
                  Retry
                </Button>
              }
            />
          )}

          {isLoading && (
            <div
              data-testid="mobile-split-groups-skeleton"
              role="status"
              aria-busy="true"
              aria-label="Loading split groups"
              className="divide-y divide-divider-soft overflow-hidden rounded-panel border border-hairline bg-surface-container-lowest"
            >
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex flex-col gap-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-hairline" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="h-3.5 w-32 max-w-full animate-pulse rounded-full bg-hairline" />
                        <div className="h-3 w-24 max-w-full animate-pulse rounded-full bg-hairline/70" />
                      </div>
                    </div>
                    <div className="shrink-0 space-y-1.5 text-right">
                      <div className="ml-auto h-3.5 w-14 animate-pulse rounded-full bg-hairline" />
                      <div className="ml-auto h-3 w-16 animate-pulse rounded-full bg-hairline/70" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <div className="h-5 w-16 animate-pulse rounded-pill bg-surface-container-low" />
                      <div className="h-5 w-14 animate-pulse rounded-pill bg-surface-container-low" />
                    </div>
                    <div className="h-4 w-12 animate-pulse rounded-full bg-hairline/70" />
                  </div>
                </div>
              ))}
              <span className="sr-only">Loading split groups...</span>
            </div>
          )}

          {!isLoading && viewTab === "active" && (
            <MobileGroupList
              activeGroups={activeGroups}
              loadError={loadError}
              onSelectGroup={handleOpenMobileGroup}
            />
          )}

          {!isLoading && viewTab === "archived" && (
            <MobileArchivedList
              archivedGroups={archivedGroups}
              restoringGroupId={restoringGroupId}
              onViewFinalLedger={(archived) => {
                onViewFinalLedger(archived);
                focusDetail();
              }}
              onRestoreGroup={onRestoreGroup}
            />
          )}
        </>
      )}
    </div>
  );
}
