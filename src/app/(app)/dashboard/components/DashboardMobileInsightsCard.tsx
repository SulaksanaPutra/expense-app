"use client";

import * as React from "react";
import Link from "next/link";
import {
  Avatar,
  Badge,
  Button,
  Card,
  SegmentedControl,
  TabPanel,
} from "@/components/ui";
import type { ToastItem } from "@/components/ui";
import { cn } from "@/utils/cn";
import type {
  ExpensesKpiSummaryResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { formatMinorUnits } from "@/utils/money";
import type { LedgerGroupSummary } from "./useDashboardLedger";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  useDashboardMobileActions,
} from "./useDashboardMobileActions";

const CATEGORY_COLORS: Record<string, string> = {
  "Groceries & Food": "#0066cc",
  Groceries: "#0066cc",
  "Housing & Utilities": "#22c55e",
  "Rent & Housing": "#22c55e",
  Utilities: "#22c55e",
  "Dining & Social": "#f59e0b",
  "Dining Out": "#f59e0b",
  Dining: "#f59e0b",
  "Food & Drink": "#f59e0b",
  "Travel & Fuel": "#8b5cf6",
  "Transit & Travel": "#8b5cf6",
  Travel: "#8b5cf6",
  Transport: "#8b5cf6",
  Entertainment: "#ec4899",
  "Supplies & Misc": "#64748b",
  "Home Goods": "#64748b",
  "Household Supplies": "#64748b",
  General: "#64748b",
};

const CATEGORY_FALLBACK_PALETTE = [
  "#0066cc",
  "#22c55e",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#64748b",
];

function getCategoryColor(category: string, index = 0): string {
  if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
  const lower = category.toLowerCase();
  if (lower.includes("grocer")) return "#0066cc";
  if (lower.includes("utilit") || lower.includes("hous") || lower.includes("rent")) {
    return "#22c55e";
  }
  if (lower.includes("dining") || lower.includes("food") || lower.includes("drink")) {
    return "#f59e0b";
  }
  if (lower.includes("travel") || lower.includes("transit") || lower.includes("fuel")) {
    return "#8b5cf6";
  }
  if (lower.includes("entertain")) return "#ec4899";
  if (lower.includes("suppl") || lower.includes("misc") || lower.includes("general")) {
    return "#64748b";
  }
  return CATEGORY_FALLBACK_PALETTE[index % CATEGORY_FALLBACK_PALETTE.length];
}

export interface DashboardMobileInsightsCardProps {
  isDesktop: boolean;
  currentUserId: string;
  scopedGroups: LedgerGroupSummary[];
  debtsByGroup: Array<{ group: LedgerGroupSummary; edges: SimplifiedDebtResource[] }>;
  kpi: ExpensesKpiSummaryResource;
  cycleLabel: string;
  cycleRangePill: string;
  initialReminderCooldowns: ReminderCooldownResource[];
  pendingSettlements?: SettlementResource[];
  onSettlementConfirmed?: (settlementId: string) => void;
  onSettlementDismissed?: (settlementId: string) => void;
  onSettleEdge: (edge: SimplifiedDebtResource) => void;
  onPushToast: (toast: Omit<ToastItem, "id">) => void;
  onRefresh: () => void;
  buildNavHref: (path: string) => string;
}

type MobileInsightTab = "peers" | "categories";

export function DashboardMobileInsightsCard({
  isDesktop,
  currentUserId,
  scopedGroups,
  debtsByGroup,
  kpi,
  cycleLabel,
  cycleRangePill,
  initialReminderCooldowns,
  pendingSettlements = [],
  onSettlementConfirmed,
  onSettlementDismissed,
  onSettleEdge,
  onPushToast,
  onRefresh,
  buildNavHref,
}: DashboardMobileInsightsCardProps) {
  const [activeTab, setActiveTab] = React.useState<MobileInsightTab>("peers");
  const cardRef = React.useRef<HTMLDivElement | null>(null);

  React.useLayoutEffect(() => {
    const categoriesTab = cardRef.current?.querySelector<HTMLElement>(
      "#mobile-insights-tab-categories",
    );
    if (!categoriesTab) return;
    if (!isDesktop) {
      categoriesTab.setAttribute("data-tour", "category-breakdown");
    } else {
      categoriesTab.removeAttribute("data-tour");
    }
  }, [isDesktop]);

  const {
    sendingReminderKeys,
    pendingActionIds,
    getActiveCooldown,
    handleSendSingleReminder,
    handlePendingSettlementAction,
  } = useDashboardMobileActions({
    isDesktop,
    currentUserId,
    initialReminderCooldowns,
    onSettlementConfirmed,
    onSettlementDismissed,
    onPushToast,
    onRefresh,
  });

  const groupById = React.useMemo(
    () => new Map(scopedGroups.map((g) => [g.id, g])),
    [scopedGroups],
  );

  const memberByGroupAndUserId = React.useMemo(() => {
    const outer = new Map<
      string,
      Map<string, LedgerGroupSummary["members"][number]>
    >();
    for (const g of scopedGroups) {
      outer.set(g.id, new Map(g.members.map((m) => [m.userId, m])));
    }
    return outer;
  }, [scopedGroups]);

  const peerRows = React.useMemo(
    () =>
      debtsByGroup.flatMap(({ group, edges }) =>
        edges.map((edge) => ({ group, edge })),
      ),
    [debtsByGroup],
  );

  const categoriesCount = kpi.categoryTotals.length;

  return (
    <Card
      ref={cardRef}
      variant="section"
      padding="sm"
      data-testid={!isDesktop ? "peer-balances-card" : undefined}
      data-tour={!isDesktop ? "peer-balances" : undefined}
      className="flex flex-col gap-3.5 bg-surface-container-lowest p-4 lg:hidden"
    >
      <SegmentedControl<MobileInsightTab>
        value={activeTab}
        onChange={setActiveTab}
        variant="pill-tabs"
        fullWidth
        ariaLabel="Dashboard insights"
        idPrefix="mobile-insights"
        className="min-w-0"
        tabClassName="min-w-0 px-2 text-xs tracking-normal sm:px-3"
        options={[
          {
            value: "peers",
            label: `Peer Balances (${peerRows.length})`,
          },
          {
            value: "categories",
            label: `Categories (${categoriesCount})`,
          },
        ]}
      />

      <TabPanel
        active={activeTab === "peers"}
        tabId="mobile-insights-tab-peers"
        className="space-y-2.5"
      >
        {pendingSettlements.length > 0 && (
          <div className="flex flex-col gap-2 rounded-panel border border-amber-200 bg-amber-50/70 p-3">
            <span className="text-xs font-semibold text-amber-900 tabular-nums">
              Pending Confirmation ({pendingSettlements.length})
            </span>
            {pendingSettlements.map((settlement) => {
              const group = groupById.get(settlement.groupId);
              const membersMap = memberByGroupAndUserId.get(settlement.groupId);
              const payerName =
                settlement.payerId === currentUserId
                  ? "You"
                  : (membersMap?.get(settlement.payerId)?.name ?? "Member");
              const recipientName =
                settlement.recipientId === currentUserId
                  ? "You"
                  : (membersMap?.get(settlement.recipientId)?.name ?? "Member");
              const isRecipient = settlement.recipientId === currentUserId;
              const isPayer = settlement.payerId === currentUserId;
              const currentMember = membersMap?.get(currentUserId);
              const isActiveAdmin =
                (group?.currentUserStatus ?? currentMember?.status) ===
                  "ACTIVE" && group?.currentUserRole === "ADMIN";
              const canConfirm = isRecipient || isActiveAdmin;
              const canDismiss = canConfirm || isPayer;
              const isBusy = Boolean(pendingActionIds[settlement.id]);
              const formattedSettlement = formatMinorUnits(
                settlement.amountCents,
                settlement.currency,
              );

              return (
                <div
                  key={settlement.id}
                  data-testid={`mobile-pending-settlement-row-${settlement.id}`}
                  className="flex flex-col gap-2 rounded-panel border border-amber-200/80 bg-canvas p-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink">
                      {payerName} → {recipientName}
                    </p>
                    <div className="mt-0.5 flex min-w-0 items-center gap-1 text-label-sm text-ink-muted-48">
                      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-ink">
                        {formattedSettlement}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="min-w-0 truncate">
                        {group?.name ?? "Split Group"}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!canConfirm && (
                      <Badge tone="warning" size="sm">
                        Awaiting confirmation
                      </Badge>
                    )}
                    {canConfirm && (
                      <Button
                        id={`mobile-pending-confirm-btn-${settlement.id}`}
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={isBusy}
                        disabled={isBusy}
                        aria-label={`Confirm ${formattedSettlement} settlement from ${payerName} to ${recipientName}`}
                        onClick={() =>
                          void handlePendingSettlementAction(
                            settlement,
                            "confirm",
                          )
                        }
                        className="h-9 px-3 text-label-sm font-semibold whitespace-nowrap"
                      >
                        Confirm
                      </Button>
                    )}
                    {canDismiss && (
                      <Button
                        id={`mobile-pending-dismiss-btn-${settlement.id}`}
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        aria-label={`${canConfirm ? "Dismiss" : "Cancel"} ${formattedSettlement} settlement from ${payerName} to ${recipientName}`}
                        onClick={() =>
                          void handlePendingSettlementAction(
                            settlement,
                            "dismiss",
                          )
                        }
                        className="h-9 px-3 text-label-sm font-medium whitespace-nowrap text-ink-muted-48"
                      >
                        {canConfirm ? "Dismiss" : "Cancel"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {scopedGroups.length === 0 ? (
          <div className="rounded-panel border border-divider-soft bg-surface-pearl p-3 text-xs text-ink-muted-48">
            Create or join a split group to track peer balances.
          </div>
        ) : peerRows.length === 0 ? (
          <div className="rounded-panel border border-divider-soft bg-surface-pearl p-3 text-xs text-ink-muted-48">
            All peer balances are settled.
          </div>
        ) : (
          peerRows.map(({ group, edge }) => {
            const isYouOwe = edge.payerId === currentUserId;
            const isOwedToYou = edge.recipientId === currentUserId;
            const member = memberByGroupAndUserId
              .get(group.id)
              ?.get(currentUserId);
            const userStatus =
              group.currentUserStatus ?? member?.status ?? null;
            const isActiveAdmin =
              userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
            const canSettle =
              group.status !== "ARCHIVED" &&
              (isYouOwe || isOwedToYou || isActiveAdmin);
            const canRemind =
              group.status !== "ARCHIVED" &&
              isOwedToYou &&
              userStatus === "ACTIVE";
            const reminderKey = getReminderCooldownKey(
              edge.groupId,
              edge.payerId,
            );
            const reminderCooldown = canRemind
              ? getActiveCooldown(edge.groupId, edge.payerId)
              : null;
            const isSendingReminder = Boolean(sendingReminderKeys[reminderKey]);

            const peerName = isYouOwe
              ? edge.recipientName
              : isOwedToYou
                ? edge.payerName
                : `${edge.payerName} → ${edge.recipientName}`;
            const avatarName = isYouOwe ? edge.recipientName : edge.payerName;
            const formattedAmount = formatMinorUnits(
              edge.amountCents,
              edge.currency,
            );
            const amountDisplay = isYouOwe
              ? `-${formattedAmount}`
              : isOwedToYou
                ? `+${formattedAmount}`
                : formattedAmount;
            const secondaryLabel = isYouOwe
              ? `You owe · ${edge.groupName}`
              : isOwedToYou
                ? `Owes you · ${edge.groupName}`
                : `Suggested · ${edge.groupName}`;

            return (
              <div
                key={`${edge.groupId}::${edge.payerId}::${edge.recipientId}`}
                data-testid={`mobile-peer-balance-row-${edge.groupId}-${edge.payerId}-${edge.recipientId}`}
                className="flex flex-col gap-2.5 rounded-panel border border-divider-soft bg-surface-pearl p-3"
              >
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <Avatar name={avatarName} size="md" />
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-xs font-semibold text-ink"
                        title={peerName}
                      >
                        {peerName}
                      </p>
                      <p className="truncate text-label-sm text-ink-muted-48">
                        {secondaryLabel}
                      </p>
                    </div>
                  </div>
                  <span
                    data-testid={`mobile-peer-balance-amount-${edge.payerId}-${edge.recipientId}`}
                    className={cn(
                      "shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums",
                      isYouOwe
                        ? "text-danger"
                        : isOwedToYou
                          ? "text-emerald-800"
                          : "text-ink",
                    )}
                  >
                    {amountDisplay}
                  </span>
                </div>

                {(canRemind || canSettle) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canRemind && (
                      <Button
                        id={`mobile-peer-remind-btn-${edge.groupId}-${edge.payerId}`}
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={isSendingReminder}
                        disabled={Boolean(reminderCooldown) || isSendingReminder}
                        aria-label={
                          reminderCooldown
                            ? `${formatCooldownLabel(reminderCooldown.remainingHours)} for ${edge.payerName}`
                            : `Remind ${edge.payerName}`
                        }
                        onClick={() =>
                          void handleSendSingleReminder(
                            edge.groupId,
                            edge.payerId,
                            edge.payerName,
                            edge.amountCents,
                          )
                        }
                        className={cn(
                          "h-9 px-3 text-label-sm font-semibold whitespace-nowrap",
                          reminderCooldown ? "text-ink-muted-48" : "text-ink-muted-80",
                        )}
                      >
                        {reminderCooldown
                          ? formatCooldownLabel(reminderCooldown.remainingHours)
                          : "Remind"}
                      </Button>
                    )}
                    {canSettle && (
                      <Button
                        id={`mobile-peer-settle-btn-${edge.groupId}-${edge.payerId}-${edge.recipientId}`}
                        type="button"
                        variant="primary"
                        size="sm"
                        aria-label={
                          isYouOwe
                            ? `Settle ${formattedAmount} owed to ${edge.recipientName}`
                            : `Record ${formattedAmount} settlement from ${edge.payerName} to ${edge.recipientName}`
                        }
                        onClick={() => onSettleEdge(edge)}
                        className="h-9 px-3 text-label-sm font-semibold whitespace-nowrap"
                      >
                        {isYouOwe ? "Settle now" : "Record"}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </TabPanel>

      <TabPanel
        active={activeTab === "categories"}
        tabId="mobile-insights-tab-categories"
        data-testid={!isDesktop ? "category-breakdown-card" : undefined}
        className="space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink-muted-48 tabular-nums">
            {formatMinorUnits(kpi.totalGroupExpensesCents, kpi.displayCurrency)}{" "}
            total
          </span>
          <Badge tone="neutral" size="sm" className="tabular-nums">
            {cycleRangePill}
          </Badge>
        </div>

        {kpi.categoryTotals.length === 0 ? (
          <div className="rounded-panel border border-divider-soft bg-surface-pearl p-3 text-xs text-ink-muted-48">
            No expenses logged in {cycleLabel} yet.
          </div>
        ) : (
          <div className="space-y-2">
            {kpi.categoryTotals.slice(0, 6).map((cat, idx) => {
              const pct =
                kpi.totalGroupExpensesCents > 0
                  ? Math.round(
                      (cat.amountCents / kpi.totalGroupExpensesCents) * 100,
                    )
                  : 0;
              const pctLabel =
                cat.amountCents > 0 &&
                kpi.totalGroupExpensesCents > 0 &&
                pct === 0
                  ? "<1%"
                  : `${pct}%`;
              const baseHref = buildNavHref("/expenses");
              const sep = baseHref.includes("?") ? "&" : "?";
              const catHref = `${baseHref}${sep}cat=${encodeURIComponent(cat.category)}`;
              const catSlug = cat.category
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-");
              const formattedCatAmount = formatMinorUnits(
                cat.amountCents,
                kpi.displayCurrency,
              );

              return (
                <Link
                  key={cat.category}
                  id={`mobile-category-link-${catSlug}`}
                  href={catHref}
                  aria-label={`View ${cat.category} expenses (${formattedCatAmount}, ${pctLabel})`}
                  className="flex items-center justify-between gap-3 rounded-panel border border-divider-soft bg-surface-pearl p-3 transition-colors hover:border-outline-variant"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: getCategoryColor(cat.category, idx),
                      }}
                    />
                    <span className="truncate text-xs font-semibold text-ink">
                      {cat.category}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                    <span className="text-xs font-semibold text-ink">
                      {formattedCatAmount}
                    </span>
                    <span className="w-9 text-right text-label-sm font-medium text-ink-muted-48">
                      {pctLabel}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </TabPanel>
    </Card>
  );
}
