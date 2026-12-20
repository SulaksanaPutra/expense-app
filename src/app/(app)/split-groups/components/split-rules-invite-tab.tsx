"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useOnboarding } from "@/components/shared/onboarding-context";
import { useGroupsRulesForm } from "@/app/(app)/split-groups/hooks/use-groups-rules-form";
import { SplitInviteAccessColumn } from "@/app/(app)/split-groups/components/split-invite-access-column";
import { SplitRulesFormColumn } from "@/app/(app)/split-groups/components/split-rules-form-column";

export interface SplitRulesInviteTabProps {
  formId?: string;
  showFooterSubmit?: boolean;
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  inviteLinkUrl: string;
  copiedGroupId: string | null;
  copyStatusText: string;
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
  onRemoveMember: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number],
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
  onSavingChange?: (saving: boolean) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function SplitRulesInviteTab({
  formId,
  showFooterSubmit = false,
  group,
  inviteLinkUrl,
  copiedGroupId,
  copyStatusText,
  onCopyInviteLink,
  onArchiveGroup,
  onLeaveGroup,
  onRemoveMember,
  onRulesSaved,
  onSavingChange,
  onNotify,
}: SplitRulesInviteTabProps) {
  const idPrefix = React.useId();
  const { hydrated, isTourOpen, hasSeenScope, startTour } = useOnboarding();

  const tourAutoStartRef = React.useCallback(
    (node: HTMLFormElement | null) => {
      if (!node || !hydrated || isTourOpen || hasSeenScope("split-rules")) {
        return;
      }
      if (
        typeof document !== "undefined" &&
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      const timer = window.setTimeout(() => {
        if (
          typeof document !== "undefined" &&
          document.querySelector("dialog[open]")
        ) {
          return;
        }
        const target = document.querySelector<HTMLElement>(
          '[data-tour="split-rules-method"]',
        );
        if (!target) return;
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          startTour("split-rules");
        }
      }, 300);
      return () => window.clearTimeout(timer);
    },
    [hydrated, isTourOpen, hasSeenScope, startTour],
  );

  const isAdmin = group.currentUserRole === "ADMIN";
  const isArchived = group.status === "ARCHIVED";
  const canEdit = isAdmin && !isArchived;

  const form = useGroupsRulesForm({
    group,
    canEdit,
    onRulesSaved,
    onSavingChange,
    onNotify,
  });

  return (
    <form
      ref={tourAutoStartRef}
      id={formId ?? `${idPrefix}-form`}
      onSubmit={form.handleSaveRules}
      className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2"
    >
      <SplitRulesFormColumn
        idPrefix={idPrefix}
        group={group}
        activeMembers={form.activeMembers}
        canEdit={canEdit}
        saving={form.saving}
        showFooterSubmit={showFooterSubmit}
        validationError={form.validationError}
        groupName={form.groupName}
        onGroupNameChange={(value) => {
          form.setGroupName(value);
          form.setValidationError(null);
        }}
        category={form.category}
        onCategoryChange={(value) => {
          form.setCategory(value);
          form.setValidationError(null);
        }}
        splitMethod={form.splitMethod}
        onSplitMethodChange={(next) => {
          form.setSplitMethod(next);
          form.setValidationError(null);
        }}
        equalShareMap={form.equalShareMap}
        percentagesByUser={form.percentagesByUser}
        onPercentageChange={(userId, value) => {
          form.setPercentagesByUser((prev) => ({ ...prev, [userId]: value }));
          form.setValidationError(null);
        }}
        sharesByUser={form.sharesByUser}
        onSharesChange={(userId, value) => {
          form.setSharesByUser((prev) => ({ ...prev, [userId]: value }));
          form.setValidationError(null);
        }}
        totalPercentage={form.totalPercentage}
        isPctBalanced={form.isPctBalanced}
        totalShareUnits={form.totalShareUnits}
        isSharesValid={form.isSharesValid}
        onDistributeEqually={form.handleDistributeEqually}
        currency={form.currency}
        onCurrencyChange={form.setCurrency}
        cycleResetOption={form.cycleResetOption}
        cycleResetOptions={form.cycleResetOptions}
        onCycleResetChange={form.setCycleResetOption}
        allowAnyMemberAddExpense={form.allowAnyMemberAddExpense}
        onAllowAnyMemberAddExpenseChange={form.setAllowAnyMemberAddExpense}
        requireReceiptOver100={form.requireReceiptOver100}
        onRequireReceiptOver100Change={form.setRequireReceiptOver100}
        sendCycleCloseReminders={form.sendCycleCloseReminders}
        onSendCycleCloseRemindersChange={form.setSendCycleCloseReminders}
        onReplayTour={() => startTour("split-rules")}
      />

      <SplitInviteAccessColumn
        idPrefix={idPrefix}
        group={group}
        inviteLinkUrl={inviteLinkUrl}
        isAdmin={isAdmin}
        isArchived={isArchived}
        canEdit={canEdit}
        copiedGroupId={copiedGroupId}
        copyStatusText={copyStatusText}
        onCopyInviteLink={onCopyInviteLink}
        onArchiveGroup={onArchiveGroup}
        onLeaveGroup={onLeaveGroup}
        onRemoveMember={onRemoveMember}
        onNotify={onNotify}
      />
    </form>
  );
}
