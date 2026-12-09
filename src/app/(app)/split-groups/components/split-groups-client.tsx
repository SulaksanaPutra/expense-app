"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { SegmentedOption } from "@/components/ui/SegmentedControl";
import { useActiveGroup } from "@/components/shell/ActiveGroupContext";
import { useIsDesktop } from "@/components/shell/useIsDesktop";
import { useGroupsState } from "@/app/(app)/split-groups/hooks/use-groups-state";
import { formatCycleLabel } from "@/utils/url-state";
import { DesktopSplitGroupsView } from "./desktop-split-groups-view";
import { MobileSplitGroupsView } from "./mobile-split-groups-view";
import { SplitGroupsModals } from "./split-groups-modals";
import type { SpotlightTab } from "./split-group-spotlight-header";
import type {
  GroupViewTab,
  SplitGroupMemberView,
  SplitGroupViewModel,
  SplitGroupsPageData,
} from "../utils/types";
import { useSplitGroupActions } from "../hooks/use-split-group-actions";

export type { SplitGroupsPageData };

export interface SplitGroupsClientProps {
  initialData: SplitGroupsPageData;
  defaultCurrency?: string;
}

export function SplitGroupsClient({
  initialData,
  defaultCurrency = "USD",
}: SplitGroupsClientProps) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const {
    activeGroupId,
    cycle,
    user: currentUser,
    setActiveGroup,
    upsertGroup,
  } = useActiveGroup();

  const [viewTab, setViewTab] = React.useState<GroupViewTab>("active");
  const [spotlightTab, setSpotlightTab] =
    React.useState<SpotlightTab>("members");
  const [inspectedArchivedId, setInspectedArchivedId] = React.useState<
    string | null
  >(null);

  const [groupModalState, setGroupModalState] = React.useState<{
    open: boolean;
    mode: "create" | "edit";
    group: SplitGroupViewModel | null;
  }>({ open: false, mode: "create", group: null });

  const [editRatiosModalOpen, setEditRatiosModalOpen] = React.useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = React.useState(false);
  const [settlementModalDebtKey, setSettlementModalDebtKey] = React.useState<
    string | null
  >(null);
  const [leaveTargetGroup, setLeaveTargetGroup] =
    React.useState<SplitGroupViewModel | null>(null);
  const [closeCycleTargetGroup, setCloseCycleTargetGroup] =
    React.useState<SplitGroupViewModel | null>(null);
  const [archiveTargetGroup, setArchiveTargetGroup] =
    React.useState<SplitGroupViewModel | null>(null);
  const [deleteTargetGroup, setDeleteTargetGroup] =
    React.useState<SplitGroupViewModel | null>(null);
  const [removeTarget, setRemoveTarget] = React.useState<{
    group: SplitGroupViewModel;
    member: SplitGroupMemberView;
  } | null>(null);

  const state = useGroupsState({
    initialData,
    cycle,
    activeGroupId,
    currentUserId: currentUser?.id,
    inspectedArchivedId,
  });

  const actions = useSplitGroupActions({
    allGroups: state.allGroups,
    activeGroups: state.activeGroups,
    currentUserId: currentUser?.id,
    initialReminderCooldowns: state.effectiveCooldownsSource,
    cycle,
    inspectedArchivedId,
    setInspectedArchivedId,
    setViewTab,
    setCreatedGroups: state.setCreatedGroups,
    setDepartedGroupIds: state.setDepartedGroupIds,
    setGroupOverrides: state.setGroupOverrides,
    archiveTargetGroup,
    setArchiveTargetGroup,
    deleteTargetGroup,
    setDeleteTargetGroup,
    leaveTargetGroup,
    setLeaveTargetGroup,
    removeTarget,
    setRemoveTarget,
    closeCycleTargetGroup,
    setCloseCycleTargetGroup,
    upsertGroup,
  });

  const handleSelectGroup = React.useCallback(
    (groupId: string) => {
      setInspectedArchivedId(null);
      setActiveGroup(groupId);
    },
    [setActiveGroup],
  );

  const openCreateModal = React.useCallback(() => {
    setGroupModalState({ open: true, mode: "create", group: null });
  }, []);

  const openEditModal = React.useCallback(
    (group: SplitGroupViewModel) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setGroupModalState({ open: true, mode: "edit", group });
    },
    [setActiveGroup],
  );

  const handleOpenSplitRules = React.useCallback(
    (group: SplitGroupViewModel) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setSpotlightTab("rules");
    },
    [setActiveGroup],
  );

  const handleOpenAuditLog = React.useCallback(
    (group: SplitGroupViewModel) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setAuditDrawerOpen(true);
    },
    [setActiveGroup],
  );

  const viewOptions = React.useMemo<Array<SegmentedOption<GroupViewTab>>>(
    () => [
      { value: "active", label: `Active (${state.activeGroups.length})` },
      { value: "archived", label: `Archived (${state.archivedGroups.length})` },
    ],
    [state.activeGroups.length, state.archivedGroups.length],
  );

  const spotlightTabOptions = React.useMemo<
    Array<SegmentedOption<SpotlightTab>>
  >(
    () => [
      { value: "members", label: "Members & Balances" },
      { value: "rules", label: "Split Rules & Invite" },
    ],
    [],
  );

  const handleViewTabChange = (next: GroupViewTab) => {
    setViewTab(next);
    if (next === "active") setInspectedArchivedId(null);
  };

  const handleRetry = () => {
    state.reload();
    router.refresh();
  };

  const sharedViewProps = {
    viewTab,
    viewOptions,
    onViewTabChange: handleViewTabChange,
    activeGroups: state.activeGroups,
    archivedGroups: state.archivedGroups,
    selectedGroup: state.selectedGroup,
    spotlightTab,
    onSpotlightTabChange: setSpotlightTab,
    currentUserId: currentUser?.id,
    loadError: state.effectiveLoadError,
    onRetry: handleRetry,
    onCreateGroup: openCreateModal,
    onSelectGroup: handleSelectGroup,
    onEditGroup: openEditModal,
    onOpenSplitRules: handleOpenSplitRules,
    onOpenAuditLog: handleOpenAuditLog,
    onArchiveGroup: setArchiveTargetGroup,
    onOpenEditRatios: () => setEditRatiosModalOpen(true),
    inspectedArchivedId,
    onViewFinalLedger: (g: SplitGroupViewModel) => setInspectedArchivedId(g.id),
    restoringGroupId: actions.restoringGroupId,
    onRestoreGroup: (g: SplitGroupViewModel) =>
      void actions.handleRestoreGroup(g),
    onDeleteGroup: setDeleteTargetGroup,
    simplifiedTransfers: state.simplifiedTransfers,
    sendingReminderKeys: actions.sendingReminderKeys,
    getActiveCooldown: actions.getActiveCooldown,
    onSendReminder: (g: SplitGroupViewModel, m: SplitGroupMemberView) =>
      void actions.handleSendMemberReminder(g, m),
    onRemoveMember: (g: SplitGroupViewModel, m: SplitGroupMemberView) =>
      setRemoveTarget({ group: g, member: m }),
    onOpenSettlementModal: setSettlementModalDebtKey,
    copiedGroupId: actions.copiedGroupId,
    copyStatusText: actions.copyStatusText,
    onCopyInviteLink: (g: SplitGroupViewModel) =>
      void actions.handleCopyInviteLink(g),
    onLeaveGroup: setLeaveTargetGroup,
    onRulesSaved: actions.handleRulesSaved,
    onNotify: actions.pushToast,
  };

  return (
    <div className="flex flex-col gap-6 pb-12">
      {!isDesktop ? (
        <MobileSplitGroupsView
          {...sharedViewProps}
          onClearInspectedArchived={() => setInspectedArchivedId(null)}
        />
      ) : (
        <DesktopSplitGroupsView
          {...sharedViewProps}
          spotlightTabOptions={spotlightTabOptions}
          perMemberCents={state.perMemberCents}
          onOpenArchivedAuditLog={(g) => {
            setInspectedArchivedId(g.id);
            setAuditDrawerOpen(true);
          }}
        />
      )}

      <SplitGroupsModals
        defaultCurrency={defaultCurrency}
        cycleLabel={formatCycleLabel(cycle)}
        currentUserId={currentUser?.id ?? ""}
        currentUserName={currentUser?.fullName ?? "You"}
        currentUserEmail={currentUser?.email ?? ""}
        selectedGroup={state.selectedGroup}
        settlementDebts={state.settlementDebts}
        groupModalState={groupModalState}
        onCloseGroupModal={() =>
          setGroupModalState((prev) => ({ ...prev, open: false }))
        }
        onGroupCreated={actions.handleGroupCreated}
        onGroupUpdated={actions.handleGroupUpdated}
        editRatiosModalOpen={editRatiosModalOpen}
        onCloseEditRatios={() => setEditRatiosModalOpen(false)}
        onRatiosSaved={actions.handleRatiosSaved}
        auditDrawerOpen={auditDrawerOpen}
        onCloseAuditDrawer={() => setAuditDrawerOpen(false)}
        settlementModalDebtKey={settlementModalDebtKey}
        onCloseSettlementModal={() => setSettlementModalDebtKey(null)}
        onSettlementRecorded={actions.handleSettlementRecorded}
        actionLoading={actions.actionLoading}
        archiveTargetGroup={archiveTargetGroup}
        onCloseArchive={() => {
          if (!actions.actionLoading) setArchiveTargetGroup(null);
        }}
        onConfirmArchive={actions.handleArchiveGroupConfirm}
        deleteTargetGroup={deleteTargetGroup}
        onCloseDelete={() => {
          if (!actions.actionLoading) setDeleteTargetGroup(null);
        }}
        onConfirmDelete={actions.handleDeleteGroupConfirm}
        leaveTargetGroup={leaveTargetGroup}
        onCloseLeave={() => {
          if (!actions.actionLoading) setLeaveTargetGroup(null);
        }}
        onConfirmLeave={actions.handleLeaveGroupConfirm}
        removeTarget={removeTarget}
        onCloseRemove={() => {
          if (!actions.actionLoading) setRemoveTarget(null);
        }}
        onConfirmRemove={actions.handleRemoveMemberConfirm}
        closeCycleTargetGroup={closeCycleTargetGroup}
        onCloseCloseCycle={() => {
          if (!actions.actionLoading) setCloseCycleTargetGroup(null);
        }}
        onConfirmCloseCycle={actions.handleCloseCycleConfirm}
        toasts={actions.toasts}
        onDismissToast={actions.dismissToast}
      />
    </div>
  );
}
