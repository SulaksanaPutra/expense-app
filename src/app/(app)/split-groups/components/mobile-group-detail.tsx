"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Check, ChevronLeft, Link2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import {
  formatMobileSplitMode,
  getNetAmountColorClass,
} from "@/app/(app)/split-groups/components/mobile-group-list";
import { MobileGroupTransfers } from "@/app/(app)/split-groups/components/mobile-group-transfers";

export interface MobileGroupDetailProps {
  detailCardRef: React.RefObject<HTMLElement | null>;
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
  copiedGroupId: string | null;
  copyStatusText: string;
  onBackToAllGroups: () => void;
  onOpenEditRatios: () => void;
  onSendReminder: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number],
  ) => void;
  onOpenSettlementModal: (debtKey: string) => void;
  onCopyInviteLink: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
}

export function MobileGroupDetail({
  detailCardRef,
  group,
  currentUserId,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  copiedGroupId,
  copyStatusText,
  onBackToAllGroups,
  onOpenEditRatios,
  onSendReminder,
  onOpenSettlementModal,
  onCopyInviteLink,
}: MobileGroupDetailProps) {
  const currentMember = group.members.find((m) => m.isCurrentUser);
  const activeCount = group.members.filter((m) => m.status === "ACTIVE").length;
  const isCopied = copiedGroupId === group.id;
  const isArchived = group.status === "ARCHIVED";
  const netDisplay = `${formatMinorUnits(
    group.userNetLedgerCents,
    group.baseCurrency,
    { showPlus: group.userNetLedgerCents !== 0 },
  )} net`;

  return (
    <section
      id="mobile-group-detail-section"
      ref={detailCardRef}
      tabIndex={-1}
      aria-label={`Details for ${group.name}`}
      className="flex flex-col gap-3.5 focus:outline-none"
    >
      <header className="flex items-center gap-2">
        <Button
          id="mobile-split-groups-back-btn"
          type="button"
          variant="secondary"
          size="sm"
          aria-label="Back to all groups"
          onClick={onBackToAllGroups}
          leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
          className="h-9 shrink-0 bg-surface-pearl px-3 text-xs font-semibold text-ink"
        >
          All Groups
        </Button>
        <h1 className="min-w-0 flex-1 truncate font-display text-headline-md font-semibold tracking-tight text-on-surface">
          {group.name}
        </h1>
      </header>

      <section className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface-container-lowest px-4 py-3">
        <div className="min-w-0">
          <p className="text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
            {activeCount} {activeCount === 1 ? "MEMBER" : "MEMBERS"} ·{" "}
            {formatMobileSplitMode(group).toUpperCase()}
          </p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-headline-sm font-semibold text-ink tabular-nums">
            <span>
              {formatMinorUnits(group.cycleTurnoverCents, group.baseCurrency)}
            </span>
            <span className={getNetAmountColorClass(group.userNetLedgerCents)}>
              ({netDisplay})
            </span>
          </p>
        </div>

        {!isArchived && (
          <Button
            id="mobile-group-detail-invite-btn"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={isCopied ? "Invite link copied" : `Copy invite link for ${group.name}`}
            leftIcon={
              isCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Link2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              )
            }
            onClick={() => onCopyInviteLink(group)}
            className="h-11 shrink-0 bg-surface-pearl px-3.5 text-xs font-semibold text-ink sm:h-8 sm:px-3"
          >
            {isCopied ? "Copied" : "Invite"}
          </Button>
        )}
      </section>

      {copyStatusText ? (
        <span role="status" className="sr-only">
          {copyStatusText}
        </span>
      ) : null}

      {isArchived && (
        <AlertBanner
          tone="info"
          title="Archived Group — Read-Only"
          description="New expenses and settlements are disabled for archived groups."
        />
      )}

      {group.status === "NEEDS_RATIO_UPDATE" && (
        <AlertBanner
          id="mobile-split-groups-ratios-warning-banner"
          aria-label="Custom split ratios need review"
          tone="warning"
          title="Custom split ratios need review"
          description="Review member allocations so active percentages sum to 100%."
          action={
            group.currentUserRole === "ADMIN" ? (
              <Button
                id="mobile-split-groups-edit-ratios-btn"
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Edit Ratios"
                onClick={onOpenEditRatios}
              >
                Edit Ratios
              </Button>
            ) : undefined
          }
        />
      )}

      <MobileGroupTransfers
        group={group}
        currentMember={currentMember}
        currentUserId={currentUserId}
        simplifiedTransfers={simplifiedTransfers}
        sendingReminderKeys={sendingReminderKeys}
        getActiveCooldown={getActiveCooldown}
        onSendReminder={onSendReminder}
        onOpenSettlementModal={onOpenSettlementModal}
      />

      <section
        aria-label="Group members"
        className="rounded-panel border border-hairline bg-surface-container-lowest p-3.5"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
            MEMBERS ({group.members.length})
          </span>
        </div>
        <div className="divide-y divide-divider-soft text-xs">
          {group.members.map((member) => {
            const netFormatted = formatMinorUnits(
              member.balanceCents,
              group.baseCurrency,
              { showPlus: member.balanceCents !== 0 },
            );
            const isFormer = member.status === "FORMER_MEMBER";
            const roleLabel = isFormer
              ? "Former Member"
              : member.role === "ADMIN"
                ? "Owner"
                : "Member";

            return (
              <div
                key={member.userId}
                className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-0"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar
                    name={member.user.fullName}
                    src={member.user.avatarUrl}
                    userId={member.userId}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-ink">
                        {member.user.fullName}
                        {member.isCurrentUser ? " (You)" : ""}
                      </span>
                      {isFormer && (
                        <Badge tone="neutral" size="sm">
                          Former
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-label-sm text-on-surface-variant">
                      {isFormer
                        ? `${roleLabel} · Excluded from new splits`
                        : roleLabel}
                    </p>
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 font-semibold tabular-nums",
                    getNetAmountColorClass(member.balanceCents),
                  )}
                >
                  {netFormatted}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </section>
  );
}
