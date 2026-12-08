"use client";

import * as React from "react";
import { ArrowRight, UserMinus } from "lucide-react";
import { Avatar, Badge, Button, Card } from "@/components/ui";
import { cn } from "@/utils/cn";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { getSettlementDebtKey } from "@/components/shared";
import { formatMinorUnits } from "@/utils/money";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
} from "./group-ui-helpers";

type SplitGroupDetail = GroupResource;
type SplitGroupMemberDetail = GroupMemberResource;

export interface SimplifiedTransfer {
  payer: SplitGroupMemberDetail;
  recipient: SplitGroupMemberDetail;
  amountCents: number;
}

export interface SplitGroupMembersTabProps {
  group: SplitGroupDetail;
  currentUserId?: string;
  simplifiedTransfers: SimplifiedTransfer[];
  sendingReminderKeys: Record<string, boolean>;
  getActiveCooldown: (
    groupId: string,
    debtorId: string,
  ) => ReminderCooldownResource | null;
  onSendReminder: (
    group: SplitGroupDetail,
    member: SplitGroupMemberDetail,
  ) => void;
  onRemoveMember: (
    group: SplitGroupDetail,
    member: SplitGroupMemberDetail,
  ) => void;
  onOpenSettlementModal: (debtKey: string) => void;
}

export function SplitGroupMembersTab({
  group,
  currentUserId,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  onSendReminder,
  onRemoveMember,
  onOpenSettlementModal,
}: SplitGroupMembersTabProps) {
  const currentMember = group.members.find((m) => m.isCurrentUser);

  return (
    <>
      <div>
        <div className="mb-3 text-label-sm font-semibold uppercase tracking-wider text-outline tabular-nums">
          GROUP MEMBERS ({group.members.length})
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 tabular-nums">
          {group.members.map((member) => {
            const memberShareCents =
              member.shareThisPeriodCents ??
              Math.round(
                (group.cycleTurnoverCents * member.sharePercentage) / 100,
              );
            const roleSubtitle =
              member.status === "FORMER_MEMBER"
                ? "Former Member"
                : member.role === "ADMIN"
                  ? "Owner"
                  : "Member";

            const canRemindMember =
              group.status !== "ARCHIVED" &&
              currentMember?.status === "ACTIVE" &&
              currentMember.netBalanceCents > 0 &&
              !member.isCurrentUser &&
              member.netBalanceCents < 0;
            const reminderKey = getReminderCooldownKey(
              group.id,
              member.userId,
            );
            const cooldown = getActiveCooldown(group.id, member.userId);
            const isSending = Boolean(sendingReminderKeys[reminderKey]);

            return (
              <Card
                key={member.userId}
                variant="sub-card"
                padding="sm"
                className="flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={member.name} size="md" />
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-on-surface">
                          {member.name}
                          {member.isCurrentUser ? " (You)" : ""}
                        </h3>
                        <p className="truncate text-xs text-outline">
                          {roleSubtitle}
                        </p>
                      </div>
                    </div>
                    {member.status === "FORMER_MEMBER" ? (
                      <Badge tone="warning" size="sm">
                        Former
                      </Badge>
                    ) : member.netBalanceCents > 0 ? (
                      <Badge tone="success" size="sm">
                        {member.userId === currentUserId || member.isCurrentUser
                          ? "Owed to you"
                          : "Owed by group"}
                      </Badge>
                    ) : member.netBalanceCents < 0 ? (
                      <Badge tone="danger" size="sm">
                        Owes group
                      </Badge>
                    ) : (
                      <Badge tone="neutral" size="sm">
                        Settled
                      </Badge>
                    )}
                  </div>

                  <div className="mt-3 space-y-1 border-t border-outline-variant/50 pt-3 text-body-sm">
                    <div className="flex justify-between gap-2">
                      <span className="text-outline">Paid:</span>
                      <span className="font-medium text-on-surface">
                        {formatMinorUnits(
                          member.paidThisPeriodCents,
                          group.baseCurrency,
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-outline">Share:</span>
                      <span className="font-medium text-on-surface">
                        {formatMinorUnits(
                          memberShareCents,
                          group.baseCurrency,
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-end justify-between gap-2 border-t border-outline-variant/50 pt-3">
                  <div>
                    <span className="block text-label-sm text-outline">
                      Net Position
                    </span>
                    <span
                      className={cn(
                        "text-headline-sm font-semibold tabular-nums",
                        member.netBalanceCents > 0
                          ? "text-emerald-700"
                          : member.netBalanceCents < 0
                            ? "text-danger"
                            : "text-outline",
                      )}
                    >
                      {formatMinorUnits(
                        member.netBalanceCents,
                        group.baseCurrency,
                        { showPlus: true },
                      )}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {canRemindMember && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        data-testid={`split-group-remind-${member.userId}`}
                        loading={isSending}
                        disabled={Boolean(cooldown) || isSending}
                        aria-label={
                          cooldown
                            ? `${formatCooldownLabel(cooldown.remainingHours)} for ${member.name}`
                            : `Remind ${member.name}`
                        }
                        onClick={() => onSendReminder(group, member)}
                        className="h-7 px-3 text-label-sm"
                      >
                        {cooldown
                          ? formatCooldownLabel(cooldown.remainingHours)
                          : "Remind"}
                      </Button>
                    )}
                    {group.currentUserRole === "ADMIN" &&
                      group.status !== "ARCHIVED" &&
                      !member.isCurrentUser &&
                      member.status === "ACTIVE" && (
                        <Button
                          id={`spotlight-remove-member-${member.userId}`}
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove ${member.name}`}
                          leftIcon={
                            <UserMinus
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => onRemoveMember(group, member)}
                          className="h-7 px-2 text-label-sm text-danger hover:bg-red-50"
                        >
                          Remove
                        </Button>
                      )}
                  </div>
                </div>

                {member.status === "FORMER_MEMBER" && (
                  <span className="text-label-sm text-outline">
                    Excluded from new splits
                  </span>
                )}
              </Card>
            );
          })}
        </div>
      </div>

      {/* WHO OWES WHOM */}
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            WHO OWES WHOM
          </span>
          <span className="text-xs text-outline tabular-nums">
            {simplifiedTransfers.length === 0
              ? "All balances settled"
              : `${simplifiedTransfers.length} ${simplifiedTransfers.length === 1 ? "transfer" : "transfers"} to zero balances`}
          </span>
        </div>

        {simplifiedTransfers.length === 0 ? (
          <Card
            variant="sub-card"
            padding="sm"
            className="text-center text-body-sm text-outline"
          >
            Everyone in {group.name} is currently settled up.
          </Card>
        ) : (
          <div className="flex flex-col gap-2.5">
            {simplifiedTransfers.map((transfer) => {
              const reminderKey = getReminderCooldownKey(
                group.id,
                transfer.payer.userId,
              );
              const cooldown = getActiveCooldown(
                group.id,
                transfer.payer.userId,
              );
              const isSending = Boolean(sendingReminderKeys[reminderKey]);
              return (
                <div
                  key={`${transfer.payer.userId}-${transfer.recipient.userId}`}
                  className="flex flex-col justify-between gap-3 rounded-panel border border-outline-variant/60 bg-surface-container-lowest px-4 py-3 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={transfer.payer.name} size="sm" />
                    <span className="truncate text-body-sm font-medium text-on-surface">
                      {transfer.payer.isCurrentUser
                        ? "You"
                        : transfer.payer.name}
                    </span>
                    <ArrowRight
                      className="h-3.5 w-3.5 shrink-0 text-outline"
                      aria-hidden="true"
                    />
                    <span className="truncate text-body-sm font-medium text-on-surface">
                      {transfer.recipient.isCurrentUser
                        ? "You"
                        : transfer.recipient.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
                    <span className="text-sm font-semibold text-on-surface tabular-nums">
                      {formatMinorUnits(
                        transfer.amountCents,
                        group.baseCurrency,
                      )}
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
                          type="button"
                          variant="primary"
                          size="sm"
                          data-testid={`who-owes-settle-${transfer.payer.userId}-${transfer.recipient.userId}`}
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
                          {transfer.recipient.isCurrentUser ||
                          transfer.recipient.userId === currentUserId ||
                          (group.currentUserRole === "ADMIN" &&
                            currentMember?.status === "ACTIVE")
                            ? "Mark Settled"
                            : "Pay"}
                        </Button>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
