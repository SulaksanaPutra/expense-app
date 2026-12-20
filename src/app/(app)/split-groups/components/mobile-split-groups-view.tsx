"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Plus, RefreshCw } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { MobileArchivedList } from "@/app/(app)/split-groups/components/mobile-archived-list";
import { MobileGroupDetail } from "@/app/(app)/split-groups/components/mobile-group-detail";
import { MobileGroupList } from "@/app/(app)/split-groups/components/mobile-group-list";

export interface MobileSplitGroupsViewProps {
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
  onRegisterRulesGuard?: (guard: {
  hasPending: boolean;
  canFlush: boolean;
  flush: () => Promise<boolean>;
  discard: () => void;
} | null) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function MobileSplitGroupsView({
  viewTab,
  viewOptions,
  onViewTabChange,
  activeGroups,
  archivedGroups,
  selectedGroup,
  spotlightTab,
  onSpotlightTabChange,
  currentUserId,
  loadError,
  onRetry,
  onCreateGroup,
  onSelectGroup,
  onEditGroup,
  onOpenSplitRules,
  onOpenAuditLog,
  onArchiveGroup,
  onOpenEditRatios,
  inspectedArchivedId,
  onViewFinalLedger,
  onClearInspectedArchived,
  restoringGroupId,
  onRestoreGroup,
  onDeleteGroup,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  onSendReminder,
  onRemoveMember,
  onOpenSettlementModal,
  copiedGroupId,
  copyStatusText,
  onCopyInviteLink,
  onLeaveGroup,
  onRulesSaved,
  onRegisterRulesGuard,
  onNotify,
}: MobileSplitGroupsViewProps) {
  const [dismissedGroupId, setDismissedGroupId] = React.useState<string | null>(
    null,
  );
  const topAnchorRef = React.useRef<HTMLDivElement | null>(null);
  const detailCardRef = React.useRef<HTMLElement | null>(null);

  const scrollToDetail = React.useCallback(() => {
    requestAnimationFrame(() => {
      detailCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
      detailCardRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const handleSelectMobileGroup = React.useCallback(
    (groupId: string) => {
      setDismissedGroupId(null);
      onSelectGroup(groupId);
      scrollToDetail();
    },
    [onSelectGroup, scrollToDetail],
  );

  const handleBackToAllGroups = React.useCallback(() => {
    setDismissedGroupId(selectedGroup?.id ?? null);
    if (viewTab === "archived" && inspectedArchivedId !== null) {
      onClearInspectedArchived();
    }
    topAnchorRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, [
    inspectedArchivedId,
    onClearInspectedArchived,
    selectedGroup?.id,
    viewTab,
  ]);

  const isDetailDismissed =
    dismissedGroupId !== null && dismissedGroupId === selectedGroup?.id;

  const showDetailCard =
    Boolean(selectedGroup) &&
    ((viewTab === "active" && !isDetailDismissed) ||
      (viewTab === "archived" && inspectedArchivedId !== null));

  return (
    <div className="flex flex-col gap-4 pb-12 tabular-nums lg:hidden">
      <div ref={topAnchorRef} aria-hidden="true" />

      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-headline-lg font-semibold tracking-tight text-on-surface">
          Split Groups
        </h1>
        <Button
          id="mobile-split-groups-create-btn"
          type="button"
          variant="primary"
          size="sm"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onCreateGroup}
        >
          New Group
        </Button>
      </header>

      <SegmentedControl
        id="mobile-split-groups-view-tabs"
        idPrefix="mobile-split-groups-view-tabs"
        variant="pill-tabs"
        fullWidth
        ariaLabel="Group status view"
        options={viewOptions}
        value={viewTab}
        onChange={(next) => {
          setDismissedGroupId(null);
          onViewTabChange(next);
        }}
      />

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

      {viewTab === "active" && (
        <MobileGroupList
          activeGroups={activeGroups}
          selectedGroupId={selectedGroup?.id ?? null}
          isDetailDismissed={isDetailDismissed}
          loadError={loadError}
          onCreateGroup={onCreateGroup}
          onSelectGroup={handleSelectMobileGroup}
          onEditGroup={onEditGroup}
          onOpenSplitRules={(g) => {
            setDismissedGroupId(null);
            onOpenSplitRules(g);
          }}
          onOpenAuditLog={onOpenAuditLog}
          onArchiveGroup={onArchiveGroup}
        />
      )}

      {viewTab === "archived" && (
        <MobileArchivedList
          archivedGroups={archivedGroups}
          restoringGroupId={restoringGroupId}
          onViewFinalLedger={(archived) => {
            onViewFinalLedger(archived);
            scrollToDetail();
          }}
          onRestoreGroup={onRestoreGroup}
          onDeleteGroup={onDeleteGroup}
        />
      )}

      {showDetailCard && selectedGroup && (
        <MobileGroupDetail
          detailCardRef={detailCardRef}
          group={selectedGroup}
          spotlightTab={spotlightTab}
          onSpotlightTabChange={onSpotlightTabChange}
          currentUserId={currentUserId}
          simplifiedTransfers={simplifiedTransfers}
          sendingReminderKeys={sendingReminderKeys}
          getActiveCooldown={getActiveCooldown}
          copiedGroupId={copiedGroupId}
          copyStatusText={copyStatusText}
          onBackToAllGroups={handleBackToAllGroups}
          onOpenEditRatios={onOpenEditRatios}
          onSendReminder={onSendReminder}
          onRemoveMember={onRemoveMember}
          onOpenSettlementModal={onOpenSettlementModal}
          onCopyInviteLink={onCopyInviteLink}
          onArchiveGroup={onArchiveGroup}
          onLeaveGroup={onLeaveGroup}
          onRulesSaved={onRulesSaved}
          onRegisterRulesGuard={onRegisterRulesGuard}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
