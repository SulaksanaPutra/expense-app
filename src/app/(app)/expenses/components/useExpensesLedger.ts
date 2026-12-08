"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell";
import type {
  RealtimeLedgerChangeDetail,
  ShellGroupSummary,
} from "@/components/shell/types";
import {
  billingCycleResourceToRecord,
  createEmptyKpiSummary,
  expenseResourceToLedgerRecord,
  settlementResourceToRecord,
  simplifiedDebtResourceToEdge,
  toLedgerRecord,
} from "@/utils/expense-ledger";
import type { PaginationMeta } from "@/dto/common";
import type {
  BillingCycleResource,
  CategoryBreakdownResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  PeerBalanceResource,
  SettlementResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import type {
  ExpenseBillingCycleRecord,
  ExpenseGroupInfo,
  ExpenseLedgerRecord,
  ExpenseOwnershipFilter,
  ExpenseSettlementRecord,
  ExpenseSortOption,
  ExpenseStatusFilter,
  SimplifiedDebtEdge,
} from "@/utils/expense-ledger";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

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

export function parseCategoryParam(raw: string | null): string {
  if (!raw) return "all";
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .trim()
    .slice(0, 64)
    .trim();
  if (!cleaned || cleaned.toLowerCase() === "all") {
    return "all";
  }
  return cleaned;
}

interface ExpensesFilterState {
  q: string;
  ownership: ExpenseOwnershipFilter;
  status: ExpenseStatusFilter;
  cat: string;
  sort: ExpenseSortOption;
  page: number;
}

function parseFiltersFromSearchParams(
  params: Pick<URLSearchParams, "get">,
): ExpensesFilterState {
  return {
    q: params.get("q") ?? "",
    ownership: parseOwnershipParam(params.get("ownership") ?? params.get("tab")),
    status: parseStatusParam(params.get("status")),
    cat: parseCategoryParam(params.get("cat")),
    sort: parseSortParam(params.get("sort")),
    page: parsePageParam(params.get("page")),
  };
}

export function useExpensesFilters() {
  const pathname = usePathname() || "/expenses";
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();

  const [filterOverride, setFilterOverride] = React.useState<{
    forSearchKey: string;
    filters: ExpensesFilterState;
  } | null>(null);
  const hasSyncedUrlRef = React.useRef(false);

  React.useEffect(() => {
    hasSyncedUrlRef.current = false;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setFilterOverride((prev) =>
          prev && prev.forSearchKey !== searchKey ? null : prev,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [searchKey]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      hasSyncedUrlRef.current = true;
      const urlParams = new URLSearchParams(window.location.search);
      setFilterOverride({
        forSearchKey: searchKey,
        filters: parseFiltersFromSearchParams(urlParams),
      });
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [searchKey]);

  const filters = React.useMemo(
    () =>
      filterOverride && filterOverride.forSearchKey === searchKey
        ? filterOverride.filters
        : parseFiltersFromSearchParams(searchParams),
    [filterOverride, searchKey, searchParams],
  );

  const filterTransitionKey = `${filters.cat}|${filters.ownership}|${filters.status}|${filters.sort}|${filters.page}`;

  const syncQueryParams = React.useCallback(
    (updates: {
      q?: string;
      ownership?: ExpenseOwnershipFilter;
      status?: ExpenseStatusFilter;
      cat?: string;
      sort?: ExpenseSortOption;
      page?: number;
    }) => {
      const baseSearch =
        typeof window !== "undefined" &&
        (hasSyncedUrlRef.current || window.location.search.length > 0)
          ? window.location.search
          : searchParams.toString();
      const nextParams = new URLSearchParams(baseSearch);
      nextParams.delete("tab");

      const nextStatePatch: Partial<ExpensesFilterState> = {};

      if (updates.q !== undefined) {
        const trimmed = updates.q.trim();
        if (trimmed) {
          nextParams.set("q", trimmed);
          nextStatePatch.q = updates.q;
        } else {
          nextParams.delete("q");
          nextStatePatch.q = "";
        }
      }
      if (updates.ownership !== undefined) {
        const normalizedOwnership = parseOwnershipParam(updates.ownership);
        nextStatePatch.ownership = normalizedOwnership;
        if (normalizedOwnership !== "all") {
          nextParams.set("ownership", normalizedOwnership);
        } else {
          nextParams.delete("ownership");
        }
      }
      if (updates.status !== undefined) {
        const normalizedStatus = parseStatusParam(updates.status);
        nextStatePatch.status = normalizedStatus;
        if (normalizedStatus !== "all") {
          nextParams.set("status", normalizedStatus);
        } else {
          nextParams.delete("status");
        }
      }
      if (updates.cat !== undefined) {
        const normalizedCat = parseCategoryParam(updates.cat);
        nextStatePatch.cat = normalizedCat;
        if (normalizedCat !== "all") {
          nextParams.set("cat", normalizedCat);
        } else {
          nextParams.delete("cat");
        }
      }
      if (updates.sort !== undefined) {
        const normalizedSort = parseSortParam(updates.sort);
        nextStatePatch.sort = normalizedSort;
        if (normalizedSort !== "date-desc") {
          nextParams.set("sort", normalizedSort);
        } else {
          nextParams.delete("sort");
        }
      }
      if (updates.page !== undefined) {
        const normalizedPage =
          Number.isFinite(updates.page) && updates.page >= 1
            ? Math.trunc(updates.page)
            : 1;
        nextStatePatch.page = normalizedPage;
        if (normalizedPage > 1) {
          nextParams.set("page", String(normalizedPage));
        } else {
          nextParams.delete("page");
        }
      }

      setFilterOverride((prev) => {
        const current =
          prev && prev.forSearchKey === searchKey
            ? prev.filters
            : parseFiltersFromSearchParams(searchParams);
        return {
          forSearchKey: searchKey,
          filters: { ...current, ...nextStatePatch },
        };
      });

      const qs = nextParams.toString();
      const nextUrl = qs ? `${pathname}?${qs}` : pathname;
      if (typeof window !== "undefined") {
        hasSyncedUrlRef.current = true;
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (nextUrl !== currentUrl) {
          const isDiscreteFilterChange =
            updates.cat !== undefined ||
            updates.ownership !== undefined ||
            updates.status !== undefined;
          if (isDiscreteFilterChange) {
            window.history.pushState(null, "", nextUrl);
          } else {
            window.history.replaceState(null, "", nextUrl);
          }
        }
      }
    },
    [pathname, searchKey, searchParams],
  );

  return {
    searchQuery: filters.q,
    ownershipFilter: filters.ownership,
    statusFilter: filters.status,
    selectedCategory: filters.cat,
    sortBy: filters.sort,
    currentPage: filters.page,
    filterTransitionKey,
    syncQueryParams,
  };
}

interface ExpensesBffMeta {
  summary: ExpensesKpiSummaryResource;
  categoryBreakdown: CategoryBreakdownResource[];
  peerBalances: PeerBalanceResource[];
  simplifiedDebts: SimplifiedDebtResource[];
  settlements: SettlementResource[];
  billingCycles: BillingCycleResource[];
  pagination?: PaginationMeta;
}

export function useExpensesLedgerState(params: {
  initialGroups: ExpenseGroupInfo[];
  shellGroups?: ShellGroupSummary[];
  initialExpenses: Array<ExpenseLedgerRecord | ExpenseResource>;
  initialSettlements: ExpenseSettlementRecord[];
  initialBillingCycles: ExpenseBillingCycleRecord[];
  initialSummary?: ExpensesKpiSummaryResource;
  initialSimplifiedDebts?: SimplifiedDebtResource[];
  initialPagination?: PaginationMeta;
  activeGroupId: string;
  cycle: string;
  searchQuery: string;
  ownershipFilter: ExpenseOwnershipFilter;
  statusFilter: ExpenseStatusFilter;
  selectedCategory: string;
  sortBy: ExpenseSortOption;
  currentPage: number;
  pageSize: number;
  effectiveUserBaseCurrency: string;
}) {
  const {
    initialGroups,
    shellGroups,
    initialExpenses,
    initialSettlements,
    initialBillingCycles,
    initialSummary,
    initialSimplifiedDebts,
    initialPagination,
    activeGroupId,
    cycle,
    searchQuery,
    ownershipFilter,
    statusFilter,
    selectedCategory,
    sortBy,
    currentPage,
    pageSize,
    effectiveUserBaseCurrency,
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

  const [serverExpenses, setServerExpenses] = React.useState<
    ExpenseResource[] | null
  >(null);
  const [serverMeta, setServerMeta] = React.useState<ExpensesBffMeta | null>(
    null,
  );
  const [refreshTick, setRefreshTick] = React.useState(0);

  const refreshLedger = React.useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({
      group: activeGroupId || ALL_GROUPS_VALUE,
      cycle,
      page: String(currentPage),
      pageSize: String(pageSize),
    });
    if (selectedCategory && selectedCategory !== "all") {
      qs.set("cat", selectedCategory);
    }
    if (ownershipFilter !== "all") {
      qs.set("ownership", ownershipFilter);
    }
    if (statusFilter !== "all") {
      qs.set("status", statusFilter);
    }
    if (searchQuery.trim()) {
      qs.set("q", searchQuery.trim());
    }
    if (sortBy !== "date-desc") {
      qs.set("sort", sortBy);
    }

    void (async () => {
      try {
        const res = await fetch(`/api/expenses?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = (await res.json().catch(() => null)) as {
          data?: ExpenseResource[];
          meta?: ExpensesBffMeta;
        } | null;
        if (controller.signal.aborted || !payload?.data) return;
        setServerExpenses(payload.data);
        if (payload.meta) {
          setServerMeta(payload.meta);
        }
      } catch {
        // Keep SSR fallback when offline or in unit tests without fetch mock
      }
    })();

    return () => {
      controller.abort();
    };
  }, [
    activeGroupId,
    currentPage,
    cycle,
    ownershipFilter,
    pageSize,
    refreshTick,
    searchQuery,
    selectedCategory,
    sortBy,
    statusFilter,
  ]);

  // Keep mergedGroups reference for shell group awareness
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
    const base = serverMeta?.settlements
      ? serverMeta.settlements.map(settlementResourceToRecord)
      : initialSettlements;
    const byId = new Map<string, ExpenseSettlementRecord>();
    for (const item of addedSettlements) byId.set(item.id, item);
    for (const item of base) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    return Array.from(byId.values());
  }, [addedSettlements, initialSettlements, serverMeta]);

  const billingCycles = React.useMemo(() => {
    const base = serverMeta?.billingCycles
      ? serverMeta.billingCycles.map(billingCycleResourceToRecord)
      : initialBillingCycles;
    const byId = new Map<string, ExpenseBillingCycleRecord>();
    for (const bc of addedBillingCycles) byId.set(bc.id, bc);
    for (const bc of base) {
      if (!byId.has(bc.id)) byId.set(bc.id, bc);
    }
    return Array.from(byId.values());
  }, [addedBillingCycles, initialBillingCycles, serverMeta]);

  const expenses = React.useMemo(() => {
    const baseSource = serverExpenses ?? initialExpenses;
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseLedgerRecord>();
    for (const item of addedExpenses) {
      if (!deletedSet.has(item.id)) byId.set(item.id, item);
    }
    for (const rawItem of baseSource) {
      const normalized = toLedgerRecord(rawItem);
      if (!deletedSet.has(normalized.id) && !byId.has(normalized.id)) {
        byId.set(normalized.id, normalized);
      }
    }
    return Array.from(byId.values()).map((rawItem) =>
      rawItem.id in editedExpenses ? editedExpenses[rawItem.id] : rawItem,
    );
  }, [
    addedExpenses,
    deletedExpenseIds,
    editedExpenses,
    initialExpenses,
    serverExpenses,
  ]);

  const kpi = React.useMemo<ExpensesKpiSummaryResource>(() => {
    if (serverMeta?.summary) {
      return serverMeta.summary;
    }
    if (initialSummary) {
      return initialSummary;
    }
    return createEmptyKpiSummary(effectiveUserBaseCurrency, cycle);
  }, [cycle, effectiveUserBaseCurrency, initialSummary, serverMeta]);

  const simplifiedDebts = React.useMemo<SimplifiedDebtEdge[]>(() => {
    const source =
      serverMeta?.simplifiedDebts ?? initialSimplifiedDebts ?? [];
    return source.map(simplifiedDebtResourceToEdge);
  }, [initialSimplifiedDebts, serverMeta]);

  const pagination = React.useMemo<PaginationMeta | null>(() => {
    if (serverMeta?.pagination) return serverMeta.pagination;
    if (initialPagination) return initialPagination;
    return null;
  }, [initialPagination, serverMeta]);

  // Listen to global expense-created event from TopBar AddEditExpenseModal
  React.useEffect(() => {
    const handleCreated = (event: Event) => {
      const custom = event as CustomEvent<ExpenseResource>;
      const created = custom.detail;
      if (!created || !created.id) return;
      const newRecord = expenseResourceToLedgerRecord(created);
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === newRecord.id) ? prev : [newRecord, ...prev],
      );
      triggerExpenseHighlight(newRecord.id);
      refreshLedger();
    };
    window.addEventListener("ledgersplit:expense-created", handleCreated);
    return () =>
      window.removeEventListener("ledgersplit:expense-created", handleCreated);
  }, [refreshLedger, triggerExpenseHighlight]);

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
        refreshLedger();
      } else if (
        detail.table === "settlements" ||
        detail.table === "billing_cycles"
      ) {
        refreshLedger();
      }
    };

    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, handleRealtimeChange);
    return () =>
      window.removeEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
  }, [refreshLedger]);

  return {
    mergedGroups,
    expenses,
    settlements,
    billingCycles,
    kpi,
    simplifiedDebts,
    pagination,
    highlightedExpenseId,
    triggerExpenseHighlight,
    refreshLedger,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
    setAddedSettlements,
    setAddedBillingCycles,
  };
}
