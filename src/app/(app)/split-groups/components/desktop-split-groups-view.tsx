"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Plus, RefreshCw, Users } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { SplitGroupArchivedView } from "@/app/(app)/split-groups/components/split-group-archived-view";
import { SplitGroupCard } from "@/app/(app)/split-groups/components/split-group-card";
import { SplitGroupMembersTab } from "@/app/(app)/split-groups/components/split-group-members-tab";
import { SplitGroupSpotlightHeader } from "@/app/(app)/split-groups/components/split-group-spotlight-header";
import { SplitRulesInviteTab } from "@/app/(app)/split-groups/components/split-rules-invite-tab";
import { buildInvitePath } from "@/app/(app)/split-groups/utils/group-ui-helpers";

export interface DesktopSplitGroupsViewProps {
  isLoading?: boolean;
  viewTab: "active" | "archived";
  viewOptions: Array<SegmentedOptionProps<"active" | "archived">>;
  onViewTabChange: (tab: "active" | "archived") => void;
  activeGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  archivedGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  selectedGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  spotlightTab: "members" | "rules";
  spotlightTabOptions: Array<SegmentedOptionProps<"members" | "rules">>;
  onSpotlightTabChange: (tab: "members" | "rules") => void;
  perMemberCents: number;
  currentUserId?: string;
  loadError?: string | null;
  onRetry: () => void;
  onCreateGroup: () => void;
  onSelectGroup: (groupId: string) => void;
  onEditGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onOpenSplitRules: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onOpenAuditLog: (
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
  onOpenEditRatios: () => void;
  inspectedArchivedId: string | null;
  onViewFinalLedger: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onOpenArchivedAuditLog: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  restoringGroupId: string | null;
  onRestoreGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onDeleteGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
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
  copiedGroupId: string | null;
  copyStatusText: string;
  onCopyInviteLink: (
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
  onRegisterRulesGuard?: (
    guard: {
      hasPending: boolean;
      canFlush: boolean;
      flush: () => Promise<boolean>;
      discard: () => void;
    } | null,
  ) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function DesktopSplitGroupsView({
  isLoading = false,
  viewTab,
  viewOptions,
  onViewTabChange,
  activeGroups,
  archivedGroups,
  selectedGroup,
  spotlightTab,
  spotlightTabOptions,
  onSpotlightTabChange,
  perMemberCents,
  currentUserId,
  loadError,
  onRetry,
  onCreateGroup,
  onSelectGroup,
  onEditGroup,
  onOpenSplitRules,
  onOpenAuditLog,
  onArchiveGroup,
  onOpenEditRatios,
  inspectedArchivedId,
  onViewFinalLedger,
  onOpenArchivedAuditLog,
  restoringGroupId,
  onRestoreGroup,
  onDeleteGroup,
  simplifiedTransfers,
  sendingReminderKeys,
  getActiveCooldown,
  onSendReminder,
  onRemoveMember,
  onOpenSettlementModal,
  copiedGroupId,
  copyStatusText,
  onCopyInviteLink,
  onLeaveGroup,
  onRulesSaved,
  onRegisterRulesGuard,
  onNotify,
}: DesktopSplitGroupsViewProps) {
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-on-surface sm:text-3xl">
            Split Groups
          </h1>
          <p className="text-sm text-outline">
            Shared groups, member splits, and group balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            id="split-groups-view-tabs"
            idPrefix="split-groups-view-tabs"
            variant="pill-tabs"
            ariaLabel="Group status view"
            options={viewOptions}
            value={viewTab}
            onChange={onViewTabChange}
          />
          <Button
            id="split-groups-create-btn"
            type="button"
            variant="primary"
            size="md"
            leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            onClick={onCreateGroup}
          >
            Create Group
          </Button>
        </div>
      </section>

      {loadError && (
        <AlertBanner
          id="split-groups-error-banner"
          aria-label="Could not load split groups"
          tone="error"
          title="Could not load split groups"
          description={loadError}
          action={
            <Button
              id="split-groups-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Retry"
              leftIcon={
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              }
              onClick={onRetry}
            >
              Retry
            </Button>
          }
        />
      )}

      {viewTab === "active" && isLoading && (
        <div
          data-testid="split-groups-skeleton"
          role="status"
          aria-busy="true"
          aria-label="Loading split groups"
          className="flex flex-col gap-6"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <Card
                key={idx}
                variant="section"
                padding="md"
                className="flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-5 w-20 animate-pulse rounded-full bg-surface-container-low" />
                    <div className="h-6 w-6 animate-pulse rounded-full bg-hairline/70" />
                  </div>
                  <div className="h-5 w-36 animate-pulse rounded-full bg-hairline" />
                  <div className="h-3.5 w-28 animate-pulse rounded-full bg-hairline/70" />
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-divider-soft pt-3">
                  <div className="space-y-1.5">
                    <div className="h-3 w-16 animate-pulse rounded-full bg-hairline/70" />
                    <div className="h-4 w-20 animate-pulse rounded-full bg-hairline" />
                  </div>
                  <div className="space-y-1.5 text-right">
                    <div className="ml-auto h-3 w-14 animate-pulse rounded-full bg-hairline/70" />
                    <div className="ml-auto h-4 w-16 animate-pulse rounded-full bg-hairline" />
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <section
            aria-label="Loading selected group details"
            className="flex flex-col gap-6 pt-2"
          >
            <Card
              variant="section"
              padding="sm"
              className="flex flex-col justify-between gap-2 lg:flex-row lg:items-center"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5 pl-1">
                <div className="h-5 w-44 animate-pulse rounded-full bg-hairline" />
                <div className="h-4 w-px shrink-0 bg-outline-variant/40" />
                <div className="h-3.5 w-48 animate-pulse rounded-full bg-hairline/70" />
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="h-8 w-64 animate-pulse rounded-full bg-surface-container-low" />
                <div className="h-8 w-24 animate-pulse rounded-full bg-hairline/70" />
              </div>
            </Card>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((memberIdx) => (
                <Card
                  key={memberIdx}
                  variant="section"
                  padding="md"
                  className="flex flex-col justify-between gap-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-hairline" />
                      <div className="space-y-1.5">
                        <div className="h-4 w-28 animate-pulse rounded-full bg-hairline" />
                        <div className="h-3 w-16 animate-pulse rounded-full bg-hairline/70" />
                      </div>
                    </div>
                    <div className="h-5 w-20 animate-pulse rounded-full bg-surface-container-low" />
                  </div>

                  <div className="space-y-2 border-y border-divider-soft py-3">
                    <div className="flex items-center justify-between">
                      <div className="h-3.5 w-10 animate-pulse rounded-full bg-hairline/70" />
                      <div className="h-3.5 w-16 animate-pulse rounded-full bg-hairline" />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="h-3.5 w-12 animate-pulse rounded-full bg-hairline/70" />
                      <div className="h-3.5 w-16 animate-pulse rounded-full bg-hairline" />
                    </div>
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="h-3 w-20 animate-pulse rounded-full bg-hairline/70" />
                      <div className="h-5 w-24 animate-pulse rounded-full bg-hairline" />
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-7 w-16 animate-pulse rounded-full bg-hairline/70" />
                      <div className="h-7 w-16 animate-pulse rounded-full bg-surface-container-low" />
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </section>

          <span className="sr-only">Loading split groups...</span>
        </div>
      )}

      {viewTab === "active" && !isLoading && (
        <>
          {!loadError && activeGroups.length === 0 && (
            <Card
              variant="section"
              padding="lg"
              className="flex flex-col items-center justify-center gap-4 py-14 text-center"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-outline-variant/60 bg-surface-container-low text-primary">
                <Users className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="max-w-md space-y-1">
                <h2 className="font-display text-lg font-semibold text-on-surface">
                  No active split groups yet
                </h2>
                <p className="text-sm leading-relaxed text-outline">
                  Create your first group to track shared expenses, assign split
                  ratios, and keep balances isolated per household or trip.
                </p>
              </div>
              <Button
                id="split-groups-empty-create-btn"
                type="button"
                variant="primary"
                size="md"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={onCreateGroup}
              >
                Create Group
              </Button>
            </Card>
          )}

          {activeGroups.length > 0 && (
            <section
              aria-label="Active split groups"
              data-tour="split-groups-grid"
              className="motion-page-reveal grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-4"
            >
              {activeGroups.map((group) => (
                <SplitGroupCard
                  key={group.id}
                  group={group}
                  isSelected={selectedGroup?.id === group.id}
                  onSelectGroup={onSelectGroup}
                  onEditGroup={onEditGroup}
                  onOpenSplitRules={onOpenSplitRules}
                  onOpenAuditLog={onOpenAuditLog}
                  onArchiveGroup={onArchiveGroup}
                />
              ))}
            </section>
          )}
        </>
      )}

      {viewTab === "archived" && (
        <SplitGroupArchivedView
          isLoading={isLoading}
          archivedGroups={archivedGroups}
          restoringGroupId={restoringGroupId}
          onViewFinalLedger={onViewFinalLedger}
          onOpenAuditLog={onOpenArchivedAuditLog}
          onRestoreGroup={onRestoreGroup}
          onDeleteGroup={onDeleteGroup}
        />
      )}

      {!isLoading &&
        ((viewTab === "active" && activeGroups.length > 0) ||
          inspectedArchivedId !== null) &&
        selectedGroup && (
          <section
            data-testid="spotlight-partition"
            data-tour="split-groups-spotlight"
            className="motion-page-reveal motion-stagger-1 flex flex-col gap-6 pt-2"
          >
            {selectedGroup.status === "ARCHIVED" && (
              <AlertBanner
                tone="info"
                title="Archived Group — Read-Only"
                description="This ledger is archived. New expenses, settlements, split ratio changes, and member departures are disabled."
              />
            )}

            {selectedGroup.status === "NEEDS_RATIO_UPDATE" && (
              <AlertBanner
                id="spotlight-ratios-warning-banner"
                aria-label="Custom split ratios need review"
                tone="warning"
                title="Custom split ratios need review"
                description="A new member joined in custom ratio mode with a 0% default share. Review member allocations so active percentages sum to 100%."
                action={
                  selectedGroup.currentUserRole === "ADMIN" ? (
                    <Button
                      id="spotlight-edit-ratios-btn"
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

            <SplitGroupSpotlightHeader
              group={selectedGroup}
              perMemberCents={perMemberCents}
              spotlightTab={spotlightTab}
              spotlightTabOptions={spotlightTabOptions}
              onSpotlightTabChange={onSpotlightTabChange}
              onOpenAuditLog={() => onOpenAuditLog(selectedGroup)}
            />

            <div
              key={`${selectedGroup.id}-${spotlightTab}`}
              className="motion-panel-swap flex flex-col gap-6"
            >
              {spotlightTab === "members" && (
                <SplitGroupMembersTab
                  group={selectedGroup}
                  currentUserId={currentUserId}
                  simplifiedTransfers={simplifiedTransfers}
                  sendingReminderKeys={sendingReminderKeys}
                  getActiveCooldown={getActiveCooldown}
                  onSendReminder={onSendReminder}
                  onRemoveMember={onRemoveMember}
                  onOpenSettlementModal={onOpenSettlementModal}
                />
              )}

              {spotlightTab === "rules" && (
                <SplitRulesInviteTab
                  key={selectedGroup.id}
                  group={selectedGroup}
                  inviteLinkUrl={buildInvitePath(selectedGroup)}
                  copiedGroupId={copiedGroupId}
                  copyStatusText={copyStatusText}
                  onCopyInviteLink={onCopyInviteLink}
                  onArchiveGroup={onArchiveGroup}
                  onLeaveGroup={onLeaveGroup}
                  onRemoveMember={onRemoveMember}
                  onRulesSaved={onRulesSaved}
                  onRegisterRulesGuard={onRegisterRulesGuard}
                  onNotify={onNotify}
                />
              )}
            </div>
          </section>
        )}
    </div>
  );
}
