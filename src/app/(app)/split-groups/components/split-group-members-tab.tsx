"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { UserMinus } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/utils/cn";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { formatMinorUnits } from "@/utils/money";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";
import { SimplifiedTransfersSection } from "@/app/(app)/split-groups/components/simplified-transfers-section";

export interface SplitGroupMembersTabProps {
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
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
  onRemoveMember: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number],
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
    <div className="flex flex-col gap-6">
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
              currentMember.balanceCents > 0 &&
              !member.isCurrentUser &&
              member.balanceCents < 0;
            const reminderKey = getReminderCooldownKey(group.id, member.userId);
            const cooldown = getActiveCooldown(group.id, member.userId);
            const isSending = Boolean(sendingReminderKeys[reminderKey]);

            return (
              <Card
                key={member.userId}
                variant="section"
                padding="md"
                className="flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar
                        name={member.user.fullName}
                        src={member.user.avatarUrl}
                        size="md"
                      />
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-on-surface">
                          {member.user.fullName}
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
                    ) : member.balanceCents > 0 ? (
                      <Badge tone="success" size="sm">
                        {member.userId === currentUserId || member.isCurrentUser
                          ? "Owed to you"
                          : "Owed by group"}
                      </Badge>
                    ) : member.balanceCents < 0 ? (
                      <Badge tone="danger" size="sm">
                        Owes group
                      </Badge>
                    ) : (
                      <Badge tone="neutral" size="sm">
                        Settled
                      </Badge>
                    )}
                  </div>

                  <div className="mt-3 space-y-1 border-t border-divider-soft pt-3 text-body-sm">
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
                        {formatMinorUnits(memberShareCents, group.baseCurrency)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-end justify-between gap-2 border-t border-divider-soft pt-3">
                  <div>
                    <span className="block text-label-sm text-outline">
                      Net Position
                    </span>
                    <span
                      className={cn(
                        "text-headline-sm font-semibold tabular-nums",
                        member.balanceCents > 0
                          ? "text-emerald-700"
                          : member.balanceCents < 0
                            ? "text-danger"
                            : "text-outline",
                      )}
                    >
                      {formatMinorUnits(
                        member.balanceCents,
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
                            ? `${formatCooldownLabel(cooldown.remainingHours)} for ${member.user.fullName}`
                            : `Remind ${member.user.fullName}`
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
                          variant="danger-ghost"
                          size="sm"
                          aria-label={`Remove ${member.user.fullName}`}
                          leftIcon={
                            <UserMinus
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => onRemoveMember(group, member)}
                          className="h-7 px-2 text-label-sm"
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

      <SimplifiedTransfersSection
        group={group}
        currentMember={currentMember}
        currentUserId={currentUserId}
        simplifiedTransfers={simplifiedTransfers}
        sendingReminderKeys={sendingReminderKeys}
        getActiveCooldown={getActiveCooldown}
        onSendReminder={onSendReminder}
        onOpenSettlementModal={onOpenSettlementModal}
      />
    </div>
  );
}
