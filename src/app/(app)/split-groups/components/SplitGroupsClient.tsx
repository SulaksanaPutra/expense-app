"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, RefreshCw, Users } from "lucide-react";
import {
  AlertBanner,
  Button,
  Card,
  SegmentedControl,
  ToastContainer,
  useRetainedModalValue,
} from "@/components/ui";
import type { SegmentedOption } from "@/components/ui";
import { useActiveGroup } from "@/components/shell/ActiveGroupContext";
import { useIsDesktop } from "@/components/shell/useIsDesktop";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell/notifications";
import type { RealtimeLedgerChangeDetail } from "@/components/shell/types";
import { formatCycleLabel } from "@/utils/url-state";
import type {
  GroupMemberResource,
  GroupResource,
  ListGroupsOutput,
  ReminderCooldownResource,
} from "@/dto/groups";
import type { SimplifiedDebtEdge } from "@/utils/expense-ledger";
import { CreateGroupModal, RecordSettlementModal } from "@/components/shared";
import { AuditLogDrawer } from "./AuditLogDrawer";
import { MobileSplitGroupsView } from "./MobileSplitGroupsView";
import { SplitGroupCard } from "./SplitGroupCard";
import { SplitGroupArchivedView } from "./SplitGroupArchivedView";
import { SplitGroupConfirmModals } from "./SplitGroupConfirmModals";
import { SplitGroupEditRatiosModal } from "./SplitGroupEditRatiosModal";
import {
  SplitGroupMembersTab,
  type SimplifiedTransfer,
} from "./SplitGroupMembersTab";
import {
  SplitGroupSpotlightHeader,
  type SpotlightTab,
} from "./SplitGroupSpotlightHeader";
import { SplitRulesInviteTab } from "./SplitRulesInviteTab";
import {
  buildInvitePath,
  useSplitGroupActions,
} from "./useSplitGroupActions";

type SplitGroupDetail = GroupResource;
type SplitGroupMemberDetail = GroupMemberResource;

export interface SplitGroupsPageData extends ListGroupsOutput {
  defaultCurrency?: string;
  loadError: string | null;
}

export interface SplitGroupsClientProps {
  initialData: SplitGroupsPageData;
  defaultCurrency?: string;
}

type GroupViewTab = "active" | "archived";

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

  const [serverGroupsData, setServerGroupsData] = React.useState<{
    cycleSlug: string;
    activeGroups: GroupResource[];
    archivedGroups: GroupResource[];
    reminderCooldowns: ReminderCooldownResource[];
  } | null>(null);
  const [createdGroups, setCreatedGroups] = React.useState<SplitGroupDetail[]>(
    [],
  );
  const [departedGroupIds, setDepartedGroupIds] = React.useState<string[]>([]);
  const [groupOverrides, setGroupOverrides] = React.useState<
    Record<string, Partial<SplitGroupDetail>>
  >({});

  React.useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({
      cycleSlug: cycle,
      includeArchived: "true",
    });
    void (async () => {
      try {
        const res = await fetch(`/api/groups?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = (await res.json().catch(() => null)) as {
          data?: GroupResource[];
          meta?: {
            archivedGroups?: GroupResource[];
            cycleSlug?: string;
            reminderCooldowns?: ReminderCooldownResource[];
          };
        } | null;
        if (controller.signal.aborted || !Array.isArray(payload?.data)) return;
        setServerGroupsData({
          cycleSlug: payload.meta?.cycleSlug ?? cycle,
          activeGroups: payload.data,
          archivedGroups: payload.meta?.archivedGroups ?? [],
          reminderCooldowns: payload.meta?.reminderCooldowns ?? [],
        });
      } catch {
        // Keep SSR fallback when offline or in unit tests without fetch mock
      }
    })();
    return () => {
      controller.abort();
    };
  }, [cycle]);

  const [groupModalState, setGroupModalState] = React.useState<{
    open: boolean;
    mode: "create" | "edit";
    group: SplitGroupDetail | null;
  }>({ open: false, mode: "create", group: null });

  const [editRatiosModalOpen, setEditRatiosModalOpen] = React.useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = React.useState(false);
  const [settlementModalDebtKey, setSettlementModalDebtKey] = React.useState<
    string | null
  >(null);
  const [inspectedArchivedId, setInspectedArchivedId] = React.useState<
    string | null
  >(null);
  const [leaveTargetGroup, setLeaveTargetGroup] =
    React.useState<SplitGroupDetail | null>(null);
  const [closeCycleTargetGroup, setCloseCycleTargetGroup] =
    React.useState<SplitGroupDetail | null>(null);
  const [archiveTargetGroup, setArchiveTargetGroup] =
    React.useState<SplitGroupDetail | null>(null);
  const [deleteTargetGroup, setDeleteTargetGroup] =
    React.useState<SplitGroupDetail | null>(null);
  const [removeTarget, setRemoveTarget] = React.useState<{
    group: SplitGroupDetail;
    member: SplitGroupMemberDetail;
  } | null>(null);

  const retainedArchiveGroup = useRetainedModalValue(archiveTargetGroup);
  const retainedDeleteGroup = useRetainedModalValue(deleteTargetGroup);
  const retainedLeaveGroup = useRetainedModalValue(leaveTargetGroup);
  const retainedRemoveTarget = useRetainedModalValue(removeTarget);
  const retainedCloseCycleGroup = useRetainedModalValue(closeCycleTargetGroup);

  React.useEffect(() => {
    const handleRealtimeChange = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeLedgerChangeDetail>).detail;
      if (!detail) return;
      if (detail.table === "groups" || detail.table === "group_members") {
        const groupId =
          (typeof detail.newRow?.group_id === "string" &&
            detail.newRow.group_id) ||
          (typeof detail.newRow?.id === "string" && detail.newRow.id) ||
          (typeof detail.oldRow?.group_id === "string" &&
            detail.oldRow.group_id) ||
          (typeof detail.oldRow?.id === "string" && detail.oldRow.id) ||
          null;
        if (groupId) {
          setGroupOverrides((prev) => {
            if (!(groupId in prev)) return prev;
            const next = { ...prev };
            delete next[groupId];
            return next;
          });
        }
      }
    };

    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, handleRealtimeChange);
    return () =>
      window.removeEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
  }, []);

  const effectiveActiveSource =
    serverGroupsData && serverGroupsData.cycleSlug === cycle
      ? serverGroupsData.activeGroups
      : initialData.activeGroups;
  const effectiveArchivedSource =
    serverGroupsData && serverGroupsData.cycleSlug === cycle
      ? serverGroupsData.archivedGroups
      : initialData.archivedGroups;
  const effectiveCooldownsSource =
    serverGroupsData && serverGroupsData.cycleSlug === cycle
      ? serverGroupsData.reminderCooldowns
      : initialData.reminderCooldowns;

  const allGroups = React.useMemo(() => {
    const departedSet = new Set(departedGroupIds);
    const baseCombined = [
      ...effectiveActiveSource,
      ...effectiveArchivedSource,
    ];
    const incomingIds = new Set(baseCombined.map((g) => g.id));
    const pendingLocal = createdGroups.filter((g) => !incomingIds.has(g.id));
    return [...baseCombined, ...pendingLocal]
      .filter((g) => !departedSet.has(g.id))
      .map((group) => {
        const override = groupOverrides[group.id];
        return override ? { ...group, ...override } : group;
      });
  }, [
    createdGroups,
    departedGroupIds,
    effectiveActiveSource,
    effectiveArchivedSource,
    groupOverrides,
  ]);

  const activeGroups = React.useMemo(
    () => allGroups.filter((g) => g.status !== "ARCHIVED"),
    [allGroups],
  );

  const archivedGroups = React.useMemo(
    () => allGroups.filter((g) => g.status === "ARCHIVED"),
    [allGroups],
  );

  const selectedGroup = React.useMemo(() => {
    if (inspectedArchivedId) {
      const archivedMatch = archivedGroups.find(
        (g) => g.id === inspectedArchivedId,
      );
      if (archivedMatch) return archivedMatch;
    }
    if (activeGroups.length === 0) {
      return archivedGroups[0] ?? null;
    }
    if (activeGroupId && activeGroupId !== "all") {
      const matched = activeGroups.find((g) => g.id === activeGroupId);
      if (matched) return matched;
    }
    return activeGroups[0];
  }, [activeGroupId, activeGroups, archivedGroups, inspectedArchivedId]);

  const {
    actionLoading,
    copiedGroupId,
    copyStatusText,
    regeneratingGroupId,
    restoringGroupId,
    sendingReminderKeys,
    toasts,
    pushToast,
    dismissToast,
    getActiveCooldown,
    handleCopyInviteLink,
    handleRegenerateInviteLink,
    handleRatiosSaved,
    handleRulesSaved,
    handleGroupCreated,
    handleGroupUpdated,
    handleArchiveGroupConfirm,
    handleRestoreGroup,
    handleDeleteGroupConfirm,
    handleLeaveGroupConfirm,
    handleRemoveMemberConfirm,
    handleCloseCycleConfirm,
    handleSendMemberReminder,
    handleSettlementRecorded,
  } = useSplitGroupActions({
    allGroups,
    activeGroups,
    initialReminderCooldowns: effectiveCooldownsSource,
    cycle,
    inspectedArchivedId,
    setInspectedArchivedId,
    setViewTab,
    setCreatedGroups,
    setDepartedGroupIds,
    setGroupOverrides,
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
    (group: SplitGroupDetail) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setGroupModalState({ open: true, mode: "edit", group });
    },
    [setActiveGroup],
  );

  const handleOpenSplitRules = React.useCallback(
    (group: SplitGroupDetail) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setSpotlightTab("rules");
    },
    [setActiveGroup],
  );

  const handleOpenAuditLog = React.useCallback(
    (group: SplitGroupDetail) => {
      setInspectedArchivedId(null);
      setActiveGroup(group.id);
      setAuditDrawerOpen(true);
    },
    [setActiveGroup],
  );

  const viewOptions = React.useMemo<Array<SegmentedOption<GroupViewTab>>>(
    () => [
      { value: "active", label: `Active (${activeGroups.length})` },
      { value: "archived", label: `Archived (${archivedGroups.length})` },
    ],
    [activeGroups.length, archivedGroups.length],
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

  const simplifiedTransfers = React.useMemo<SimplifiedTransfer[]>(() => {
    if (!selectedGroup) return [];
    const memberById = new Map(
      selectedGroup.members.map((m) => [m.userId, m]),
    );
    const transfers: SimplifiedTransfer[] = [];
    for (const debt of selectedGroup.simplifiedDebts ?? []) {
      const payer = memberById.get(debt.payerId);
      const recipient = memberById.get(debt.recipientId);
      if (payer && recipient) {
        transfers.push({ payer, recipient, amountCents: debt.amountCents });
      }
    }
    return transfers;
  }, [selectedGroup]);

  const settlementDebts = React.useMemo<SimplifiedDebtEdge[]>(() => {
    if (!selectedGroup) return [];
    return (selectedGroup.simplifiedDebts ?? []).map((debt) => ({
      groupId: selectedGroup.id,
      groupName: selectedGroup.name,
      currency: debt.currency || selectedGroup.baseCurrency,
      payerId: debt.payerId,
      payerName: debt.payerName,
      recipientId: debt.recipientId,
      recipientName: debt.recipientName,
      recipientInstantTag: debt.recipientInstantTag,
      amountCents: debt.amountCents,
    }));
  }, [selectedGroup]);

  const cycleLabel = formatCycleLabel(cycle);
  const activeMemberCount = selectedGroup
    ? selectedGroup.members.filter((m) => m.status === "ACTIVE").length
    : 0;
  const perMemberCents =
    selectedGroup && activeMemberCount > 0
      ? Math.round(selectedGroup.cycleTurnoverCents / activeMemberCount)
      : 0;

  return (
    <div className="flex flex-col gap-6 pb-12">
      {/* Dedicated Mobile Split Groups Layout */}
      {!isDesktop ? (
      <MobileSplitGroupsView
        viewTab={viewTab}
        viewOptions={viewOptions}
        onViewTabChange={(next) => {
          setViewTab(next);
          if (next === "active") {
            setInspectedArchivedId(null);
          }
        }}
        activeGroups={activeGroups}
        archivedGroups={archivedGroups}
        selectedGroup={selectedGroup}
        spotlightTab={spotlightTab}
        onSpotlightTabChange={setSpotlightTab}
        currentUserId={currentUser?.id}
        loadError={initialData.loadError}
        onRetry={() => router.refresh()}
        onCreateGroup={openCreateModal}
        onSelectGroup={handleSelectGroup}
        onEditGroup={openEditModal}
        onOpenSplitRules={handleOpenSplitRules}
        onOpenAuditLog={handleOpenAuditLog}
        onArchiveGroup={(g) => setArchiveTargetGroup(g)}
        onOpenEditRatios={() => setEditRatiosModalOpen(true)}
        inspectedArchivedId={inspectedArchivedId}
        onViewFinalLedger={(g) => setInspectedArchivedId(g.id)}
        onClearInspectedArchived={() => setInspectedArchivedId(null)}
        restoringGroupId={restoringGroupId}
        onRestoreGroup={(g) => void handleRestoreGroup(g)}
        onDeleteGroup={(g) => setDeleteTargetGroup(g)}
        simplifiedTransfers={simplifiedTransfers}
        sendingReminderKeys={sendingReminderKeys}
        getActiveCooldown={getActiveCooldown}
        onSendReminder={(g, m) => void handleSendMemberReminder(g, m)}
        onRemoveMember={(g, m) => setRemoveTarget({ group: g, member: m })}
        onOpenSettlementModal={setSettlementModalDebtKey}
        copiedGroupId={copiedGroupId}
        copyStatusText={copyStatusText}
        regeneratingGroupId={regeneratingGroupId}
        onCopyInviteLink={(g) => void handleCopyInviteLink(g)}
        onRegenerateInviteLink={(g) => void handleRegenerateInviteLink(g)}
        onLeaveGroup={(g) => setLeaveTargetGroup(g)}
        onRulesSaved={handleRulesSaved}
        onNotify={pushToast}
      />

      ) : (
      /* Desktop Split Groups Layout */
      <div className="flex flex-col gap-6">
        {/* Page Header */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-0.5">
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-on-surface sm:text-3xl">
              Split Groups
            </h1>
            <p className="text-sm text-outline">
              Shared groups, member splits, and group balances.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              id="split-groups-view-tabs"
              variant="pill-tabs"
              ariaLabel="Group status view"
              options={viewOptions}
              value={viewTab}
              onChange={(next) => {
                setViewTab(next);
                if (next === "active") {
                  setInspectedArchivedId(null);
                }
              }}
            />
            <Button
              id="split-groups-create-btn"
              type="button"
              variant="primary"
              size="md"
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={openCreateModal}
            >
              Create Group
            </Button>
          </div>
        </section>

        {/* Error State */}
        {initialData.loadError && (
          <AlertBanner
            tone="error"
            title="Could not load split groups"
            description={initialData.loadError}
            action={
              <Button
                id="split-groups-retry-btn"
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => router.refresh()}
              >
                Retry
              </Button>
            }
          />
        )}

        {/* Active View */}
        {viewTab === "active" && (
          <>
            {!initialData.loadError && activeGroups.length === 0 && (
              <Card
                variant="section"
                padding="lg"
                className="flex flex-col items-center justify-center gap-4 py-14 text-center"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-outline-variant/60 bg-surface-container-low text-primary">
                  <Users className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="max-w-md space-y-1">
                  <h2 className="font-display text-lg font-semibold text-on-surface">
                    No active split groups yet
                  </h2>
                  <p className="text-sm leading-relaxed text-outline">
                    Create your first group to track shared expenses, assign split
                    ratios, and keep balances isolated per household or trip.
                  </p>
                </div>
                <Button
                  id="split-groups-empty-create-btn"
                  type="button"
                  variant="primary"
                  size="md"
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={openCreateModal}
                >
                  Create Group
                </Button>
              </Card>
            )}

            {/* 4-Column Active Group Cards Grid */}
            {activeGroups.length > 0 && (
              <section
                aria-label="Active split groups"
                data-tour="split-groups-grid"
                className="motion-page-reveal grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-4"
              >
                {activeGroups.map((group) => (
                  <SplitGroupCard
                    key={group.id}
                    group={group}
                    isSelected={selectedGroup?.id === group.id}
                    onSelectGroup={handleSelectGroup}
                    onEditGroup={openEditModal}
                    onOpenSplitRules={handleOpenSplitRules}
                    onOpenAuditLog={handleOpenAuditLog}
                    onArchiveGroup={(g) => setArchiveTargetGroup(g)}
                  />
                ))}
              </section>
            )}
          </>
        )}

        {/* Archived View */}
        {viewTab === "archived" && (
          <SplitGroupArchivedView
            archivedGroups={archivedGroups}
            restoringGroupId={restoringGroupId}
            onViewFinalLedger={(g) => setInspectedArchivedId(g.id)}
            onOpenAuditLog={(g) => {
              setInspectedArchivedId(g.id);
              setAuditDrawerOpen(true);
            }}
            onRestoreGroup={(g) => void handleRestoreGroup(g)}
            onDeleteGroup={(g) => setDeleteTargetGroup(g)}
          />
        )}

        {/* Selected Group Spotlight Panel */}
        {((viewTab === "active" && activeGroups.length > 0) ||
          inspectedArchivedId !== null) &&
          selectedGroup && (
          <Card
            variant="spotlight"
            padding="lg"
            data-testid="spotlight-partition"
            data-tour="split-groups-spotlight"
            className="motion-page-reveal motion-stagger-1 flex flex-col gap-6"
          >
            {selectedGroup.status === "ARCHIVED" && (
              <AlertBanner
                tone="info"
                title="Archived Group — Read-Only"
                description="This ledger is archived. New expenses, settlements, split ratio changes, and member departures are disabled."
              />
            )}

            {selectedGroup.status === "NEEDS_RATIO_UPDATE" && (
              <AlertBanner
                tone="warning"
                title="Custom split ratios need review"
                description="A new member joined in custom ratio mode with a 0% default share. Review member allocations so active percentages sum to 100%."
                action={
                  selectedGroup.currentUserRole === "ADMIN" ? (
                    <Button
                      id="spotlight-edit-ratios-btn"
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setEditRatiosModalOpen(true)}
                    >
                      Edit Ratios
                    </Button>
                  ) : undefined
                }
              />
            )}

            <SplitGroupSpotlightHeader
              group={selectedGroup}
              perMemberCents={perMemberCents}
              spotlightTab={spotlightTab}
              spotlightTabOptions={spotlightTabOptions}
              onSpotlightTabChange={setSpotlightTab}
              onOpenAuditLog={() => setAuditDrawerOpen(true)}
              onEditGroup={openEditModal}
            />

            <div
              key={`${selectedGroup.id}-${spotlightTab}`}
              className="motion-panel-swap flex flex-col gap-6"
            >
              {spotlightTab === "members" && (
                <SplitGroupMembersTab
                  group={selectedGroup}
                  currentUserId={currentUser?.id}
                  simplifiedTransfers={simplifiedTransfers}
                  sendingReminderKeys={sendingReminderKeys}
                  getActiveCooldown={getActiveCooldown}
                  onSendReminder={(g, m) => void handleSendMemberReminder(g, m)}
                  onRemoveMember={(g, m) => setRemoveTarget({ group: g, member: m })}
                  onOpenSettlementModal={setSettlementModalDebtKey}
                />
              )}

              {spotlightTab === "rules" && (
                <SplitRulesInviteTab
                  key={`${selectedGroup.id}-${selectedGroup.defaultSplitMode}-${selectedGroup.baseCurrency}-${selectedGroup.cycleResetDay ?? selectedGroup.billingCycleAnchorDay}-${selectedGroup.autoSettleOnReset ?? true}-${selectedGroup.allowAnyMemberAddExpense ?? true}-${selectedGroup.requireReceiptOver100 ?? false}-${selectedGroup.sendCycleCloseReminders ?? true}-${selectedGroup.members.map((m) => `${m.userId}:${m.status}:${m.sharePercentage}:${m.shareUnits ?? 1}`).join(",")}`}
                  group={selectedGroup}
                  inviteLinkUrl={buildInvitePath(selectedGroup)}
                  copiedGroupId={copiedGroupId}
                  copyStatusText={copyStatusText}
                  regeneratingGroupId={regeneratingGroupId}
                  onCopyInviteLink={(g) => void handleCopyInviteLink(g)}
                  onRegenerateInviteLink={(g) => void handleRegenerateInviteLink(g)}
                  onArchiveGroup={(g) => setArchiveTargetGroup(g)}
                  onLeaveGroup={(g) => setLeaveTargetGroup(g)}
                  onRemoveMember={(g, member) => setRemoveTarget({ group: g, member })}
                  onRulesSaved={handleRulesSaved}
                  onNotify={pushToast}
                />
              )}
            </div>
          </Card>
        )}
      </div>
      )}

      {/* Create / Edit Group Modal */}
      <CreateGroupModal
        open={groupModalState.open}
        mode={groupModalState.mode}
        group={groupModalState.group}
        currentUserName={currentUser?.fullName ?? "You"}
        currentUserEmail={currentUser?.email ?? ""}
        onClose={() =>
          setGroupModalState((prev) => ({ ...prev, open: false }))
        }
        defaultCurrency={defaultCurrency}
        onCreated={handleGroupCreated}
        onUpdated={handleGroupUpdated}
      />

      {selectedGroup && (
        <SplitGroupEditRatiosModal
          key={`${selectedGroup.id}-${selectedGroup.members.filter((m) => m.status === "ACTIVE").length}-${selectedGroup.defaultSplitMode}-${selectedGroup.currentUserRole ?? "none"}`}
          open={editRatiosModalOpen}
          onClose={() => setEditRatiosModalOpen(false)}
          group={selectedGroup}
          onSaved={handleRatiosSaved}
        />
      )}

      {selectedGroup && (
        <AuditLogDrawer
          key={selectedGroup.id}
          open={auditDrawerOpen}
          onClose={() => setAuditDrawerOpen(false)}
          group={selectedGroup}
        />
      )}

      {selectedGroup && (
        <RecordSettlementModal
          open={Boolean(settlementModalDebtKey)}
          onClose={() => setSettlementModalDebtKey(null)}
          debts={settlementDebts}
          currentUserId={currentUser?.id ?? ""}
          isGroupAdmin={
            selectedGroup.currentUserRole === "ADMIN" &&
            (selectedGroup.members.find(
              (m) => m.isCurrentUser || m.userId === currentUser?.id,
            )?.status ?? "ACTIVE") === "ACTIVE"
          }
          initialDebtKey={settlementModalDebtKey}
          onSettled={handleSettlementRecorded}
        />
      )}

      <SplitGroupConfirmModals
        actionLoading={actionLoading}
        cycleLabel={cycleLabel}
        archiveTargetGroup={archiveTargetGroup}
        retainedArchiveGroup={retainedArchiveGroup}
        onCloseArchive={() => {
          if (!actionLoading) setArchiveTargetGroup(null);
        }}
        onConfirmArchive={handleArchiveGroupConfirm}
        deleteTargetGroup={deleteTargetGroup}
        retainedDeleteGroup={retainedDeleteGroup}
        onCloseDelete={() => {
          if (!actionLoading) setDeleteTargetGroup(null);
        }}
        onConfirmDelete={handleDeleteGroupConfirm}
        leaveTargetGroup={leaveTargetGroup}
        retainedLeaveGroup={retainedLeaveGroup}
        onCloseLeave={() => {
          if (!actionLoading) setLeaveTargetGroup(null);
        }}
        onConfirmLeave={handleLeaveGroupConfirm}
        removeTarget={removeTarget}
        retainedRemoveTarget={retainedRemoveTarget}
        onCloseRemove={() => {
          if (!actionLoading) setRemoveTarget(null);
        }}
        onConfirmRemove={handleRemoveMemberConfirm}
        closeCycleTargetGroup={closeCycleTargetGroup}
        retainedCloseCycleGroup={retainedCloseCycleGroup}
        onCloseCloseCycle={() => {
          if (!actionLoading) setCloseCycleTargetGroup(null);
        }}
        onConfirmCloseCycle={handleCloseCycleConfirm}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
