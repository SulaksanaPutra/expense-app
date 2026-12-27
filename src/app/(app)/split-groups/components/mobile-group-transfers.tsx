"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { ArrowRight } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getSettlementDebtKey } from "@/components/shared/record-settlement-modal";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { formatMinorUnits } from "@/utils/money";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";

export interface MobileGroupTransfersProps {
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  currentMember:
    | ReturnType<typeof composeSplitGroupViewModel>["members"][number]
    | undefined;
  currentUserId?: string;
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
  onOpenSettlementModal: (debtKey: string) => void;
}

export function MobileGroupTransfers({
  group,
  currentMember,
  currentUserId,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  onSendReminder,
  onOpenSettlementModal,
}: MobileGroupTransfersProps) {
  return (
    <section
      aria-label="Who owes whom"
      className="space-y-3 rounded-panel border border-hairline bg-surface-container-lowest p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
          WHO OWES WHOM
        </span>
        <span className="text-label-sm font-medium text-on-surface-variant tabular-nums">
          {simplifiedTransfers.length === 0
            ? "All settled"
            : `${simplifiedTransfers.length} ${simplifiedTransfers.length === 1 ? "transfer" : "transfers"}`}
        </span>
      </div>

      {simplifiedTransfers.length === 0 ? (
        <EmptyState
          title="All settled"
          description={`Everyone in ${group.name} is currently settled up.`}
          className="max-w-none rounded-card border border-divider-soft bg-surface-pearl px-3 py-4"
        />
      ) : (
        <div className="space-y-2.5">
          {simplifiedTransfers.map((transfer) => {
            const reminderKey = getReminderCooldownKey(
              group.id,
              transfer.payer.userId,
            );
            const cooldown = getActiveCooldown(group.id, transfer.payer.userId);
            const isSending = Boolean(sendingReminderKeys[reminderKey]);
            const isRecipient =
              transfer.recipient.isCurrentUser ||
              transfer.recipient.userId === currentUserId;
            const canSettle =
              group.status !== "ARCHIVED" &&
              (isRecipient ||
                transfer.payer.isCurrentUser ||
                transfer.payer.userId === currentUserId ||
                (group.currentUserRole === "ADMIN" &&
                  currentMember?.status === "ACTIVE"));
            const canRemind =
              group.status !== "ARCHIVED" &&
              currentMember?.status === "ACTIVE" &&
              isRecipient;
            const settleLabel =
              isRecipient ||
              (group.currentUserRole === "ADMIN" &&
                currentMember?.status === "ACTIVE")
                ? "Mark Settled"
                : "Pay";
            const formattedTransferAmount = formatMinorUnits(
              transfer.amountCents,
              group.baseCurrency,
            );

            return (
              <div
                key={`${transfer.payer.userId}-${transfer.recipient.userId}`}
                className="space-y-2.5 rounded-card border border-divider-soft bg-surface-pearl p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-xs">
                    <Avatar
                      name={transfer.payer.user.fullName}
                      src={transfer.payer.user.avatarUrl}
                      size="sm"
                    />
                    <span className="truncate font-semibold text-ink">
                      {transfer.payer.isCurrentUser
                        ? "You"
                        : transfer.payer.user.fullName}
                    </span>
                    <ArrowRight
                      className="h-3.5 w-3.5 shrink-0 text-outline"
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold text-ink">
                      {transfer.recipient.isCurrentUser
                        ? "You"
                        : transfer.recipient.user.fullName}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-ink tabular-nums">
                    {formattedTransferAmount}
                  </span>
                </div>

                {canRemind || canSettle ? (
                  <div className="grid grid-cols-2 gap-2">
                    {canRemind && (
                      <Button
                        id={`mobile-transfer-remind-btn-${transfer.payer.userId}`}
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={isSending}
                        disabled={Boolean(cooldown) || isSending}
                        aria-label={
                          cooldown
                            ? `${formatCooldownLabel(cooldown.remainingHours)} for ${transfer.payer.user.fullName}`
                            : `Remind ${transfer.payer.user.fullName}`
                        }
                        onClick={() => onSendReminder(group, transfer.payer)}
                        className="h-10 w-full text-xs"
                      >
                        {cooldown
                          ? formatCooldownLabel(cooldown.remainingHours)
                          : "Remind"}
                      </Button>
                    )}
                    {canSettle && (
                      <Button
                        id={`mobile-transfer-settle-btn-${transfer.payer.userId}-${transfer.recipient.userId}`}
                        type="button"
                        variant="primary"
                        size="sm"
                        aria-label={`${settleLabel} ${formattedTransferAmount} from ${transfer.payer.user.fullName} to ${transfer.recipient.user.fullName}`}
                        onClick={() =>
                          onOpenSettlementModal(
                            getSettlementDebtKey({
                              groupId: group.id,
                              payerId: transfer.payer.userId,
                              recipientId: transfer.recipient.userId,
                            }),
                          )
                        }
                        className={
                          canRemind ? "h-10 w-full text-xs" : "col-span-2 h-10 w-full text-xs"
                        }
                      >
                        {settleLabel}
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
