"use client";

import * as React from "react";
import { ToastContainer } from "@/components/ui/Toast";
import { useRetainedModalValue } from "@/components/ui/Dialog";
import type { ToastItem } from "@/components/ui/Toast";
import type { ShellGroupSummary } from "@/components/shell/types";
import { CreateGroupModal } from "@/components/shared/CreateGroupModal";
import { RecordSettlementModal } from "@/components/shared/RecordSettlementModal";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupResource } from "@/dto/groups";
import type { SettlementResource } from "@/dto/settlements";
import { AuditLogDrawer } from "./audit-log-drawer";
import { SplitGroupConfirmModals } from "./split-group-confirm-modals";
import { SplitGroupEditRatiosModal } from "./split-group-edit-ratios-modal";
import type { SplitGroupMemberView, SplitGroupViewModel } from "../utils/types";

export interface SplitGroupsModalsProps {
  defaultCurrency: string;
  cycleLabel: string;
  currentUserId: string;
  currentUserName: string;
  currentUserEmail: string;
  selectedGroup: SplitGroupViewModel | null;
  settlementDebts: Array<GroupDebtResource & { groupName: string }>;
  groupModalState: {
    open: boolean;
    mode: "create" | "edit";
    group: SplitGroupViewModel | null;
  };
  onCloseGroupModal: () => void;
  onGroupCreated: (result: {
    group: GroupResource;
    shellGroup: ShellGroupSummary;
  }) => void;
  onGroupUpdated: (result: {
    group: GroupResource;
    shellGroup: ShellGroupSummary;
    invitedEmails: string[];
    removedMemberIds: string[];
  }) => void;
  editRatiosModalOpen: boolean;
  onCloseEditRatios: () => void;
  onRatiosSaved: (result: {
    groupId: string;
    groupStatus: GroupResource["status"];
    splitMode: GroupResource["splitMode"];
    memberShares: Array<{ userId: string; sharePercentage: number }>;
    auditEntry?: GroupAuditLogResource;
  }) => void;
  auditDrawerOpen: boolean;
  onCloseAuditDrawer: () => void;
  settlementModalDebtKey: string | null;
  onCloseSettlementModal: () => void;
  onSettlementRecorded: (settlement: SettlementResource) => void;
  actionLoading: boolean;
  archiveTargetGroup: SplitGroupViewModel | null;
  onCloseArchive: () => void;
  onConfirmArchive: () => void;
  deleteTargetGroup: SplitGroupViewModel | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  leaveTargetGroup: SplitGroupViewModel | null;
  onCloseLeave: () => void;
  onConfirmLeave: () => void;
  removeTarget: {
    group: SplitGroupViewModel;
    member: SplitGroupMemberView;
  } | null;
  onCloseRemove: () => void;
  onConfirmRemove: () => void;
  closeCycleTargetGroup: SplitGroupViewModel | null;
  onCloseCloseCycle: () => void;
  onConfirmCloseCycle: () => void;
  toasts: ToastItem[];
  onDismissToast: (id: string) => void;
}

export function SplitGroupsModals({
  defaultCurrency,
  cycleLabel,
  currentUserId,
  currentUserName,
  currentUserEmail,
  selectedGroup,
  settlementDebts,
  groupModalState,
  onCloseGroupModal,
  onGroupCreated,
  onGroupUpdated,
  editRatiosModalOpen,
  onCloseEditRatios,
  onRatiosSaved,
  auditDrawerOpen,
  onCloseAuditDrawer,
  settlementModalDebtKey,
  onCloseSettlementModal,
  onSettlementRecorded,
  actionLoading,
  archiveTargetGroup,
  onCloseArchive,
  onConfirmArchive,
  deleteTargetGroup,
  onCloseDelete,
  onConfirmDelete,
  leaveTargetGroup,
  onCloseLeave,
  onConfirmLeave,
  removeTarget,
  onCloseRemove,
  onConfirmRemove,
  closeCycleTargetGroup,
  onCloseCloseCycle,
  onConfirmCloseCycle,
  toasts,
  onDismissToast,
}: SplitGroupsModalsProps) {
  const retainedArchiveGroup = useRetainedModalValue(archiveTargetGroup);
  const retainedDeleteGroup = useRetainedModalValue(deleteTargetGroup);
  const retainedLeaveGroup = useRetainedModalValue(leaveTargetGroup);
  const retainedRemoveTarget = useRetainedModalValue(removeTarget);
  const retainedCloseCycleGroup = useRetainedModalValue(closeCycleTargetGroup);

  return (
    <>
      <CreateGroupModal
        open={groupModalState.open}
        mode={groupModalState.mode}
        group={groupModalState.group}
        members={groupModalState.group?.members}
        currentUserName={currentUserName}
        currentUserEmail={currentUserEmail}
        onClose={onCloseGroupModal}
        defaultCurrency={defaultCurrency}
        onCreated={onGroupCreated}
        onUpdated={onGroupUpdated}
      />

      {selectedGroup && (
        <SplitGroupEditRatiosModal
          key={`${selectedGroup.id}-${selectedGroup.members.filter((m) => m.status === "ACTIVE").length}-${selectedGroup.splitMode}-${selectedGroup.currentUserRole ?? "none"}`}
          open={editRatiosModalOpen}
          onClose={onCloseEditRatios}
          group={selectedGroup}
          onSaved={onRatiosSaved}
        />
      )}

      {selectedGroup && (
        <AuditLogDrawer
          key={selectedGroup.id}
          open={auditDrawerOpen}
          onClose={onCloseAuditDrawer}
          group={selectedGroup}
        />
      )}

      {selectedGroup && (
        <RecordSettlementModal
          open={Boolean(settlementModalDebtKey)}
          onClose={onCloseSettlementModal}
          debts={settlementDebts}
          currentUserId={currentUserId}
          isGroupAdmin={
            selectedGroup.currentUserRole === "ADMIN" &&
            (selectedGroup.members.find(
              (m) => m.isCurrentUser || m.userId === currentUserId,
            )?.status ?? "ACTIVE") === "ACTIVE"
          }
          initialDebtKey={settlementModalDebtKey}
          onSettled={onSettlementRecorded}
        />
      )}

      <SplitGroupConfirmModals
        actionLoading={actionLoading}
        cycleLabel={cycleLabel}
        archiveTargetGroup={archiveTargetGroup}
        retainedArchiveGroup={retainedArchiveGroup}
        onCloseArchive={onCloseArchive}
        onConfirmArchive={onConfirmArchive}
        deleteTargetGroup={deleteTargetGroup}
        retainedDeleteGroup={retainedDeleteGroup}
        onCloseDelete={onCloseDelete}
        onConfirmDelete={onConfirmDelete}
        leaveTargetGroup={leaveTargetGroup}
        retainedLeaveGroup={retainedLeaveGroup}
        onCloseLeave={onCloseLeave}
        onConfirmLeave={onConfirmLeave}
        removeTarget={removeTarget}
        retainedRemoveTarget={retainedRemoveTarget}
        onCloseRemove={onCloseRemove}
        onConfirmRemove={onConfirmRemove}
        closeCycleTargetGroup={closeCycleTargetGroup}
        retainedCloseCycleGroup={retainedCloseCycleGroup}
        onCloseCloseCycle={onCloseCloseCycle}
        onConfirmCloseCycle={onConfirmCloseCycle}
      />

      <ToastContainer toasts={toasts} onDismiss={onDismissToast} />
    </>
  );
}
