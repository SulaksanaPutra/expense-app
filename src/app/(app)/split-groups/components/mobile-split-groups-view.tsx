"use client";

import * as React from "react";
import { Plus, RefreshCw } from "lucide-react";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { SegmentedOption } from "@/components/ui/SegmentedControl";
import type { ShellGroupSummary } from "@/components/shell/types";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { MobileArchivedList } from "./mobile-archived-list";
import { MobileGroupDetail } from "./mobile-group-detail";
import { MobileGroupList } from "./mobile-group-list";
import type { SimplifiedTransfer } from "./split-group-members-tab";
import type { SpotlightTab } from "./split-group-spotlight-header";
import type {
  GroupViewTab,
  SplitGroupMemberView,
  SplitGroupViewModel,
  ToastPayload,
} from "../utils/types";

export interface MobileSplitGroupsViewProps {
  viewTab: GroupViewTab;
  viewOptions: Array<SegmentedOption<GroupViewTab>>;
  onViewTabChange: (tab: GroupViewTab) => void;
  activeGroups: SplitGroupViewModel[];
  archivedGroups: SplitGroupViewModel[];
  selectedGroup: SplitGroupViewModel | null;
  spotlightTab: SpotlightTab;
  onSpotlightTabChange: (tab: SpotlightTab) => void;
  currentUserId?: string;
  loadError?: string | null;
  onRetry: () => void;
  onCreateGroup: () => void;
  onSelectGroup: (groupId: string) => void;
  onEditGroup: (group: SplitGroupViewModel) => void;
  onOpenSplitRules: (group: SplitGroupViewModel) => void;
  onOpenAuditLog: (group: SplitGroupViewModel) => void;
  onArchiveGroup: (group: SplitGroupViewModel) => void;
  onOpenEditRatios: () => void;
  inspectedArchivedId: string | null;
  onViewFinalLedger: (group: SplitGroupViewModel) => void;
  onClearInspectedArchived: () => void;
  restoringGroupId: string | null;
  onRestoreGroup: (group: SplitGroupViewModel) => void;
  onDeleteGroup: (group: SplitGroupViewModel) => void;
  simplifiedTransfers: SimplifiedTransfer[];
  sendingReminderKeys: Record<string, boolean>;
  getActiveCooldown: (
    groupId: string,
    debtorId: string,
  ) => ReminderCooldownResource | null;
  onSendReminder: (
    group: SplitGroupViewModel,
    member: SplitGroupMemberView,
  ) => void;
  onRemoveMember: (
    group: SplitGroupViewModel,
    member: SplitGroupMemberView,
  ) => void;
  onOpenSettlementModal: (debtKey: string) => void;
  copiedGroupId: string | null;
  copyStatusText: string;
  onCopyInviteLink: (group: SplitGroupViewModel) => void;
  onLeaveGroup: (group: SplitGroupViewModel) => void;
  onRulesSaved: (
    group: SplitGroupViewModel,
    shellGroup: ShellGroupSummary,
  ) => void;
  onNotify: (toast: ToastPayload) => void;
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
          tone="error"
          title="Could not load split groups"
          description={loadError}
          action={
            <Button
              id="mobile-split-groups-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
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
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
