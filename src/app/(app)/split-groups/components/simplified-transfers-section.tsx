"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { ArrowRight } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { getSettlementDebtKey } from "@/components/shared/record-settlement-modal";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { formatMinorUnits } from "@/utils/money";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";

export interface SimplifiedTransfersSectionProps {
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

export function SimplifiedTransfersSection({
  group,
  currentMember,
  currentUserId,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  onSendReminder,
  onOpenSettlementModal,
}: SimplifiedTransfersSectionProps) {
  return (
    <Card variant="section" padding="md" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
            Who Owes Whom
          </h3>
          <p className="mt-0.5 truncate text-xs text-outline">
            Simplified transfers needed to settle current balances.
          </p>
        </div>
        <span className="shrink-0 text-xs text-outline tabular-nums">
          {simplifiedTransfers.length === 0
            ? "All balances settled"
            : `${simplifiedTransfers.length} ${simplifiedTransfers.length === 1 ? "transfer" : "transfers"} to zero balances`}
        </span>
      </div>

      {simplifiedTransfers.length === 0 ? (
        <EmptyState
          title="All balances settled"
          description={`Everyone in ${group.name} is currently settled up.`}
          className="py-4"
        />
      ) : (
        <div className="divide-y divide-divider-soft">
          {simplifiedTransfers.map((transfer) => {
            const reminderKey = getReminderCooldownKey(
              group.id,
              transfer.payer.userId,
            );
            const cooldown = getActiveCooldown(group.id, transfer.payer.userId);
            const isSending = Boolean(sendingReminderKeys[reminderKey]);
            const canMarkSettled =
              transfer.recipient.isCurrentUser ||
              transfer.recipient.userId === currentUserId ||
              (group.currentUserRole === "ADMIN" &&
                currentMember?.status === "ACTIVE");
            const formattedTransferAmount = formatMinorUnits(
              transfer.amountCents,
              group.baseCurrency,
            );
            return (
              <div
                key={`${transfer.payer.userId}-${transfer.recipient.userId}`}
                data-helper-inspect="settlement-transfer-row"
                className="flex flex-col justify-between gap-3 py-3 first:pt-1 last:pb-0 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar
                    name={transfer.payer.user.fullName}
                    src={transfer.payer.user.avatarUrl}
                    size="sm"
                  />
                  <span className="truncate text-body-sm font-medium text-on-surface">
                    {transfer.payer.isCurrentUser
                      ? "You"
                      : transfer.payer.user.fullName}
                  </span>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-outline"
                    aria-hidden="true"
                  />
                  <span className="truncate text-body-sm font-medium text-on-surface">
                    {transfer.recipient.isCurrentUser
                      ? "You"
                      : transfer.recipient.user.fullName}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
                  <span className="text-sm font-semibold text-on-surface tabular-nums">
                    {formattedTransferAmount}
                  </span>
                  {group.status !== "ARCHIVED" &&
                    currentMember?.status === "ACTIVE" &&
                    transfer.recipient.isCurrentUser &&
                    !transfer.payer.isCurrentUser && (
                      <Button
                        id={`spotlight-remind-transfer-${transfer.payer.userId}-${transfer.recipient.userId}`}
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
                        className="h-8 px-3 text-xs"
                      >
                        {cooldown
                          ? formatCooldownLabel(cooldown.remainingHours)
                          : "Remind"}
                      </Button>
                    )}
                  {group.status !== "ARCHIVED" &&
                    (transfer.recipient.isCurrentUser ||
                      transfer.recipient.userId === currentUserId ||
                      transfer.payer.isCurrentUser ||
                      transfer.payer.userId === currentUserId ||
                      (group.currentUserRole === "ADMIN" &&
                        currentMember?.status === "ACTIVE")) && (
                      <Button
                        id={`spotlight-settle-transfer-${transfer.payer.userId}-${transfer.recipient.userId}`}
                        type="button"
                        variant="primary"
                        size="sm"
                        data-testid={`who-owes-settle-${transfer.payer.userId}-${transfer.recipient.userId}`}
                        aria-label={
                          canMarkSettled
                            ? `Mark Settled ${formattedTransferAmount} from ${transfer.payer.user.fullName} to ${transfer.recipient.user.fullName}`
                            : `Pay ${formattedTransferAmount} to ${transfer.recipient.user.fullName}`
                        }
                        onClick={() =>
                          onOpenSettlementModal(
                            getSettlementDebtKey({
                              groupId: group.id,
                              payerId: transfer.payer.userId,
                              recipientId: transfer.recipient.userId,
                            }),
                          )
                        }
                        className="h-8 px-3.5 text-xs"
                      >
                        {canMarkSettled ? "Mark Settled" : "Pay"}
                      </Button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
