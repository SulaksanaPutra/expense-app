"use client";

import * as React from "react";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell";
import type { RealtimeLedgerChangeDetail } from "@/components/shell/types";
import { ALL_GROUPS_VALUE } from "@/components/shell/url-state";
import {
  evaluateExpenseLockAndSettlement,
  getBillingCycleDateRange,
  type ExpenseBillingCycleRecord,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseSettlementRecord,
} from "@/lib/expenses/ledger";
import type {
  Database,
  ExpenseSplitMethod,
  SplitBreakdownItem,
} from "@/types/database";

export interface DashboardExpenseItem {
  id: string;
  groupId: string;
  groupName: string;
  groupBaseCurrency: string;
  groupBillingAnchorDay: number;
  paidBy: string;
  payerName: string;
  description: string;
  category: string;
  expenseDate: string;
  amountCents: number;
  currency: string;
  originalAmountCents: number | null;
  originalCurrency: string | null;
  splitMethod: ExpenseSplitMethod;
  splitBreakdown: SplitBreakdownItem[];
  receiptUrl?: string | null;
  createdBy?: string;
  exchangeRate?: number | null;
  exchangeRateSource?: "API" | "MANUAL_OVERRIDE" | null;
  isRecurringGenerated?: boolean;
  recurringRuleId?: string | null;
  adjustmentForExpenseId?: string | null;
  isLocked?: boolean;
  isCycleClosed?: boolean;
  isSettledByWatermark?: boolean;
  isSettledForUser?: boolean;
}

export function formatShortCycleLabel(cycleSlug: string): string {
  const [yStr, mStr] = cycleSlug.split("-");
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx)) {
    return cycleSlug;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIdx, 1)));
}

export function formatCycleRangePill(cycleSlug: string, anchorDay = 1): string {
  const { periodStart, periodEnd } = getBillingCycleDateRange(cycleSlug, anchorDay);
  const start = new Date(`${periodStart}T00:00:00.000Z`);
  const end = new Date(`${periodEnd}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `Cycle: ${formatShortCycleLabel(cycleSlug)}`;
  }
  const monthFmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  const startMonth = monthFmt.format(start);
  const endMonth = monthFmt.format(end);
  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();
  if (startMonth === endMonth) {
    return `Cycle: ${startMonth} ${startDay}-${endDay}`;
  }
  return `Cycle: ${startMonth} ${startDay}-${endMonth} ${endDay}`;
}

export function toLedgerRecord(
  exp: DashboardExpenseItem | ExpenseLedgerRecord,
): ExpenseLedgerRecord {
  return {
    id: exp.id,
    groupId: exp.groupId,
    groupName: exp.groupName,
    groupBaseCurrency: exp.groupBaseCurrency,
    groupBillingAnchorDay: exp.groupBillingAnchorDay,
    createdBy: exp.createdBy ?? exp.paidBy,
    paidBy: exp.paidBy,
    payerName: exp.payerName,
    description: exp.description,
    category: exp.category,
    expenseDate: exp.expenseDate,
    amountCents: exp.amountCents,
    currency: exp.currency,
    originalAmountCents: exp.originalAmountCents,
    originalCurrency: exp.originalCurrency,
    exchangeRate: exp.exchangeRate ?? null,
    exchangeRateSource: exp.exchangeRateSource ?? null,
    splitMethod: exp.splitMethod,
    splitBreakdown: exp.splitBreakdown,
    receiptUrl: exp.receiptUrl ?? null,
    isRecurringGenerated: exp.isRecurringGenerated ?? false,
    recurringRuleId: exp.recurringRuleId ?? null,
    adjustmentForExpenseId: exp.adjustmentForExpenseId ?? null,
    isLocked: exp.isLocked ?? false,
    isCycleClosed: exp.isCycleClosed ?? false,
    isSettledByWatermark: exp.isSettledByWatermark ?? false,
    isSettledForUser: exp.isSettledForUser ?? false,
  };
}

export function mapDbExpenseToLedgerRecord(
  row: Database["public"]["Tables"]["expenses"]["Row"],
  groups: ExpenseGroupInfo[],
  lockFlags?: {
    isLocked: boolean;
    isCycleClosed: boolean;
    isSettledByWatermark: boolean;
    isSettledForUser: boolean;
  },
): ExpenseLedgerRecord {
  const group = groups.find((g) => g.id === row.group_id);
  const payer = group?.members.find((m) => m.userId === row.paid_by);
  const breakdown = Array.isArray(row.split_breakdown)
    ? row.split_breakdown
    : [];
  return {
    id: row.id,
    groupId: row.group_id,
    groupName: group?.name ?? "Split Group",
    groupBaseCurrency: group?.baseCurrency ?? row.currency,
    groupBillingAnchorDay: group?.billingCycleAnchorDay ?? 1,
    createdBy: row.created_by,
    paidBy: row.paid_by,
    payerName: payer?.name ?? "Member",
    description: row.description,
    category: row.category,
    expenseDate: row.expense_date,
    amountCents: Number(row.amount_cents),
    currency: row.currency,
    originalAmountCents: null,
    originalCurrency: null,
    exchangeRate: null,
    exchangeRateSource: null,
    splitMethod: row.split_method,
    splitBreakdown: breakdown,
    receiptUrl: row.receipt_url ?? null,
    isRecurringGenerated: false,
    recurringRuleId: null,
    adjustmentForExpenseId: row.adjustment_for_expense_id ?? null,
    isLocked: lockFlags ? lockFlags.isLocked : Boolean(row.is_locked),
    isCycleClosed: lockFlags ? lockFlags.isCycleClosed : false,
    isSettledByWatermark: lockFlags ? lockFlags.isSettledByWatermark : false,
    isSettledForUser: lockFlags ? lockFlags.isSettledForUser : false,
  };
}

export function useDashboardFxRates(
  activeGroupId: string,
  effectiveDisplayCurrency: string,
  effectiveGroups: ExpenseGroupInfo[],
) {
  const [liveFxRatesByTarget, setLiveFxRatesByTarget] = React.useState<
    Record<string, Record<string, number>>
  >({});

  const foreignCurrenciesKey = React.useMemo(() => {
    if (activeGroupId !== ALL_GROUPS_VALUE) return "";
    const foreign = Array.from(
      new Set(
        effectiveGroups
          .map((g) => (g.baseCurrency || "USD").trim().toUpperCase())
          .filter((code) => code !== effectiveDisplayCurrency),
      ),
    ).sort();
    return foreign.join(",");
  }, [activeGroupId, effectiveDisplayCurrency, effectiveGroups]);

  React.useEffect(() => {
    if (!foreignCurrenciesKey) {
      return;
    }
    const currenciesToFetch = foreignCurrenciesKey.split(",").filter(Boolean);
    const controller = new AbortController();

    void (async () => {
      const nextRates: Record<string, number> = {};
      await Promise.all(
        currenciesToFetch.map(async (fromCurrency) => {
          try {
            const res = await fetch(
              `/api/fx?from=${encodeURIComponent(fromCurrency)}&to=${encodeURIComponent(effectiveDisplayCurrency)}`,
              { signal: controller.signal },
            );
            if (!res.ok) return;
            const payload = (await res.json()) as {
              ok?: boolean;
              rate?: number;
            };
            if (
              payload.ok &&
              typeof payload.rate === "number" &&
              Number.isFinite(payload.rate) &&
              payload.rate > 0
            ) {
              nextRates[fromCurrency] = payload.rate;
            }
          } catch {
            // Deterministic fallback rates in lib/money remain active when offline or aborted.
          }
        }),
      );
      if (!controller.signal.aborted && Object.keys(nextRates).length > 0) {
        setLiveFxRatesByTarget((prev) => ({
          ...prev,
          [effectiveDisplayCurrency]: {
            ...prev[effectiveDisplayCurrency],
            ...nextRates,
          },
        }));
      }
    })();

    return () => {
      controller.abort();
    };
  }, [effectiveDisplayCurrency, foreignCurrenciesKey]);

  return foreignCurrenciesKey
    ? liveFxRatesByTarget[effectiveDisplayCurrency]
    : undefined;
}

export function useDashboardLedgerState(params: {
  initialExpenses: Array<DashboardExpenseItem | ExpenseLedgerRecord>;
  initialBillingCycles: ExpenseBillingCycleRecord[];
  effectiveGroups: ExpenseGroupInfo[];
  settlements: ExpenseSettlementRecord[];
  currentUserId: string;
}) {
  const {
    initialExpenses,
    initialBillingCycles,
    effectiveGroups,
    settlements,
    currentUserId,
  } = params;

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseLedgerRecord[]>(
    [],
  );
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseLedgerRecord>
  >({});
  const [deletedExpenseIds, setDeletedExpenseIds] = React.useState<string[]>([]);
  const initialExpenseIdsRef = React.useRef<Set<string>>(
    new Set(initialExpenses.map((e) => e.id)),
  );
  React.useEffect(() => {
    initialExpenseIdsRef.current = new Set(initialExpenses.map((e) => e.id));
  }, [initialExpenses]);

  const ledgerExpenses = React.useMemo(() => {
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseLedgerRecord>();
    for (const item of addedExpenses) {
      if (!deletedSet.has(item.id)) byId.set(item.id, item);
    }
    for (const item of initialExpenses) {
      const normalized = toLedgerRecord(item);
      if (!deletedSet.has(normalized.id) && !byId.has(normalized.id)) {
        byId.set(normalized.id, normalized);
      }
    }
    return Array.from(byId.values())
      .map((rawItem) => {
        const item =
          rawItem.id in editedExpenses ? editedExpenses[rawItem.id] : rawItem;
        const lockEval = evaluateExpenseLockAndSettlement({
          expense: {
            id: item.id,
            groupId: item.groupId,
            paidBy: item.paidBy,
            expenseDate: item.expenseDate,
            isLocked: item.isLocked,
            splitBreakdown: item.splitBreakdown,
          },
          currentUserId,
          billingCycles: initialBillingCycles,
          settlements,
        });
        if (
          lockEval.isLocked === item.isLocked &&
          lockEval.isCycleClosed === item.isCycleClosed &&
          lockEval.isSettledByWatermark === item.isSettledByWatermark &&
          lockEval.isSettledForUser === item.isSettledForUser
        ) {
          return item;
        }
        return {
          ...item,
          isLocked: lockEval.isLocked,
          isCycleClosed: lockEval.isCycleClosed,
          isSettledByWatermark: lockEval.isSettledByWatermark,
          isSettledForUser: lockEval.isSettledForUser,
        };
      })
      .sort(
        (a, b) =>
          Date.parse(b.expenseDate) - Date.parse(a.expenseDate) ||
          b.id.localeCompare(a.id),
      );
  }, [
    addedExpenses,
    currentUserId,
    deletedExpenseIds,
    editedExpenses,
    initialBillingCycles,
    initialExpenses,
    settlements,
  ]);

  React.useEffect(() => {
    const handleCreated = (event: Event) => {
      const custom = event as CustomEvent<
        Database["public"]["Tables"]["expenses"]["Row"]
      >;
      const created = custom.detail;
      if (!created || !created.id) return;
      const newRecord = mapDbExpenseToLedgerRecord(created, effectiveGroups);
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === newRecord.id)
          ? prev
          : [newRecord, ...prev],
      );
    };
    window.addEventListener("ledgersplit:expense-created", handleCreated);
    return () =>
      window.removeEventListener("ledgersplit:expense-created", handleCreated);
  }, [effectiveGroups]);

  React.useEffect(() => {
    const handleRealtimeChange = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeLedgerChangeDetail>).detail;
      if (!detail) return;
      if (detail.table === "expenses") {
        const expId =
          (typeof detail.newRow?.id === "string" && detail.newRow.id) ||
          (typeof detail.oldRow?.id === "string" && detail.oldRow.id) ||
          null;
        if (!expId) return;
        const isSoftDeleted =
          detail.eventType === "DELETE" ||
          (detail.newRow?.deleted_at !== undefined &&
            detail.newRow?.deleted_at !== null);
        if (isSoftDeleted) {
          setDeletedExpenseIds((prev) =>
            prev.includes(expId) ? prev : [...prev, expId],
          );
          setAddedExpenses((prev) => prev.filter((item) => item.id !== expId));
          setEditedExpenses((prev) => {
            if (!(expId in prev)) return prev;
            const next = { ...prev };
            delete next[expId];
            return next;
          });
        } else if (detail.eventType === "UPDATE") {
          setEditedExpenses((prev) => {
            if (!(expId in prev)) return prev;
            const next = { ...prev };
            delete next[expId];
            return next;
          });
          if (initialExpenseIdsRef.current.has(expId)) {
            setAddedExpenses((prev) => prev.filter((item) => item.id !== expId));
          }
        }
      }
    };

    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, handleRealtimeChange);
    return () =>
      window.removeEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
  }, []);

  return {
    ledgerExpenses,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
  };
}

export { useIsDesktop } from "@/components/shell";
