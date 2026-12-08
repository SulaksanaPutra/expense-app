"use client";

import * as React from "react";
import { ConfirmDialog } from "@/components/ui";
import type {
  GroupMemberResource,
  GroupResource,
} from "@/dto/groups";
type SplitGroupDetail = GroupResource;
type SplitGroupMemberDetail = GroupMemberResource;
import { formatMinorUnits } from "@/utils/money";

export interface SplitGroupConfirmModalsProps {
  actionLoading: boolean;
  cycleLabel: string;
  archiveTargetGroup: SplitGroupDetail | null;
  retainedArchiveGroup: SplitGroupDetail | null;
  onCloseArchive: () => void;
  onConfirmArchive: () => void;
  deleteTargetGroup: SplitGroupDetail | null;
  retainedDeleteGroup: SplitGroupDetail | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  leaveTargetGroup: SplitGroupDetail | null;
  retainedLeaveGroup: SplitGroupDetail | null;
  onCloseLeave: () => void;
  onConfirmLeave: () => void;
  removeTarget: {
    group: SplitGroupDetail;
    member: SplitGroupMemberDetail;
  } | null;
  retainedRemoveTarget: {
    group: SplitGroupDetail;
    member: SplitGroupMemberDetail;
  } | null;
  onCloseRemove: () => void;
  onConfirmRemove: () => void;
  closeCycleTargetGroup: SplitGroupDetail | null;
  retainedCloseCycleGroup: SplitGroupDetail | null;
  onCloseCloseCycle: () => void;
  onConfirmCloseCycle: () => void;
}

export function SplitGroupConfirmModals({
  actionLoading,
  cycleLabel,
  archiveTargetGroup,
  retainedArchiveGroup,
  onCloseArchive,
  onConfirmArchive,
  deleteTargetGroup,
  retainedDeleteGroup,
  onCloseDelete,
  onConfirmDelete,
  leaveTargetGroup,
  retainedLeaveGroup,
  onCloseLeave,
  onConfirmLeave,
  removeTarget,
  retainedRemoveTarget,
  onCloseRemove,
  onConfirmRemove,
  closeCycleTargetGroup,
  retainedCloseCycleGroup,
  onCloseCloseCycle,
  onConfirmCloseCycle,
}: SplitGroupConfirmModalsProps) {
  return (
    <>
      {retainedArchiveGroup && (
        <ConfirmDialog
          open={Boolean(archiveTargetGroup)}
          onClose={onCloseArchive}
          onConfirm={onConfirmArchive}
          title={`Archive ${retainedArchiveGroup.name}?`}
          variant="danger"
          loading={actionLoading}
          confirmLabel="Archive Group"
          description="This group will move to Archived (read-only) and stop accepting new expenses. Existing transactions and settlement history remain in your ledger."
        >
          {(() => {
            const unsettledCount = retainedArchiveGroup.members.filter(
              (m) => m.netBalanceCents !== 0,
            ).length;
            return (
              <div className="flex items-center justify-between gap-3 rounded-panel border border-hairline bg-surface-container-low p-3.5 text-body-sm tabular-nums">
                <span className="font-medium text-outline">
                  Current Net Ledger
                </span>
                <span className="font-semibold text-on-surface">
                  {formatMinorUnits(
                    retainedArchiveGroup.userNetLedgerCents,
                    retainedArchiveGroup.baseCurrency,
                    { showPlus: true },
                  )}{" "}
                  ({unsettledCount}{" "}
                  {unsettledCount === 1
                    ? "unsettled balance"
                    : "unsettled balances"}
                  )
                </span>
              </div>
            );
          })()}
        </ConfirmDialog>
      )}

      {retainedDeleteGroup && (
        <ConfirmDialog
          open={Boolean(deleteTargetGroup)}
          onClose={onCloseDelete}
          onConfirm={onConfirmDelete}
          title={`Delete ${retainedDeleteGroup.name}?`}
          variant="danger"
          loading={actionLoading}
          confirmLabel="Delete Group"
          blockedReason={(() => {
            const unsettledCount = retainedDeleteGroup.members.filter(
              (m) => m.netBalanceCents !== 0,
            ).length;
            if (unsettledCount === 0 && retainedDeleteGroup.isFullySettled) {
              return undefined;
            }
            return `Cannot permanently delete ${retainedDeleteGroup.name} while ${
              unsettledCount > 0 ? unsettledCount : "some"
            } ${
              unsettledCount === 1 ? "member has" : "members have"
            } an unsettled balance. Restore the group and settle all balances to ${formatMinorUnits(0, retainedDeleteGroup.baseCurrency)} first.`;
          })()}
          description={(() => {
            const unsettledCount = retainedDeleteGroup.members.filter(
              (m) => m.netBalanceCents !== 0,
            ).length;
            if (unsettledCount > 0 || !retainedDeleteGroup.isFullySettled) {
              return `All member balances must equal ${formatMinorUnits(0, retainedDeleteGroup.baseCurrency)} before ${retainedDeleteGroup.name} can be permanently deleted.`;
            }
            return `All member balances are ${formatMinorUnits(0, retainedDeleteGroup.baseCurrency)}. Permanently deleting ${retainedDeleteGroup.name} removes the group, its expenses, settlements, and audit history. This action cannot be undone.`;
          })()}
        />
      )}

      {retainedLeaveGroup && (
        <ConfirmDialog
          open={Boolean(leaveTargetGroup)}
          onClose={onCloseLeave}
          onConfirm={onConfirmLeave}
          title={`Leave ${retainedLeaveGroup.name}`}
          variant="danger"
          loading={actionLoading}
          confirmLabel="Leave Group"
          blockedReason={(() => {
            const selfMember = retainedLeaveGroup.members.find(
              (m) => m.isCurrentUser,
            );
            const balance =
              selfMember?.netBalanceCents ??
              retainedLeaveGroup.userNetLedgerCents;
            if (balance === 0) return undefined;
            const formattedAbs = formatMinorUnits(
              Math.abs(balance),
              retainedLeaveGroup.baseCurrency,
            );
            return `Unpaid balance of ${formattedAbs} (${balance > 0 ? "owed to you" : "you owe"}) prevents leaving ${retainedLeaveGroup.name}. Settle to ${formatMinorUnits(0, retainedLeaveGroup.baseCurrency)} first.`;
          })()}
          description={(() => {
            const selfMember = retainedLeaveGroup.members.find(
              (m) => m.isCurrentUser,
            );
            const balance =
              selfMember?.netBalanceCents ??
              retainedLeaveGroup.userNetLedgerCents;
            if (balance !== 0) {
              return `Your current net balance in ${retainedLeaveGroup.name} is ${formatMinorUnits(balance, retainedLeaveGroup.baseCurrency, { showPlus: true })}.`;
            }
            return `Your net balance in ${retainedLeaveGroup.name} is ${formatMinorUnits(0, retainedLeaveGroup.baseCurrency)}. Confirming will remove you from this group and update active split shares.`;
          })()}
        />
      )}

      {retainedRemoveTarget && (
        <ConfirmDialog
          open={Boolean(removeTarget)}
          onClose={onCloseRemove}
          onConfirm={onConfirmRemove}
          title={`Remove ${retainedRemoveTarget.member.name}?`}
          variant="danger"
          loading={actionLoading}
          confirmLabel={
            retainedRemoveTarget.member.netBalanceCents !== 0
              ? "Mark as Former Member"
              : "Remove Member"
          }
          description={
            retainedRemoveTarget.member.netBalanceCents !== 0
              ? `${retainedRemoveTarget.member.name} has an unsettled balance of ${formatMinorUnits(retainedRemoveTarget.member.netBalanceCents, retainedRemoveTarget.group.baseCurrency, { showPlus: true })}. Removing them transitions their membership to FORMER_MEMBER: they are excluded from all future default splits while retaining settlement access until cleared.`
              : `${retainedRemoveTarget.member.name} has a ${formatMinorUnits(0, retainedRemoveTarget.group.baseCurrency)} balance and will be removed from ${retainedRemoveTarget.group.name}.`
          }
        />
      )}

      {retainedCloseCycleGroup && (
        <ConfirmDialog
          open={Boolean(closeCycleTargetGroup)}
          onClose={onCloseCloseCycle}
          onConfirm={onConfirmCloseCycle}
          title={`Close & Lock ${cycleLabel}?`}
          variant="danger"
          loading={actionLoading}
          confirmLabel="Close & Lock Cycle"
          description={`Closing ${cycleLabel} for ${retainedCloseCycleGroup.name} permanently locks all expenses in this billing period. Future corrections will require logging an Offsetting Adjustment.`}
        />
      )}
    </>
  );
}
