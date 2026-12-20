"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { ChevronLeft } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import { getNetAmountColorClass } from "@/app/(app)/split-groups/components/mobile-group-list";
import { MobileGroupTransfers } from "@/app/(app)/split-groups/components/mobile-group-transfers";
import { SplitRulesInviteTab } from "@/app/(app)/split-groups/components/split-rules-invite-tab";
import { buildInvitePath } from "@/app/(app)/split-groups/utils/group-ui-helpers";

export interface MobileGroupDetailProps {
  detailCardRef: React.RefObject<HTMLElement | null>;
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  spotlightTab: "members" | "rules";
  onSpotlightTabChange: (tab: "members" | "rules") => void;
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
  onRemoveMember: (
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
  onArchiveGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onLeaveGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onRulesSaved: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    },
  ) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function MobileGroupDetail({
  detailCardRef,
  group,
  spotlightTab,
  onSpotlightTabChange,
  currentUserId,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  copiedGroupId,
  copyStatusText,
  onBackToAllGroups,
  onOpenEditRatios,
  onSendReminder,
  onRemoveMember,
  onOpenSettlementModal,
  onCopyInviteLink,
  onArchiveGroup,
  onLeaveGroup,
  onRulesSaved,
  onNotify,
}: MobileGroupDetailProps) {
  const detailTabOptions = React.useMemo<
    Array<SegmentedOptionProps<"members" | "rules">>
  >(
    () => [
      { value: "members", label: `Members (${group.members.length})` },
      { value: "rules", label: "Rules & Invite" },
    ],
    [group.members.length],
  );

  const currentMember = group.members.find((m) => m.isCurrentUser);

  return (
    <section
      id="mobile-group-detail-section"
      ref={detailCardRef}
      tabIndex={-1}
      aria-label="Selected group detail view"
      className="space-y-3 rounded-card border border-primary/25 bg-surface-container-lowest p-4 focus:outline-none"
    >
      <div className="flex items-center justify-between gap-2 border-b border-divider-soft pb-3">
        <Button
          id="mobile-split-groups-back-btn"
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Back to all groups"
          onClick={onBackToAllGroups}
          leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
          className="h-7 shrink-0 px-1.5 text-xs font-semibold text-primary hover:bg-surface-container-low hover:text-primary"
        >
          All Groups
        </Button>
        <span className="min-w-0 truncate text-sm font-semibold text-on-surface">
          {group.name}
        </span>
        <span className="shrink-0 text-label-sm font-medium text-outline">
          Detail View
        </span>
      </div>

      {group.status === "ARCHIVED" && (
        <AlertBanner
          tone="info"
          title="Archived Group — Read-Only"
          description="New expenses, settlements, split ratio changes, and member departures are disabled."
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

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            CYCLE TURNOVER
          </p>
          <p className="mt-0.5 text-lg font-semibold text-on-surface tabular-nums">
            {formatMinorUnits(group.cycleTurnoverCents, group.baseCurrency)}
          </p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            YOUR NET
          </p>
          <p
            className={cn(
              "mt-0.5 text-lg font-semibold tabular-nums",
              getNetAmountColorClass(group.userNetLedgerCents),
            )}
          >
            {formatMinorUnits(group.userNetLedgerCents, group.baseCurrency, {
              showPlus: group.userNetLedgerCents !== 0,
            })}
          </p>
        </div>
      </div>

      <SegmentedControl
        id="mobile-spotlight-detail-tabs"
        variant="pill-tabs"
        fullWidth
        ariaLabel="Group detail tabs"
        options={detailTabOptions}
        value={spotlightTab}
        onChange={onSpotlightTabChange}
      />

      {spotlightTab === "members" && (
        <div className="space-y-4">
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
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar
                      name={member.user.fullName}
                      src={member.user.avatarUrl}
                      userId={member.userId}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-medium text-on-surface">
                          {member.user.fullName}
                          {member.isCurrentUser ? " (You)" : ""}
                        </span>
                        {isFormer && (
                          <Badge tone="neutral" size="sm">
                            Former
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-label-sm text-outline">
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
        </div>
      )}

      {spotlightTab === "rules" && (
        <div className="pt-1">
          <SplitRulesInviteTab
            key={`mobile-${group.id}-${group.name}-${group.category}-${group.splitMode}-${group.baseCurrency}-${group.cycleResetDay ?? group.billingCycleAnchorDay}-${group.autoSettleOnReset}-${group.allowAnyMemberAddExpense}-${group.requireReceiptOver100}-${group.sendCycleCloseReminders}`}
            showFooterSubmit
            group={group}
            inviteLinkUrl={buildInvitePath(group)}
            copiedGroupId={copiedGroupId}
            copyStatusText={copyStatusText}
            onCopyInviteLink={onCopyInviteLink}
            onArchiveGroup={onArchiveGroup}
            onLeaveGroup={onLeaveGroup}
            onRemoveMember={onRemoveMember}
            onRulesSaved={onRulesSaved}
            onNotify={onNotify}
          />
        </div>
      )}
    </section>
  );
}
