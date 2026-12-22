"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, useRetainedModalValue } from "@/components/ui/dialog";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { usePublishPageSnapshot } from "@/components/shell/page-snapshot-context";
import { useIsDesktop } from "@/components/shell/hooks/use-is-desktop";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import { useGroupsState } from "@/app/(app)/split-groups/hooks/use-groups-state";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/utils/url-state";
import { DesktopSplitGroupsView } from "@/app/(app)/split-groups/components/desktop-split-groups-view";
import { MobileSplitGroupsView } from "@/app/(app)/split-groups/components/mobile-split-groups-view";
import { SplitGroupsModals } from "@/app/(app)/split-groups/components/split-groups-modals";
import { useSplitGroupActions } from "../hooks/use-split-group-actions";

const MAX_SNAPSHOT_ENTITIES = 50;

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
  const [spotlightTab, setSpotlightTab] = React.useState<"members" | "rules">(
    "members",
  );
  const [inspectedArchivedId, setInspectedArchivedId] = React.useState<
    string | null
  >(null);
  const [localSelectedGroupId, setLocalSelectedGroupId] = React.useState<
    string | null
  >(null);

  const [createModalOpen, setCreateModalOpen] = React.useState(false);

  const [editRatiosModalOpen, setEditRatiosModalOpen] = React.useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = React.useState(false);
  const [settlementModalDebtKey, setSettlementModalDebtKey] = React.useState<
    string | null
  >(null);
  const [leaveTargetGroup, setLeaveTargetGroup] = React.useState<
    SplitGroupsClientProps["initialData"]["activeGroups"][number] | null
  >(null);
  const [closeCycleTargetGroup, setCloseCycleTargetGroup] = React.useState<
    SplitGroupsClientProps["initialData"]["activeGroups"][number] | null
  >(null);
  const [archiveTargetGroup, setArchiveTargetGroup] = React.useState<
    SplitGroupsClientProps["initialData"]["activeGroups"][number] | null
  >(null);
  const [deleteTargetGroup, setDeleteTargetGroup] = React.useState<
    SplitGroupsClientProps["initialData"]["activeGroups"][number] | null
  >(null);
  const [removeTarget, setRemoveTarget] = React.useState<{
    group: SplitGroupsClientProps["initialData"]["activeGroups"][number];
    member: SplitGroupsClientProps["initialData"]["activeGroups"][number]["members"][number];
  } | null>(null);

  const rulesGuardRef = React.useRef<{
    hasPending: boolean;
    canFlush: boolean;
    flush: () => Promise<boolean>;
    discard: () => void;
  } | null>(null);
  const [pendingNavAction, setPendingNavAction] = React.useState<{
    canFlush: boolean;
    run: () => void;
  } | null>(null);
  const retainedPendingNavAction = useRetainedModalValue(pendingNavAction);
  const activePendingNavAction = pendingNavAction ?? retainedPendingNavAction;
  const [flushingBeforeNav, setFlushingBeforeNav] = React.useState(false);

  const handleRegisterRulesGuard = React.useCallback(
    (
      guard: {
        hasPending: boolean;
        canFlush: boolean;
        flush: () => Promise<boolean>;
        discard: () => void;
      } | null,
    ) => {
      rulesGuardRef.current = guard;
    },
    [],
  );

  const guardNavigation = React.useCallback((run: () => void) => {
    const guard = rulesGuardRef.current;
    if (guard?.hasPending) {
      setPendingNavAction({ canFlush: guard.canFlush, run });
      return;
    }
    run();
  }, []);

  const navInterceptRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const handleDocumentClick = (event: MouseEvent) => {
        if (
          !rulesGuardRef.current?.hasPending ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        const target = event.target;
        if (!(target instanceof Element)) return;
        const anchor = target.closest("a[href]");
        if (!(anchor instanceof HTMLAnchorElement)) return;
        if (anchor.target && anchor.target !== "_self") return;
        const href = anchor.getAttribute("href");
        if (
          !href ||
          href.startsWith("#") ||
          href.startsWith("mailto:") ||
          href.startsWith("tel:")
        ) {
          return;
        }
        if (
          typeof URL.canParse === "function" &&
          !URL.canParse(anchor.href, window.location.href)
        ) {
          return;
        }
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;
        if (
          nextUrl.pathname === window.location.pathname &&
          nextUrl.search === window.location.search
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const dest = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
        setPendingNavAction({
          canFlush: rulesGuardRef.current.canFlush,
          run: () => router.push(dest),
        });
      };
      document.addEventListener("click", handleDocumentClick, true);
      return () => {
        document.removeEventListener("click", handleDocumentClick, true);
      };
    },
    [router],
  );

  const effectiveActiveGroupId =
    activeGroupId && activeGroupId !== ALL_GROUPS_VALUE
      ? activeGroupId
      : localSelectedGroupId;

  const state = useGroupsState({
    initialData,
    cycle,
    activeGroupId: effectiveActiveGroupId,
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
      const execute = () => {
        setInspectedArchivedId(null);
        setLocalSelectedGroupId(groupId);
        if (groupId !== activeGroupId) {
          setActiveGroup(groupId);
        }
      };
      if (groupId === state.selectedGroup?.id) {
        execute();
        return;
      }
      guardNavigation(execute);
    },
    [activeGroupId, guardNavigation, setActiveGroup, state.selectedGroup?.id],
  );

  const openCreateModal = React.useCallback(() => {
    setCreateModalOpen(true);
  }, []);

  const handleOpenSplitRules = React.useCallback(
    (group: SplitGroupsClientProps["initialData"]["activeGroups"][number]) => {
      setInspectedArchivedId(null);
      setLocalSelectedGroupId(group.id);
      if (group.id !== activeGroupId) {
        setActiveGroup(group.id);
      }
      setSpotlightTab("rules");
    },
    [activeGroupId, setActiveGroup],
  );

  const handleOpenAuditLog = React.useCallback(
    (group: SplitGroupsClientProps["initialData"]["activeGroups"][number]) => {
      setInspectedArchivedId(null);
      setLocalSelectedGroupId(group.id);
      if (group.id !== activeGroupId) {
        setActiveGroup(group.id);
      }
      setAuditDrawerOpen(true);
    },
    [activeGroupId, setActiveGroup],
  );

  const viewOptions = React.useMemo<
    Array<SegmentedOptionProps<"active" | "archived">>
  >(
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
      isCycleLocked: Boolean(
        state.selectedGroup &&
        "isCurrentCycleClosed" in state.selectedGroup &&
        state.selectedGroup.isCurrentCycleClosed,
      ),
      visibleKpis,
      activeFilterSummary: `View: ${viewTab === "archived" ? "Archived" : "Active"} · Tab: ${spotlightTab === "rules" ? "Split Rules & Invite" : "Members & Balances"}`,
      groups: state.allGroups
        .filter((group) => group.name.trim().length > 0)
        .slice(0, MAX_SNAPSHOT_ENTITIES)
        .map((group) => ({
          id: group.id,
          name: group.name.trim(),
          status: group.status,
        })),
    };
  }, [
    cycle,
    normalizedActiveGroupId,
    snapshotCurrency,
    spotlightTab,
    state.activeGroups.length,
    state.allGroups,
    state.archivedGroups.length,
    state.selectedGroup,
    state.simplifiedTransfers.length,
    viewTab,
  ]);
  usePublishPageSnapshot(splitGroupsSnapshot);

  const handleViewTabChange = (next: "active" | "archived") => {
    if (next === viewTab) return;
    guardNavigation(() => {
      setViewTab(next);
      if (next === "active") setInspectedArchivedId(null);
    });
  };

  const handleSpotlightTabChange = React.useCallback(
    (next: "members" | "rules") => {
      if (next === spotlightTab) return;
      guardNavigation(() => {
        setSpotlightTab(next);
      });
    },
    [guardNavigation, spotlightTab],
  );

  const handleRetry = () => {
    state.reload();
  };

  const sharedViewProps = {
    viewTab,
    viewOptions,
    onViewTabChange: handleViewTabChange,
    activeGroups: state.activeGroups,
    archivedGroups: state.archivedGroups,
    selectedGroup: state.selectedGroup,
    spotlightTab,
    onSpotlightTabChange: handleSpotlightTabChange,
    currentUserId: currentUser?.id,
    isLoading: state.isLoading,
    loadError: state.effectiveLoadError,
    onRetry: handleRetry,
    onCreateGroup: openCreateModal,
    onSelectGroup: handleSelectGroup,
    onEditGroup: handleOpenSplitRules,
    onOpenSplitRules: handleOpenSplitRules,
    onOpenAuditLog: handleOpenAuditLog,
    onArchiveGroup: setArchiveTargetGroup,
    onOpenEditRatios: () => setEditRatiosModalOpen(true),
    inspectedArchivedId,
    onViewFinalLedger: (
      g: SplitGroupsClientProps["initialData"]["activeGroups"][number],
    ) => setInspectedArchivedId(g.id),
    restoringGroupId: actions.restoringGroupId,
    onRestoreGroup: (
      g: SplitGroupsClientProps["initialData"]["activeGroups"][number],
    ) => void actions.handleRestoreGroup(g),
    onDeleteGroup: setDeleteTargetGroup,
    simplifiedTransfers: state.simplifiedTransfers,
    sendingReminderKeys: actions.sendingReminderKeys,
    getActiveCooldown: actions.getActiveCooldown,
    onSendReminder: (
      g: SplitGroupsClientProps["initialData"]["activeGroups"][number],
      m: SplitGroupsClientProps["initialData"]["activeGroups"][number]["members"][number],
    ) => void actions.handleSendMemberReminder(g, m),
    onRemoveMember: (
      g: SplitGroupsClientProps["initialData"]["activeGroups"][number],
      m: SplitGroupsClientProps["initialData"]["activeGroups"][number]["members"][number],
    ) => setRemoveTarget({ group: g, member: m }),
    onOpenSettlementModal: setSettlementModalDebtKey,
    copiedGroupId: actions.copiedGroupId,
    copyStatusText: actions.copyStatusText,
    onCopyInviteLink: (
      g: SplitGroupsClientProps["initialData"]["activeGroups"][number],
    ) => void actions.handleCopyInviteLink(g),
    onLeaveGroup: setLeaveTargetGroup,
    onRulesSaved: actions.handleRulesSaved,
    onRegisterRulesGuard: handleRegisterRulesGuard,
    onNotify: actions.pushToast,
  };

  return (
    <div
      ref={navInterceptRef}
      id="split-groups-page"
      data-testid="split-groups-page"
      aria-busy={state.isLoading}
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
        createModalOpen={createModalOpen}
        onCloseCreateModal={() => setCreateModalOpen(false)}
        onGroupCreated={actions.handleGroupCreated}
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

      <Dialog
        id="split-rules-unsaved-dialog"
        open={pendingNavAction !== null}
        onClose={() => {
          if (!flushingBeforeNav) setPendingNavAction(null);
        }}
        title="Unsaved rule changes"
        aria-label={`${"Unsaved rule changes"}`}
        size="sm"
        closeOnBackdropClick={!flushingBeforeNav}
        closeOnEscape={!flushingBeforeNav}
        footer={
          <>
            <Button
              id="split-rules-unsaved-stay"
              type="button"
              variant="secondary"
              disabled={flushingBeforeNav}
              onClick={() => setPendingNavAction(null)}
            >
              Stay
            </Button>
            <Button
              id="split-rules-unsaved-discard"
              type="button"
              variant="danger-soft"
              disabled={flushingBeforeNav}
              onClick={() => {
                if (!pendingNavAction) return;
                const action = pendingNavAction;
                rulesGuardRef.current?.discard();
                setPendingNavAction(null);
                action.run();
              }}
            >
              Discard &amp; Leave
            </Button>
            {activePendingNavAction?.canFlush && (
              <Button
                id="split-rules-unsaved-save"
                type="button"
                variant="primary"
                loading={flushingBeforeNav}
                onClick={async () => {
                  if (!pendingNavAction) return;
                  const action = pendingNavAction;
                  setFlushingBeforeNav(true);
                  const ok = (await rulesGuardRef.current?.flush()) ?? false;
                  setFlushingBeforeNav(false);
                  if (ok) {
                    setPendingNavAction(null);
                    action.run();
                  } else {
                    setPendingNavAction(null);
                  }
                }}
              >
                Save &amp; Leave
              </Button>
            )}
          </>
        }
      >
        <p className="text-body-sm text-on-surface-variant">
          {activePendingNavAction?.canFlush
            ? "Your split rule changes have not finished auto-saving yet. Save them now before leaving, or discard your changes?"
            : "Your split rule changes could not auto-save yet because some fields need attention. Stay to finish editing, or discard your changes?"}
        </p>
      </Dialog>
    </div>
  );
}
