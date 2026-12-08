"use client";

import * as React from "react";
import {
  Archive,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import {
  AlertBanner,
  Avatar,
  Badge,
  Button,
  Card,
  Dropdown,
  SegmentedControl,
} from "@/components/ui";
import type { DropdownItem, SegmentedOption } from "@/components/ui";
import type { ShellGroupSummary } from "@/components/shell/types";
import { getSettlementDebtKey } from "@/components/shared";
import { cn } from "@/utils/cn";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { formatMinorUnits } from "@/utils/money";
import { formatArchivedDate } from "./ArchivedGroupCard";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
} from "./group-ui-helpers";
import type { SimplifiedTransfer } from "./SplitGroupMembersTab";
import type { SpotlightTab } from "./SplitGroupSpotlightHeader";
import { SplitRulesInviteTab } from "./SplitRulesInviteTab";
import { buildInvitePath } from "./useSplitGroupActions";

type SplitGroupDetail = GroupResource;
type SplitGroupMemberDetail = GroupMemberResource;
type GroupViewTab = "active" | "archived";

function formatMobileSplitMode(group: SplitGroupDetail): string {
  const activeCount = group.members.filter((m) => m.status === "ACTIVE").length;
  if (group.defaultSplitMode === "EQUAL") {
    return activeCount > 0 ? `Equal (${activeCount})` : "Equal";
  }
  if (group.defaultSplitMode === "PERCENTAGE") {
    return "Custom %";
  }
  if (group.defaultSplitMode === "SHARES") {
    return "Shares";
  }
  return "Custom";
}

function getNetAmountColorClass(amountCents: number): string {
  if (amountCents > 0) return "text-emerald-700";
  if (amountCents < 0) return "text-danger";
  return "text-outline";
}

export interface MobileSplitGroupsViewProps {
  viewTab: GroupViewTab;
  viewOptions: Array<SegmentedOption<GroupViewTab>>;
  onViewTabChange: (tab: GroupViewTab) => void;
  activeGroups: SplitGroupDetail[];
  archivedGroups: SplitGroupDetail[];
  selectedGroup: SplitGroupDetail | null;
  spotlightTab: SpotlightTab;
  onSpotlightTabChange: (tab: SpotlightTab) => void;
  currentUserId?: string;
  loadError?: string | null;
  onRetry: () => void;
  onCreateGroup: () => void;
  onSelectGroup: (groupId: string) => void;
  onEditGroup: (group: SplitGroupDetail) => void;
  onOpenSplitRules: (group: SplitGroupDetail) => void;
  onOpenAuditLog: (group: SplitGroupDetail) => void;
  onArchiveGroup: (group: SplitGroupDetail) => void;
  onOpenEditRatios: () => void;
  inspectedArchivedId: string | null;
  onViewFinalLedger: (group: SplitGroupDetail) => void;
  onClearInspectedArchived: () => void;
  restoringGroupId: string | null;
  onRestoreGroup: (group: SplitGroupDetail) => void;
  onDeleteGroup: (group: SplitGroupDetail) => void;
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
  copiedGroupId: string | null;
  copyStatusText: string;
  regeneratingGroupId: string | null;
  onCopyInviteLink: (group: SplitGroupDetail) => void;
  onRegenerateInviteLink: (group: SplitGroupDetail) => void;
  onLeaveGroup: (group: SplitGroupDetail) => void;
  onRulesSaved: (group: SplitGroupDetail, shellGroup: ShellGroupSummary) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function MobileSplitGroupsView({
  viewTab,
  viewOptions,
  onViewTabChange,
  activeGroups,
  archivedGroups,
  selectedGroup,
  spotlightTab,
  onSpotlightTabChange,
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
  onClearInspectedArchived,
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
  regeneratingGroupId,
  onCopyInviteLink,
  onRegenerateInviteLink,
  onLeaveGroup,
  onRulesSaved,
  onNotify,
}: MobileSplitGroupsViewProps) {
  const [dismissedGroupId, setDismissedGroupId] = React.useState<string | null>(
    null,
  );
  const topAnchorRef = React.useRef<HTMLDivElement | null>(null);
  const detailCardRef = React.useRef<HTMLElement | null>(null);

  const handleSelectMobileGroup = React.useCallback(
    (groupId: string) => {
      setDismissedGroupId(null);
      onSelectGroup(groupId);
      requestAnimationFrame(() => {
        detailCardRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
        detailCardRef.current?.focus({ preventScroll: true });
      });
    },
    [onSelectGroup],
  );

  const handleBackToAllGroups = React.useCallback(() => {
    setDismissedGroupId(selectedGroup?.id ?? null);
    if (viewTab === "archived" && inspectedArchivedId !== null) {
      onClearInspectedArchived();
    }
    topAnchorRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, [
    inspectedArchivedId,
    onClearInspectedArchived,
    selectedGroup?.id,
    viewTab,
  ]);

  const isDetailDismissed =
    dismissedGroupId !== null && dismissedGroupId === selectedGroup?.id;

  const showDetailCard =
    Boolean(selectedGroup) &&
    ((viewTab === "active" && !isDetailDismissed) ||
      (viewTab === "archived" && inspectedArchivedId !== null));

  const detailTabOptions = React.useMemo<Array<SegmentedOption<SpotlightTab>>>(
    () => [
      {
        value: "members",
        label: `Members (${selectedGroup?.members.length ?? 0})`,
      },
      { value: "rules", label: "Rules & Invite" },
    ],
    [selectedGroup?.members.length],
  );

  const currentMember = selectedGroup?.members.find((m) => m.isCurrentUser);

  return (
    <div className="lg:hidden flex flex-col gap-4 pb-12 tabular-nums">
      <div ref={topAnchorRef} aria-hidden="true" />

      {/* Inline Mobile Page Header */}
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-headline-lg font-semibold tracking-tight text-on-surface">
          Split Groups
        </h1>
        <Button
          id="mobile-split-groups-create-btn"
          type="button"
          variant="primary"
          size="sm"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onCreateGroup}
        >
          New Group
        </Button>
      </header>

      {/* Active / Archived Full-Width SegmentedControl */}
      <SegmentedControl
        id="mobile-split-groups-view-tabs"
        variant="pill-tabs"
        fullWidth
        ariaLabel="Group status view"
        options={viewOptions}
        value={viewTab}
        onChange={(next) => {
          setDismissedGroupId(null);
          onViewTabChange(next);
        }}
      />

      {/* Error State */}
      {loadError && (
        <AlertBanner
          tone="error"
          title="Could not load split groups"
          description={loadError}
          action={
            <Button
              id="mobile-split-groups-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={onRetry}
            >
              Retry
            </Button>
          }
        />
      )}

      {/* Active Tab: Master List View */}
      {viewTab === "active" && (
        <>
          {!loadError && activeGroups.length === 0 ? (
            <Card
              variant="section"
              padding="md"
              className="flex flex-col items-center justify-center gap-3 py-10 text-center"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-outline-variant/60 bg-surface-container-low text-primary">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-headline-sm font-semibold text-on-surface">
                  No active split groups yet
                </h2>
                <p className="text-xs leading-relaxed text-outline">
                  Create a group to track shared expenses and member balances.
                </p>
              </div>
              <Button
                id="mobile-split-groups-empty-create-btn"
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={onCreateGroup}
              >
                New Group
              </Button>
            </Card>
          ) : (
            <section
              aria-label="Active split groups list"
              className="space-y-2.5 md:grid md:grid-cols-2 md:gap-3 md:space-y-0"
            >
              {activeGroups.map((group) => {
                const isSelected =
                  !isDetailDismissed && selectedGroup?.id === group.id;
                const activeCount = group.members.filter(
                  (m) => m.status === "ACTIVE",
                ).length;
                const memberLabel =
                  activeCount === 1 ? "1 member" : `${activeCount} members`;
                const turnoverLabel = formatMinorUnits(
                  group.cycleTurnoverCents,
                  group.baseCurrency,
                );
                const netFormatted = formatMinorUnits(
                  group.userNetLedgerCents,
                  group.baseCurrency,
                  { showPlus: group.userNetLedgerCents !== 0 },
                );

                const isGroupAdmin = group.currentUserRole === "ADMIN";
                const menuItems: DropdownItem[] = [
                  ...(isGroupAdmin
                    ? [
                        {
                          id: "edit-group",
                          label: "Edit Group",
                          icon: (
                            <Pencil
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          ),
                          onSelect: () => onEditGroup(group),
                        },
                      ]
                    : []),
                  {
                    id: "split-rules-invite",
                    label: "Split Rules & Invite",
                    icon: (
                      <SlidersHorizontal
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    ),
                    onSelect: () => {
                      setDismissedGroupId(null);
                      onOpenSplitRules(group);
                    },
                  },
                  {
                    id: "audit-log",
                    label: "Audit Log",
                    icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
                    onSelect: () => onOpenAuditLog(group),
                  },
                  ...(isGroupAdmin
                    ? [
                        { id: "divider", separator: true },
                        {
                          id: "archive-group",
                          label: "Archive Group",
                          danger: true,
                          icon: (
                            <Archive
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          ),
                          onSelect: () => onArchiveGroup(group),
                        },
                      ]
                    : []),
                ];

                return (
                  <div
                    key={group.id}
                    data-testid={`mobile-group-card-${group.id}`}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-card border bg-surface-container-lowest p-4 motion-transition-interactive",
                      isSelected
                        ? "border-primary ring-2 ring-primary/15"
                        : "border-hairline hover:border-outline",
                    )}
                  >
                    <Button
                      id={`mobile-group-card-select-${group.id}`}
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-pressed={isSelected}
                      aria-label={`Select group ${group.name}`}
                      onClick={() => handleSelectMobileGroup(group.id)}
                      className="h-auto min-w-0 flex-1 justify-between gap-2 rounded-md p-0 text-left whitespace-normal hover:bg-transparent"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-headline-sm font-semibold text-on-surface">
                          {group.name}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-outline tabular-nums">
                          {memberLabel} · {turnoverLabel} ·{" "}
                          {formatMobileSplitMode(group)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={cn(
                            "text-xs font-semibold tabular-nums",
                            getNetAmountColorClass(group.userNetLedgerCents),
                          )}
                        >
                          {netFormatted}
                        </span>
                        <ChevronRight
                          className="h-4 w-4 text-outline"
                          aria-hidden="true"
                        />
                      </div>
                    </Button>
                    <div className="shrink-0">
                      <Dropdown
                        id={`mobile-group-card-menu-${group.id}`}
                        variant="action-menu"
                        triggerAriaLabel={`Actions for ${group.name}`}
                        items={menuItems}
                      />
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </>
      )}

      {/* Archived Tab */}
      {viewTab === "archived" && (
        <section aria-label="Archived split groups" className="space-y-3">
          <AlertBanner
            tone="info"
            description="Archived groups are read-only. Restore any group to resume adding expenses or editing split rules."
          />

          {archivedGroups.length === 0 ? (
            <Card
              variant="section"
              padding="md"
              className="flex flex-col items-center justify-center gap-2 py-10 text-center"
            >
              <Archive className="h-6 w-6 text-outline" aria-hidden="true" />
              <p className="text-sm font-medium text-on-surface">
                No archived groups
              </p>
              <p className="text-xs text-outline">
                Groups you archive from the active view will appear here.
              </p>
            </Card>
          ) : (
            <div className="space-y-2.5 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
              {archivedGroups.map((archived) => {
                const isAdmin = archived.currentUserRole === "ADMIN";
                const isRestoring = restoringGroupId === archived.id;
                const disableRestore =
                  restoringGroupId !== null && restoringGroupId !== archived.id;
                const totalSettledCents = archived.totalSettledCents ?? 0;
                const unsettledCount = archived.members.filter(
                  (m) => m.netBalanceCents !== 0,
                ).length;
                const isSettled =
                  archived.isFullySettled && unsettledCount === 0;
                const archivedDateLabel = formatArchivedDate(
                  archived.archivedAt,
                );

                return (
                  <div
                    key={archived.id}
                    data-testid={`mobile-archived-group-card-${archived.id}`}
                    className="rounded-card border border-hairline bg-surface-container-lowest p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-headline-sm font-semibold text-on-surface">
                            {archived.name}
                          </h3>
                          <Badge
                            tone={isSettled ? "success" : "warning"}
                            size="sm"
                          >
                            {isSettled ? "Settled" : "Unsettled"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-outline">
                          {archivedDateLabel
                            ? `Archived ${archivedDateLabel}`
                            : "Archived"}{" "}
                          · {formatMobileSplitMode(archived)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 border-t border-divider-soft pt-3">
                      <div>
                        <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                          TOTAL SETTLED
                        </span>
                        <span className="mt-0.5 block text-sm font-semibold text-on-surface tabular-nums">
                          {formatMinorUnits(
                            totalSettledCents,
                            archived.baseCurrency,
                          )}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                          FINAL BALANCE
                        </span>
                        <span
                          className={cn(
                            "mt-0.5 block text-sm font-semibold tabular-nums",
                            getNetAmountColorClass(
                              archived.userNetLedgerCents,
                            ),
                          )}
                        >
                          {formatMinorUnits(
                            archived.userNetLedgerCents,
                            archived.baseCurrency,
                            { showPlus: archived.userNetLedgerCents !== 0 },
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 border-t border-divider-soft pt-3">
                      {isAdmin && (
                        <Button
                          id={`mobile-archived-restore-btn-${archived.id}`}
                          type="button"
                          variant="secondary"
                          size="sm"
                          fullWidth
                          loading={isRestoring}
                          disabled={disableRestore}
                          aria-label={`Restore ${archived.name}`}
                          leftIcon={
                            <RotateCcw
                              className="h-3.5 w-3.5 text-outline"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => onRestoreGroup(archived)}
                        >
                          Restore Group
                        </Button>
                      )}
                      <Button
                        id={`mobile-archived-view-ledger-btn-${archived.id}`}
                        type="button"
                        variant="secondary"
                        size="sm"
                        fullWidth
                        aria-label={`View final ledger for ${archived.name}`}
                        leftIcon={
                          <Eye
                            className="h-3.5 w-3.5 text-outline"
                            aria-hidden="true"
                          />
                        }
                        onClick={() => {
                          onViewFinalLedger(archived);
                          requestAnimationFrame(() => {
                            detailCardRef.current?.scrollIntoView({
                              behavior: "smooth",
                              block: "nearest",
                            });
                            detailCardRef.current?.focus({ preventScroll: true });
                          });
                        }}
                      >
                        View Final Ledger
                      </Button>
                      {isAdmin && (
                        <Button
                          id={`mobile-archived-delete-btn-${archived.id}`}
                          type="button"
                          variant="danger-soft"
                          size="sm"
                          fullWidth
                          aria-label={`Delete ${archived.name}`}
                          leftIcon={
                            <Trash2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          }
                          onClick={() => onDeleteGroup(archived)}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Drill-Down Detail View Card */}
      {showDetailCard && selectedGroup && (
        <section
          ref={detailCardRef}
          tabIndex={-1}
          aria-label="Selected group detail view"
          className="rounded-card border border-primary/25 bg-surface-container-lowest p-4 space-y-3 focus:outline-none"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-2 border-b border-divider-soft pb-3">
            <Button
              id="mobile-split-groups-back-btn"
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Back to all groups"
              onClick={handleBackToAllGroups}
              leftIcon={
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              }
              className="h-7 shrink-0 px-1.5 text-xs font-semibold text-primary hover:bg-surface-container-low hover:text-primary"
            >
              All Groups
            </Button>
            <span className="min-w-0 truncate text-sm font-semibold text-on-surface">
              {selectedGroup.name}
            </span>
            <span className="shrink-0 text-label-sm font-medium text-outline">
              Detail View
            </span>
          </div>

          {selectedGroup.status === "ARCHIVED" && (
            <AlertBanner
              tone="info"
              title="Archived Group — Read-Only"
              description="New expenses, settlements, split ratio changes, and member departures are disabled."
            />
          )}

          {selectedGroup.status === "NEEDS_RATIO_UPDATE" && (
            <AlertBanner
              tone="warning"
              title="Custom split ratios need review"
              description="Review member allocations so active percentages sum to 100%."
              action={
                selectedGroup.currentUserRole === "ADMIN" ? (
                  <Button
                    id="mobile-split-groups-edit-ratios-btn"
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onOpenEditRatios}
                  >
                    Edit Ratios
                  </Button>
                ) : undefined
              }
            />
          )}

          {/* Metrics Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                CYCLE TURNOVER
              </p>
              <p className="mt-0.5 text-lg font-semibold text-on-surface tabular-nums">
                {formatMinorUnits(
                  selectedGroup.cycleTurnoverCents,
                  selectedGroup.baseCurrency,
                )}
              </p>
            </div>
            <div className="min-w-0 text-right">
              <p className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                YOUR NET
              </p>
              <p
                className={cn(
                  "mt-0.5 text-lg font-semibold tabular-nums",
                  getNetAmountColorClass(selectedGroup.userNetLedgerCents),
                )}
              >
                {formatMinorUnits(
                  selectedGroup.userNetLedgerCents,
                  selectedGroup.baseCurrency,
                  { showPlus: selectedGroup.userNetLedgerCents !== 0 },
                )}
              </p>
            </div>
          </div>

          {/* Members (N) | Rules & Invite Full-Width SegmentedControl */}
          <SegmentedControl
            id="mobile-spotlight-detail-tabs"
            variant="pill-tabs"
            fullWidth
            ariaLabel="Group detail tabs"
            options={detailTabOptions}
            value={spotlightTab}
            onChange={onSpotlightTabChange}
          />

          {/* Members Tab */}
          {spotlightTab === "members" && (
            <div className="space-y-4">
              <div className="divide-y divide-divider-soft text-xs">
                {selectedGroup.members.map((member) => {
                  const netFormatted = formatMinorUnits(
                    member.netBalanceCents,
                    selectedGroup.baseCurrency,
                    { showPlus: member.netBalanceCents !== 0 },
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
                          name={member.name}
                          userId={member.userId}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-medium text-on-surface">
                              {member.name}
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
                          getNetAmountColorClass(member.netBalanceCents),
                        )}
                      >
                        {netFormatted}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Simplified Settlements (WHO OWES WHOM) */}
              <div className="space-y-2.5 border-t border-divider-soft pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                    WHO OWES WHOM
                  </span>
                  <span className="text-xs text-outline tabular-nums">
                    {simplifiedTransfers.length === 0
                      ? "All settled"
                      : `${simplifiedTransfers.length} ${simplifiedTransfers.length === 1 ? "transfer" : "transfers"}`}
                  </span>
                </div>

                {simplifiedTransfers.length === 0 ? (
                  <p className="rounded-panel border border-hairline bg-surface-pearl px-3 py-2.5 text-center text-xs text-outline">
                    Everyone in {selectedGroup.name} is currently settled up.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {simplifiedTransfers.map((transfer) => {
                      const reminderKey = getReminderCooldownKey(
                        selectedGroup.id,
                        transfer.payer.userId,
                      );
                      const cooldown = getActiveCooldown(
                        selectedGroup.id,
                        transfer.payer.userId,
                      );
                      const isSending = Boolean(
                        sendingReminderKeys[reminderKey],
                      );
                      const isRecipient =
                        transfer.recipient.isCurrentUser ||
                        transfer.recipient.userId === currentUserId;
                      const canSettle =
                        selectedGroup.status !== "ARCHIVED" &&
                        (isRecipient ||
                          transfer.payer.isCurrentUser ||
                          transfer.payer.userId === currentUserId ||
                          (selectedGroup.currentUserRole === "ADMIN" &&
                            currentMember?.status === "ACTIVE"));
                      const canRemind =
                        selectedGroup.status !== "ARCHIVED" &&
                        currentMember?.status === "ACTIVE" &&
                        isRecipient;
                      const settleLabel =
                        isRecipient ||
                        (selectedGroup.currentUserRole === "ADMIN" &&
                          currentMember?.status === "ACTIVE")
                          ? "Mark Settled"
                          : "Pay";
                      const formattedTransferAmount = formatMinorUnits(
                        transfer.amountCents,
                        selectedGroup.baseCurrency,
                      );

                      return (
                        <div
                          key={`${transfer.payer.userId}-${transfer.recipient.userId}`}
                          className="space-y-2 rounded-panel border border-hairline bg-surface-pearl p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5 text-xs">
                              <Avatar name={transfer.payer.name} size="sm" />
                              <span className="truncate font-medium text-on-surface">
                                {transfer.payer.isCurrentUser
                                  ? "You"
                                  : transfer.payer.name}
                              </span>
                              <ArrowRight
                                className="h-3.5 w-3.5 shrink-0 text-outline"
                                aria-hidden="true"
                              />
                              <span className="truncate font-medium text-on-surface">
                                {transfer.recipient.isCurrentUser
                                  ? "You"
                                  : transfer.recipient.name}
                              </span>
                            </div>
                            <span className="shrink-0 text-xs font-semibold text-on-surface tabular-nums">
                              {formattedTransferAmount}
                            </span>
                          </div>

                          {canRemind || canSettle ? (
                            <div className="flex flex-wrap items-center justify-end gap-2">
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
                                      ? `${formatCooldownLabel(cooldown.remainingHours)} for ${transfer.payer.name}`
                                      : `Remind ${transfer.payer.name}`
                                  }
                                  onClick={() =>
                                    onSendReminder(
                                      selectedGroup,
                                      transfer.payer,
                                    )
                                  }
                                  className="h-7 px-3 text-xs"
                                >
                                  {cooldown
                                    ? formatCooldownLabel(
                                        cooldown.remainingHours,
                                      )
                                    : "Remind"}
                                </Button>
                              )}
                              {canSettle && (
                                <Button
                                  id={`mobile-transfer-settle-btn-${transfer.payer.userId}-${transfer.recipient.userId}`}
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  aria-label={`${settleLabel} ${formattedTransferAmount} from ${transfer.payer.name} to ${transfer.recipient.name}`}
                                  onClick={() =>
                                    onOpenSettlementModal(
                                      getSettlementDebtKey({
                                        groupId: selectedGroup.id,
                                        payerId: transfer.payer.userId,
                                        recipientId: transfer.recipient.userId,
                                      }),
                                    )
                                  }
                                  className="h-7 px-3 text-xs"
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
              </div>
            </div>
          )}

          {/* Rules & Invite Tab */}
          {spotlightTab === "rules" && (
            <div className="pt-1">
              <SplitRulesInviteTab
                key={`mobile-${selectedGroup.id}-${selectedGroup.defaultSplitMode}-${selectedGroup.baseCurrency}-${selectedGroup.cycleResetDay ?? selectedGroup.billingCycleAnchorDay}-${selectedGroup.autoSettleOnReset ?? true}-${selectedGroup.allowAnyMemberAddExpense ?? true}-${selectedGroup.requireReceiptOver100 ?? false}-${selectedGroup.sendCycleCloseReminders ?? true}-${selectedGroup.members.map((m) => `${m.userId}:${m.status}:${m.sharePercentage}:${m.shareUnits ?? 1}`).join(",")}`}
                group={selectedGroup}
                inviteLinkUrl={buildInvitePath(selectedGroup)}
                copiedGroupId={copiedGroupId}
                copyStatusText={copyStatusText}
                regeneratingGroupId={regeneratingGroupId}
                onCopyInviteLink={onCopyInviteLink}
                onRegenerateInviteLink={onRegenerateInviteLink}
                onArchiveGroup={onArchiveGroup}
                onLeaveGroup={onLeaveGroup}
                onRemoveMember={onRemoveMember}
                onRulesSaved={onRulesSaved}
                onNotify={onNotify}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
