"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell";
import type {
  RealtimeLedgerChangeDetail,
  ShellGroupSummary,
} from "@/components/shell/types";
import {
  evaluateExpenseLockAndSettlement,
  type ExpenseBillingCycleRecord,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseOwnershipFilter,
  type ExpenseSettlementRecord,
  type ExpenseSortOption,
  type ExpenseStatusFilter,
} from "@/lib/expenses/ledger";
import type { Database, ExpenseSplitMethod } from "@/types/database";

export function parseOwnershipParam(raw: string | null): ExpenseOwnershipFilter {
  if (raw === "paid-by-me" || raw === "split-with-me") {
    return raw;
  }
  return "all";
}

export function parseStatusParam(raw: string | null): ExpenseStatusFilter {
  if (raw === "settled" || raw === "pending") {
    return raw;
  }
  return "all";
}

export function parseSortParam(raw: string | null): ExpenseSortOption {
  if (
    raw === "date-desc" ||
    raw === "date-asc" ||
    raw === "amount-desc" ||
    raw === "amount-asc" ||
    raw === "share-desc"
  ) {
    return raw;
  }
  return "date-desc";
}

export function parsePageParam(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export function mapDbExpenseToLedgerRecord(
  row: {
    id: string;
    group_id: string;
    created_by: string;
    paid_by: string;
    description: string;
    category: string;
    expense_date: string;
    amount_cents: number;
    currency: string;
    split_method: ExpenseSplitMethod;
    split_breakdown: Array<{
      user_id: string;
      share_cents: number;
      percentage?: number;
      shares?: number;
    }>;
    receipt_url: string | null;
    adjustment_for_expense_id: string | null;
    is_locked: boolean;
  },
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

export function useExpensesFilters() {
  const router = useRouter();
  const pathname = usePathname() || "/expenses";
  const searchParams = useSearchParams();

  const searchKey = searchParams.toString();
  const urlQ = searchParams.get("q") ?? "";
  const urlOwnership = parseOwnershipParam(
    searchParams.get("ownership") ?? searchParams.get("tab"),
  );
  const urlStatus = parseStatusParam(searchParams.get("status"));
  const urlCat = searchParams.get("cat") ?? "all";
  const urlSort = parseSortParam(searchParams.get("sort"));
  const urlPage = parsePageParam(searchParams.get("page"));

  const [optimisticFilters, setOptimisticFilters] = React.useState<{
    forSearchKey: string;
    q?: string;
    ownership?: ExpenseOwnershipFilter;
    status?: ExpenseStatusFilter;
    cat?: string;
    sort?: ExpenseSortOption;
    page?: number;
  }>({ forSearchKey: searchKey });

  const isOptimistic = optimisticFilters.forSearchKey === searchKey;
  const searchQuery =
    isOptimistic && optimisticFilters.q !== undefined
      ? optimisticFilters.q
      : urlQ;
  const ownershipFilter =
    isOptimistic && optimisticFilters.ownership !== undefined
      ? optimisticFilters.ownership
      : urlOwnership;
  const statusFilter =
    isOptimistic && optimisticFilters.status !== undefined
      ? optimisticFilters.status
      : urlStatus;
  const selectedCategory =
    isOptimistic && optimisticFilters.cat !== undefined
      ? optimisticFilters.cat
      : urlCat;
  const sortBy =
    isOptimistic && optimisticFilters.sort !== undefined
      ? optimisticFilters.sort
      : urlSort;
  const currentPage =
    isOptimistic && optimisticFilters.page !== undefined
      ? optimisticFilters.page
      : urlPage;

  const filterTransitionKey = `${selectedCategory}|${ownershipFilter}|${statusFilter}|${sortBy}|${currentPage}`;

  const syncQueryParams = React.useCallback(
    (updates: {
      q?: string;
      ownership?: ExpenseOwnershipFilter;
      status?: ExpenseStatusFilter;
      cat?: string;
      sort?: ExpenseSortOption;
      page?: number;
    }) => {
      setOptimisticFilters((prev) => ({
        ...(prev.forSearchKey === searchKey ? prev : {}),
        forSearchKey: searchKey,
        ...updates,
      }));

      const baseSearch =
        typeof window !== "undefined"
          ? window.location.search
          : searchParams.toString();
      const nextParams = new URLSearchParams(baseSearch);
      nextParams.delete("tab");

      if (updates.q !== undefined) {
        const trimmed = updates.q.trim();
        if (trimmed) nextParams.set("q", trimmed);
        else nextParams.delete("q");
      }
      if (updates.ownership !== undefined) {
        if (updates.ownership !== "all") {
          nextParams.set("ownership", updates.ownership);
        } else {
          nextParams.delete("ownership");
        }
      }
      if (updates.status !== undefined) {
        if (updates.status !== "all") {
          nextParams.set("status", updates.status);
        } else {
          nextParams.delete("status");
        }
      }
      if (updates.cat !== undefined) {
        if (updates.cat && updates.cat !== "all") {
          nextParams.set("cat", updates.cat);
        } else {
          nextParams.delete("cat");
        }
      }
      if (updates.sort !== undefined) {
        if (updates.sort !== "date-desc") {
          nextParams.set("sort", updates.sort);
        } else {
          nextParams.delete("sort");
        }
      }
      if (updates.page !== undefined) {
        if (updates.page > 1) {
          nextParams.set("page", String(updates.page));
        } else {
          nextParams.delete("page");
        }
      }

      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchKey, searchParams],
  );

  return {
    searchQuery,
    ownershipFilter,
    statusFilter,
    selectedCategory,
    sortBy,
    currentPage,
    filterTransitionKey,
    syncQueryParams,
  };
}

export function useExpensesLedgerState(params: {
  initialGroups: ExpenseGroupInfo[];
  shellGroups?: ShellGroupSummary[];
  initialExpenses: ExpenseLedgerRecord[];
  initialSettlements: ExpenseSettlementRecord[];
  initialBillingCycles: ExpenseBillingCycleRecord[];
  currentUserId: string;
}) {
  const {
    initialGroups,
    shellGroups,
    initialExpenses,
    initialSettlements,
    initialBillingCycles,
    currentUserId,
  } = params;

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseLedgerRecord[]>(
    [],
  );
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseLedgerRecord>
  >({});
  const [deletedExpenseIds, setDeletedExpenseIds] = React.useState<string[]>([]);
  const [highlightedExpenseId, setHighlightedExpenseId] = React.useState<
    string | null
  >(null);
  const highlightTimerRef = React.useRef<number | null>(null);
  const initialExpenseIdsRef = React.useRef<Set<string>>(
    new Set(initialExpenses.map((e) => e.id)),
  );
  React.useEffect(() => {
    initialExpenseIdsRef.current = new Set(initialExpenses.map((e) => e.id));
  }, [initialExpenses]);

  const mergedGroups = React.useMemo<ExpenseGroupInfo[]>(() => {
    if (!shellGroups || shellGroups.length === 0) return initialGroups;
    const byId = new Map<string, ExpenseGroupInfo>();
    for (const g of initialGroups) {
      byId.set(g.id, g);
    }
    for (const sg of shellGroups) {
      if (!byId.has(sg.id)) {
        byId.set(sg.id, {
          id: sg.id,
          name: sg.name,
          slug: sg.slug ?? sg.id,
          status: sg.status,
          baseCurrency: sg.baseCurrency,
          defaultSplitMode: sg.defaultSplitMode ?? "EQUAL",
          simplifyDebts: sg.simplifyDebts ?? true,
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          cycleResetDay: 1,
          autoSettleOnReset: true,
          currentUserRole: sg.currentUserRole ?? null,
          currentUserStatus: sg.currentUserStatus ?? null,
          members: sg.members.map((m) => ({
            userId: m.id,
            name: m.name,
            status: "ACTIVE",
            instantSettlementTag: null,
          })),
        });
      }
    }
    return Array.from(byId.values());
  }, [initialGroups, shellGroups]);

  const triggerExpenseHighlight = React.useCallback((expenseId: string) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedExpenseId(expenseId);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedExpenseId((curr) => (curr === expenseId ? null : curr));
      highlightTimerRef.current = null;
    }, 950);
  }, []);

  React.useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const [addedSettlements, setAddedSettlements] = React.useState<
    ExpenseSettlementRecord[]
  >([]);
  const [addedBillingCycles, setAddedBillingCycles] = React.useState<
    ExpenseBillingCycleRecord[]
  >([]);

  const settlements = React.useMemo(() => {
    const byId = new Map<string, ExpenseSettlementRecord>();
    for (const item of addedSettlements) byId.set(item.id, item);
    for (const item of initialSettlements) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    return Array.from(byId.values());
  }, [addedSettlements, initialSettlements]);

  const billingCycles = React.useMemo(() => {
    const byId = new Map<string, ExpenseBillingCycleRecord>();
    for (const bc of addedBillingCycles) byId.set(bc.id, bc);
    for (const bc of initialBillingCycles) {
      if (!byId.has(bc.id)) byId.set(bc.id, bc);
    }
    return Array.from(byId.values());
  }, [addedBillingCycles, initialBillingCycles]);

  const expenses = React.useMemo(() => {
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseLedgerRecord>();
    for (const item of addedExpenses) {
      if (!deletedSet.has(item.id)) byId.set(item.id, item);
    }
    for (const item of initialExpenses) {
      if (!deletedSet.has(item.id) && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values()).map((rawItem) => {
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
        billingCycles,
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
    });
  }, [
    addedExpenses,
    billingCycles,
    currentUserId,
    deletedExpenseIds,
    editedExpenses,
    initialExpenses,
    settlements,
  ]);

  // Listen to global expense-created event from TopBar AddEditExpenseModal
  React.useEffect(() => {
    const handleCreated = (event: Event) => {
      const custom = event as CustomEvent<
        Database["public"]["Tables"]["expenses"]["Row"]
      >;
      const created = custom.detail;
      if (!created || !created.id) return;
      const newRecord = mapDbExpenseToLedgerRecord(created, mergedGroups);
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === newRecord.id) ? prev : [newRecord, ...prev],
      );
      triggerExpenseHighlight(newRecord.id);
    };
    window.addEventListener("ledgersplit:expense-created", handleCreated);
    return () =>
      window.removeEventListener("ledgersplit:expense-created", handleCreated);
  }, [mergedGroups, triggerExpenseHighlight]);

  React.useEffect(() => {
    const handleRealtimeChange = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeLedgerChangeDetail>).detail;
      if (!detail || detail.table !== "expenses") return;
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
    };

    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, handleRealtimeChange);
    return () =>
      window.removeEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
  }, []);

  return {
    expenses,
    settlements,
    billingCycles,
    highlightedExpenseId,
    triggerExpenseHighlight,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
    setAddedSettlements,
    setAddedBillingCycles,
  };
}
