"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { SegmentedOptionProps } from "@/components/ui/SegmentedControl";
import { useActiveGroup } from "@/components/shell/ActiveGroupContext";
import { usePublishPageSnapshot } from "@/components/shell/PageSnapshotContext";
import { useIsDesktop } from "@/components/shell/hooks/useIsDesktop";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { composeSplitGroupViewModel } from "../utils/types";
import { useGroupsState } from "@/app/(app)/split-groups/hooks/use-groups-state";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/utils/url-state";
import { DesktopSplitGroupsView } from "./desktop-split-groups-view";
import { MobileSplitGroupsView } from "./mobile-split-groups-view";
import { SplitGroupsModals } from "./split-groups-modals";
import { useSplitGroupActions } from "../hooks/use-split-group-actions";

export interface SplitGroupsClientProps {
  initialData: {
    activeGroups: Array<
      ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      }
    >;
    archivedGroups: Array<
      ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      }
    >;
    cycleSlug: string;
    reminderCooldowns: ReminderCooldownResource[];
    defaultCurrency?: string;
    loadError: string | null;
  };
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

  const [viewTab, setViewTab] = React.useState<"active" | "archived">("active");
  const [spotlightTab, setSpotlightTab] =
    React.useState<"members" | "rules">("members");
  const [inspectedArchivedId, setInspectedArchivedId] = React.useState<
    string | null
  >(null);

  const [groupModalState, setGroupModalState] = React.useState<{
    open: boolean;
    mode: "create" | "edit";
    group: SplitGroupsClientProps["initialData"]["activeGroups"][number] | null;
  }>({ open: false, mode: "create", group: null });

  const [editRatiosModalOpen, setEditRatiosModalOpen] = React.useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = React.useState(false);
  const [settlementModalDebtKey, setSettlementModalDebtKey] = React.useState<
    string | null
  >(null);
  const [confirmTargets, setConfirmTargets] = React.useState<{
    leave: SplitGroupsClientProps["initialData"]["activeGroups"][number] | null;
    closeCycle: SplitGroupsClientProps["initialData"]["activeGroups"][number] | null;
    archive: SplitGroupsClientProps["initialData"]["activeGroups"][number] | null;
    delete: SplitGroupsClientProps["initialData"]["activeGroups"][number] | null;
  }>({ leave: null, closeCycle: null, archive: null, delete: null });

  const setLeaveTargetGroup = React.useCallback<React.Dispatch<React.SetStateAction<SplitGroupsClientProps["initialData"]["activeGroups"][number] | null>>>(
    (next) =>
      setConfirmTargets((prev) => ({
        ...prev,
        leave: typeof next === "function" ? next(prev.leave) : next,
      })),
    [],
  );
  const setCloseCycleTargetGroup = React.useCallback<React.Dispatch<React.SetStateAction<SplitGroupsClientProps["initialData"]["activeGroups"][number] | null>>>(
    (next) =>
      setConfirmTargets((prev) => ({
        ...prev,
        closeCycle: typeof next === "function" ? next(prev.closeCycle) : next,
      })),
    [],
  );
  const setArchiveTargetGroup = React.useCallback<React.Dispatch<React.SetStateAction<SplitGroupsClientProps["initialData"]["activeGroups"][number] | null>>>(
    (next) =>
      setConfirmTargets((prev) => ({
        ...prev,
        archive: typeof next === "function" ? next(prev.archive) : next,
      })),
    [],
  );
  const setDeleteTargetGroup = React.useCallback<React.Dispatch<React.SetStateAction<SplitGroupsClientProps["initialData"]["activeGroups"][number] | null>>>(
    (next) =>
      setConfirmTargets((prev) => ({
        ...prev,
        delete: typeof next === "function" ? next(prev.delete) : next,
      })),
    [],
  );
  const leaveTargetGroup = confirmTargets.leave;
  const closeCycleTargetGroup = confirmTargets.closeCycle;
  const archiveTargetGroup = confirmTargets.archive;
  const deleteTargetGroup = confirmTargets.delete;
  const [removeTarget, setRemoveTarget] = React.useState<{
    group: SplitGroupsClientProps["initialData"]["activeGroups"][number];
    member: SplitGroupsClientProps["initialData"]["activeGroups"][number]["members"][number];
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
    (group: SplitGroupsClientProps["initialData"]["activeGroups"][number]) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setGroupModalState({ open: true, mode: "edit", group });
    },
    [setActiveGroup],
  );

  const handleOpenSplitRules = React.useCallback(
    (group: SplitGroupsClientProps["initialData"]["activeGroups"][number]) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setSpotlightTab("rules");
    },
    [setActiveGroup],
  );

  const handleOpenAuditLog = React.useCallback(
    (group: SplitGroupsClientProps["initialData"]["activeGroups"][number]) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setAuditDrawerOpen(true);
    },
    [setActiveGroup],
  );

  const viewOptions = React.useMemo<Array<SegmentedOptionProps<"active" | "archived">>>(
    () => [
      { value: "active", label: `Active (${state.activeGroups.length})` },
      { value: "archived", label: `Archived (${state.archivedGroups.length})` },
    ],
    [state.activeGroups.length, state.archivedGroups.length],
  );

  const spotlightTabOptions = React.useMemo<
    Array<SegmentedOptionProps<"members" | "rules">>
  >(
    () => [
      { value: "members", label: "Members & Balances" },
      { value: "rules", label: "Split Rules & Invite" },
    ],
    [],
  );

  const normalizedActiveGroupId =
    !activeGroupId || activeGroupId === ALL_GROUPS_VALUE ? null : activeGroupId;
  const snapshotCurrency = state.selectedGroup?.baseCurrency ?? defaultCurrency;
  const splitGroupsSnapshot = React.useMemo<HelperPageSnapshotRequest>(() => {
    const visibleKpis: Array<{ label: string; value: string }> = [
      { label: "Active Groups", value: String(state.activeGroups.length) },
      { label: "Archived Groups", value: String(state.archivedGroups.length) },
    ];
    if (state.selectedGroup) {
      visibleKpis.push(
        {
          label: "Selected Cycle Spend",
          value: formatMinorUnits(
            state.selectedGroup.cycleTurnoverCents,
            snapshotCurrency,
          ),
        },
        {
          label: "Your Net",
          value: formatMinorUnits(
            state.selectedGroup.userNetLedgerCents,
            snapshotCurrency,
            { showPlus: true },
          ),
        },
        {
          label: "Members",
          value: String(state.selectedGroup.members.length),
        },
        {
          label: "Simplified Transfers",
          value: String(state.simplifiedTransfers.length),
        },
      );
    }
    return {
      pageId: "split-groups",
      pathname: "/split-groups",
      activeGroupId: normalizedActiveGroupId,
      activeGroupName: state.selectedGroup?.name ?? null,
      activeGroupStatus: state.selectedGroup?.status ?? null,
      currentUserRole: state.selectedGroup?.currentUserRole ?? null,
      cycleSlug: cycle,
      currency: snapshotCurrency,
      isCycleLocked: Boolean(state.selectedGroup?.isCurrentCycleClosed),
      visibleKpis,
      activeFilterSummary: `View: ${viewTab === "archived" ? "Archived" : "Active"} · Tab: ${spotlightTab === "rules" ? "Split Rules & Invite" : "Members & Balances"}`,
    };
  }, [
    cycle,
    normalizedActiveGroupId,
    snapshotCurrency,
    spotlightTab,
    state.activeGroups.length,
    state.archivedGroups.length,
    state.selectedGroup,
    state.simplifiedTransfers.length,
    viewTab,
  ]);
  usePublishPageSnapshot(splitGroupsSnapshot);

  const handleViewTabChange = (next: "active" | "archived") => {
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
    onViewFinalLedger: (g: SplitGroupsClientProps["initialData"]["activeGroups"][number]) => setInspectedArchivedId(g.id),
    restoringGroupId: actions.restoringGroupId,
    onRestoreGroup: (g: SplitGroupsClientProps["initialData"]["activeGroups"][number]) =>
      void actions.handleRestoreGroup(g),
    onDeleteGroup: setDeleteTargetGroup,
    simplifiedTransfers: state.simplifiedTransfers,
    sendingReminderKeys: actions.sendingReminderKeys,
    getActiveCooldown: actions.getActiveCooldown,
    onSendReminder: (g: SplitGroupsClientProps["initialData"]["activeGroups"][number], m: SplitGroupsClientProps["initialData"]["activeGroups"][number]["members"][number]) =>
      void actions.handleSendMemberReminder(g, m),
    onRemoveMember: (g: SplitGroupsClientProps["initialData"]["activeGroups"][number], m: SplitGroupsClientProps["initialData"]["activeGroups"][number]["members"][number]) =>
      setRemoveTarget({ group: g, member: m }),
    onOpenSettlementModal: setSettlementModalDebtKey,
    copiedGroupId: actions.copiedGroupId,
    copyStatusText: actions.copyStatusText,
    onCopyInviteLink: (g: SplitGroupsClientProps["initialData"]["activeGroups"][number]) =>
      void actions.handleCopyInviteLink(g),
    onLeaveGroup: setLeaveTargetGroup,
    onRulesSaved: actions.handleRulesSaved,
    onNotify: actions.pushToast,
  };

  return (
    <div
      id="split-groups-page"
      data-testid="split-groups-page"
      className="flex flex-col gap-6 pb-12"
    >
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
