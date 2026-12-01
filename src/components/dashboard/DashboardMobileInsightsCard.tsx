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
import { cn } from "@/lib/cn";
import {
  computeExpensesKpiSummary,
  type ExpenseGroupInfo,
  type ExpenseSettlementRecord,
  type SimplifiedDebtEdge,
} from "@/lib/expenses/ledger";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  REMINDER_COOLDOWN_MS,
  type ReminderCooldownInfo,
} from "@/lib/groups/reminders";
import { formatMinorUnits } from "@/lib/money";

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
  scopedGroups: ExpenseGroupInfo[];
  debtsByGroup: Array<{ group: ExpenseGroupInfo; edges: SimplifiedDebtEdge[] }>;
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  cycleLabel: string;
  cycleRangePill: string;
  initialReminderCooldowns: ReminderCooldownInfo[];
  pendingSettlements?: ExpenseSettlementRecord[];
  onSettlementConfirmed?: (settlementId: string) => void;
  onSettlementDismissed?: (settlementId: string) => void;
  onSettleEdge: (edge: SimplifiedDebtEdge) => void;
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
  const [cooldownOverrides, setCooldownOverrides] = React.useState<
    Record<string, ReminderCooldownInfo>
  >({});
  const [sendingReminderKeys, setSendingReminderKeys] = React.useState<
    Record<string, boolean>
  >({});
  const [pendingActionIds, setPendingActionIds] = React.useState<
    Record<string, boolean>
  >({});
  const [nowTickMs, setNowTickMs] = React.useState(() => Date.now());
  const sendingReminderRefs = React.useRef<Set<string>>(new Set());
  const pendingActionRefs = React.useRef<Set<string>>(new Set());

  const groupById = React.useMemo(
    () => new Map(scopedGroups.map((g) => [g.id, g])),
    [scopedGroups],
  );

  const memberByGroupAndUserId = React.useMemo(() => {
    const outer = new Map<
      string,
      Map<string, ExpenseGroupInfo["members"][number]>
    >();
    for (const g of scopedGroups) {
      outer.set(g.id, new Map(g.members.map((m) => [m.userId, m])));
    }
    return outer;
  }, [scopedGroups]);

  const cooldownMap = React.useMemo(() => {
    const map: Record<string, ReminderCooldownInfo> = {};
    for (const item of initialReminderCooldowns) {
      map[getReminderCooldownKey(item.groupId, item.debtorId)] = item;
    }
    for (const [key, item] of Object.entries(cooldownOverrides)) {
      map[key] = item;
    }
    return map;
  }, [cooldownOverrides, initialReminderCooldowns]);

  const hasActiveCooldown = React.useMemo(() => {
    const now = nowTickMs;
    return Object.values(cooldownMap).some((info) => {
      const nextAllowedMs = Date.parse(info.nextAllowedAt);
      return Number.isFinite(nextAllowedMs) && nextAllowedMs > now;
    });
  }, [cooldownMap, nowTickMs]);

  React.useEffect(() => {
    if (isDesktop || !hasActiveCooldown) return;
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [hasActiveCooldown, isDesktop]);

  const getActiveCooldown = React.useCallback(
    (groupId: string, debtorId: string): ReminderCooldownInfo | null => {
      const key = getReminderCooldownKey(groupId, debtorId);
      const info = cooldownMap[key];
      if (!info) return null;
      const nextAllowedMs = Date.parse(info.nextAllowedAt);
      if (!Number.isFinite(nextAllowedMs) || nextAllowedMs <= nowTickMs) {
        return null;
      }
      const remainingMs = nextAllowedMs - nowTickMs;
      const remainingHours = Math.max(1, Math.ceil(remainingMs / 3_600_000));
      return {
        ...info,
        remainingMs,
        remainingHours,
      };
    },
    [cooldownMap, nowTickMs],
  );

  const buildCooldownFromErrorPayload = React.useCallback(
    (
      groupId: string,
      debtorId: string,
      payload: {
        cooldown?: ReminderCooldownInfo;
        remaining_hours?: number;
        next_allowed_at?: string;
        last_sent_at?: string;
      },
    ): ReminderCooldownInfo => {
      if (payload.cooldown) return payload.cooldown;
      const remainingHours = Math.max(
        1,
        Math.trunc(payload.remaining_hours ?? 24),
      );
      const remainingMs = remainingHours * 3_600_000;
      const now = Date.now();
      return {
        groupId,
        debtorId,
        creditorId: currentUserId,
        channel: "PUSH",
        sentAt: payload.last_sent_at ?? new Date(now).toISOString(),
        nextAllowedAt:
          payload.next_allowed_at ??
          new Date(
            now + Math.min(REMINDER_COOLDOWN_MS, remainingMs),
          ).toISOString(),
        remainingMs,
        remainingHours,
      };
    },
    [currentUserId],
  );

  const handleSendSingleReminder = React.useCallback(
    async (
      groupId: string,
      debtorId: string,
      debtorName: string,
      amountCents: number,
    ) => {
      const key = getReminderCooldownKey(groupId, debtorId);
      if (sendingReminderRefs.current.has(key) || sendingReminderKeys[key]) {
        return;
      }

      sendingReminderRefs.current.add(key);
      setSendingReminderKeys((prev) => ({ ...prev, [key]: true }));
      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(groupId)}/reminders`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              debtor_id: debtorId,
              amount_cents: amountCents,
            }),
          },
        );
        const payload = (await response.json()) as {
          ok?: boolean;
          error?: string;
          channel?: "PUSH" | "EMAIL" | "SMS";
          cooldown?: ReminderCooldownInfo;
          remaining_hours?: number;
          next_allowed_at?: string;
          last_sent_at?: string;
        };

        if (response.status === 429) {
          const cooldown = buildCooldownFromErrorPayload(
            groupId,
            debtorId,
            payload,
          );
          setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
          onPushToast({
            tone: "warning",
            title: "Reminder cooldown active",
            description:
              payload.error ||
              `${debtorName}: ${formatCooldownLabel(cooldown.remainingHours)}.`,
          });
          return;
        }

        if (!response.ok || !payload.ok) {
          onPushToast({
            tone: "error",
            title: "Could not send reminder",
            description:
              payload.error || "Unable to send settlement reminder.",
          });
          return;
        }

        const cooldown =
          payload.cooldown ??
          buildCooldownFromErrorPayload(groupId, debtorId, {
            remaining_hours: 24,
          });
        setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
        setNowTickMs(Date.now());

        const viaSms = payload.channel === "SMS";
        onPushToast({
          tone: "success",
          title: viaSms ? "SMS reminder sent" : "Push reminder sent",
          description: viaSms
            ? `Dispatched SMS and in-app nudge to ${debtorName}.`
            : `Sent Push/in-app settlement reminder to ${debtorName}.`,
        });
        onRefresh();
      } catch {
        onPushToast({
          tone: "error",
          title: "Network error",
          description: "Unable to send settlement reminder right now.",
        });
      } finally {
        sendingReminderRefs.current.delete(key);
        setSendingReminderKeys((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [
      buildCooldownFromErrorPayload,
      onPushToast,
      onRefresh,
      sendingReminderKeys,
    ],
  );

  const handlePendingSettlementAction = React.useCallback(
    async (
      settlement: ExpenseSettlementRecord,
      action: "confirm" | "dismiss",
    ) => {
      if (
        pendingActionRefs.current.has(settlement.id) ||
        pendingActionIds[settlement.id]
      ) {
        return;
      }
      pendingActionRefs.current.add(settlement.id);
      setPendingActionIds((prev) => ({ ...prev, [settlement.id]: true }));
      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(settlement.groupId)}/settlements/${encodeURIComponent(settlement.id)}`,
          {
            method: action === "confirm" ? "PATCH" : "DELETE",
          },
        );
        const payload = (await response.json()) as {
          ok?: boolean;
          error?: string;
        };
        if (!response.ok || !payload.ok) {
          onPushToast({
            tone: "error",
            title:
              action === "confirm"
                ? "Could not confirm settlement"
                : "Could not dismiss settlement",
            description: payload.error || "Please try again.",
          });
          return;
        }
        if (action === "confirm") {
          onSettlementConfirmed?.(settlement.id);
          onPushToast({
            tone: "success",
            title: "Settlement confirmed",
            description: `Confirmed ${formatMinorUnits(settlement.amountCents, settlement.currency)} payment.`,
          });
        } else {
          onSettlementDismissed?.(settlement.id);
          onPushToast({
            tone: "info",
            title: "Pending settlement removed",
            description: `Dismissed ${formatMinorUnits(settlement.amountCents, settlement.currency)} pending payment.`,
          });
        }
        onRefresh();
      } catch {
        onPushToast({
          tone: "error",
          title: "Network error",
          description: "Unable to update settlement right now.",
        });
      } finally {
        pendingActionRefs.current.delete(settlement.id);
        setPendingActionIds((prev) => {
          const next = { ...prev };
          delete next[settlement.id];
          return next;
        });
      }
    },
    [
      onPushToast,
      onRefresh,
      onSettlementConfirmed,
      onSettlementDismissed,
      pendingActionIds,
    ],
  );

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
      variant="section"
      padding="sm"
      data-testid={!isDesktop ? "peer-balances-card" : undefined}
      className="flex flex-col gap-3.5 bg-surface-container-lowest p-4 lg:hidden"
    >
      <SegmentedControl<MobileInsightTab>
        value={activeTab}
        onChange={setActiveTab}
        variant="pill-tabs"
        fullWidth
        ariaLabel="Dashboard insights"
        idPrefix="mobile-insights"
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
                  className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-amber-200/80 bg-canvas p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-ink">
                      {payerName} → {recipientName}
                    </p>
                    <p className="truncate text-label-sm text-ink-muted-48 tabular-nums">
                      {formattedSettlement} · {group?.name ?? "Split Group"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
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
                        className="h-7 px-2.5 text-label-sm"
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
                        className="h-7 px-2 text-label-sm text-ink-muted-48"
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
            const subtitle = isYouOwe
              ? `You owe ${formattedAmount}`
              : isOwedToYou
                ? `Owes you ${formattedAmount}`
                : `${formattedAmount} · ${edge.groupName}`;

            return (
              <div
                key={`${edge.groupId}::${edge.payerId}::${edge.recipientId}`}
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-divider-soft bg-surface-pearl p-3"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Avatar name={avatarName} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-ink">
                      {peerName}
                    </p>
                    <p
                      className={cn(
                        "truncate text-label-sm font-medium tabular-nums",
                        isYouOwe ? "text-danger" : "text-ink-muted-48",
                      )}
                    >
                      {subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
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
                        "h-7 px-3 text-label-sm font-semibold",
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
                      className="h-7 px-3 text-label-sm font-semibold"
                    >
                      {isYouOwe ? "Settle now" : "Record"}
                    </Button>
                  )}
                </div>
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
