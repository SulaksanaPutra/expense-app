"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";

import * as React from "react";
import { ToastContainer } from "@/components/ui/toast";
import { useRetainedModalValue } from "@/components/ui/dialog";
import type { ToastItemProps } from "@/components/ui/toast";
import { CreateGroupModal } from "@/components/shared/create-group-modal";
import { RecordSettlementModal } from "@/components/shared/record-settlement-modal";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupResource } from "@/dto/groups";
import type { SettlementResource } from "@/dto/settlements";
import { AuditLogDrawer } from "@/app/(app)/split-groups/components/audit-log-drawer";
import { SplitGroupConfirmModals } from "@/app/(app)/split-groups/components/split-group-confirm-modals";
import { SplitGroupEditRatiosModal } from "@/app/(app)/split-groups/components/split-group-edit-ratios-modal";

export interface SplitGroupsModalsProps {
  defaultCurrency: string;
  cycleLabel: string;
  currentUserId: string;
  currentUserName: string;
  currentUserEmail: string;
  selectedGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  settlementDebts: Array<GroupDebtResource & { groupName: string }>;
  groupModalState: {
    open: boolean;
    mode: "create" | "edit";
    group:
      | (ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        })
      | null;
  };
  onCloseGroupModal: () => void;
  onGroupCreated: (result: {
    group: GroupResource;
    shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    };
  }) => void;
  onGroupUpdated: (result: {
    group: GroupResource;
    shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    };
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
  archiveTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  onCloseArchive: () => void;
  onConfirmArchive: () => void;
  deleteTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  leaveTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  onCloseLeave: () => void;
  onConfirmLeave: () => void;
  removeTarget: {
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    };
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
  } | null;
  onCloseRemove: () => void;
  onConfirmRemove: () => void;
  closeCycleTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  onCloseCloseCycle: () => void;
  onConfirmCloseCycle: () => void;
  toasts: ToastItemProps[];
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
