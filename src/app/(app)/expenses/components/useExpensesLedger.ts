"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell";
import type {
  RealtimeLedgerChangeDetail,
  ShellGroupSummary,
} from "@/components/shell/types";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { PaginationMeta } from "@/dto/common";
import type {
  CategoryBreakdownResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  ListExpensesRequest,
  PeerBalanceResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import type { SettlementResource } from "@/dto/settlements";
import { parseCycleParam } from "@/utils/cycles";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

export type ExpenseOwnershipFilter = NonNullable<
  ListExpensesRequest["ownership"]
>;
export type ExpenseStatusFilter = NonNullable<ListExpensesRequest["status"]>;
export type ExpenseSortOption = NonNullable<ListExpensesRequest["sortBy"]>;

export interface LedgerGroupMemberSummary {
  userId: string;
  name: string;
  status: "ACTIVE" | "FORMER_MEMBER";
}

export interface LedgerGroupSummary {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  baseCurrency: string;
  defaultSplitMode: NonNullable<ShellGroupSummary["defaultSplitMode"]>;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay?: number;
  autoSettleOnReset?: boolean;
  currentUserRole?: "ADMIN" | "MEMBER" | null;
  currentUserStatus?: "ACTIVE" | "FORMER_MEMBER" | null;
  members: LedgerGroupMemberSummary[];
}

export function getUserShareCents(
  expense: Pick<ExpenseResource, "splitBreakdown">,
  userId: string,
): number {
  const entry = expense.splitBreakdown.find((item) => item.userId === userId);
  return entry ? Math.trunc(entry.shareCents) : 0;
}

export function matchesExpenseCategory(
  expenseCategory: string,
  selectedCategory: string,
): boolean {
  if (!selectedCategory || selectedCategory === "all") return true;
  const expLower = expenseCategory.trim().toLowerCase();
  const selLower = selectedCategory.trim().toLowerCase();
  if (expLower === selLower) return true;
  if (selLower === "groceries") return expLower.includes("grocer");
  if (selLower === "utilities") return expLower.includes("utilit");
  if (selLower === "dining") {
    return expLower.includes("dining") || expLower.includes("food & drink");
  }
  if (selLower === "travel") {
    return (
      expLower.includes("travel") ||
      expLower.includes("transit") ||
      expLower.includes("transport")
    );
  }
  return false;
}

export function getExpensePermissions(params: {
  expense: ExpenseResource;
  group?: LedgerGroupSummary | null;
  currentUserId: string;
}): {
  canEdit: boolean;
  canDelete: boolean;
  canLogAdjustment: boolean;
} {
  const { expense, group, currentUserId } = params;
  const member = group?.members.find((m) => m.userId === currentUserId);
  const userStatus = group?.currentUserStatus ?? member?.status ?? null;
  const isActiveMember = userStatus === "ACTIVE";
  const isAdmin = isActiveMember && group?.currentUserRole === "ADMIN";
  const isCreator = isActiveMember && expense.createdBy === currentUserId;
  const isArchived = group?.status === "ARCHIVED";

  const canModify =
    !expense.isLocked && !isArchived && (isAdmin || isCreator);
  const canLogAdjustment =
    Boolean(expense.isLocked) && !isArchived && isActiveMember;

  return {
    canEdit: canModify,
    canDelete: canModify,
    canLogAdjustment,
  };
}

export function stepCycleSlugSafe(
  cycleSlug: string,
  deltaMonths: number,
): string {
  const safe = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safe.split("-");
  const d = new Date(
    Date.UTC(
      Number.parseInt(yStr, 10),
      Number.parseInt(mStr, 10) - 1 + deltaMonths,
      1,
    ),
  );
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function isBillingCycleClosedForWindow(
  groupId: string,
  cycleSlug: string,
  anchorDay: number,
  billingCycles: readonly BillingCycleResource[],
): boolean {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
  const windowStartIso = new Date(
    Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0),
  )
    .toISOString()
    .slice(0, 10);
  const windowEndIso = new Date(
    Date.UTC(year, monthIdx + 1, clampedAnchor, 0, 0, 0, 0),
  )
    .toISOString()
    .slice(0, 10);

  return billingCycles.some((bc) => {
    if (bc.groupId !== groupId || bc.status !== "CLOSED") return false;
    const bcStart = bc.periodStart.slice(0, 10);
    const bcEnd = bc.periodEnd.slice(0, 10);
    return (
      (bcStart <= windowStartIso && bcEnd >= windowStartIso) ||
      (bcStart < windowEndIso && bcEnd >= windowEndIso) ||
      (bcStart >= windowStartIso && bcStart < windowEndIso)
    );
  });
}

export function createEmptyKpiSummary(
  displayCurrency = "USD",
  cycleSlug?: string,
): ExpensesKpiSummaryResource {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safeCycle.split("-");
  const nextMonth = new Date(
    Date.UTC(Number.parseInt(yStr, 10), Number.parseInt(mStr, 10), 1),
  );
  const nextSettlementDateIso = nextMonth.toISOString().slice(0, 10);
  const nextSettlementDateLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(nextMonth);

  return {
    totalGroupExpensesCents: 0,
    previousCycleExpensesCents: 0,
    momDeltaPercent: null,
    transactionCount: 0,
    activeMemberCount: 0,
    personalShareCents: 0,
    personalShareOfTotalPercent: 0,
    personalShareCapCents: null,
    personalCapPercent: null,
    unsettledTotalCents: 0,
    pendingItemsCount: 0,
    pendingPeerCount: 0,
    youOweCount: 0,
    youOwePeerCount: 0,
    youOweCents: 0,
    owedToYouCount: 0,
    owedToYouCents: 0,
    netSettlementCents: 0,
    operationalBudgetCents: null,
    budgetUtilizationPercent: null,
    displayCurrency,
    hasMixedCurrencies: false,
    isFxRolledUp: false,
    nextSettlementDateIso,
    nextSettlementDateLabel,
    categoryTotals: [],
  };
}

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
    ownership: parseOwnershipParam(params.get("ownership")),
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
  settlements?: SettlementResource[];
  billingCycles?: BillingCycleResource[];
  pagination?: PaginationMeta;
}

export function useExpensesLedgerState(params: {
  initialGroups: LedgerGroupSummary[];
  shellGroups?: ShellGroupSummary[];
  initialExpenses: ExpenseResource[];
  initialSettlements: SettlementResource[];
  initialBillingCycles: BillingCycleResource[];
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

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseResource[]>(
    [],
  );
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseResource>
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
      groupId: activeGroupId || ALL_GROUPS_VALUE,
      cycleSlug: cycle,
      page: String(currentPage),
      pageSize: String(pageSize),
    });
    if (selectedCategory && selectedCategory !== "all") {
      qs.set("category", selectedCategory);
    }
    if (ownershipFilter !== "all") {
      qs.set("ownership", ownershipFilter);
    }
    if (statusFilter !== "all") {
      qs.set("status", statusFilter);
    }
    if (searchQuery.trim()) {
      qs.set("searchQuery", searchQuery.trim());
    }
    if (sortBy !== "date-desc") {
      qs.set("sortBy", sortBy);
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

  const mergedGroups = React.useMemo<LedgerGroupSummary[]>(() => {
    if (!shellGroups || shellGroups.length === 0) return initialGroups;
    const byId = new Map<string, LedgerGroupSummary>();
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
    SettlementResource[]
  >([]);
  const [addedBillingCycles, setAddedBillingCycles] = React.useState<
    BillingCycleResource[]
  >([]);

  const settlements = React.useMemo(() => {
    const base = serverMeta?.settlements ?? initialSettlements;
    const byId = new Map<string, SettlementResource>();
    for (const item of addedSettlements) byId.set(item.id, item);
    for (const item of base) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    return Array.from(byId.values());
  }, [addedSettlements, initialSettlements, serverMeta]);

  const billingCycles = React.useMemo(() => {
    const base = serverMeta?.billingCycles ?? initialBillingCycles;
    const byId = new Map<string, BillingCycleResource>();
    for (const bc of addedBillingCycles) byId.set(bc.id, bc);
    for (const bc of base) {
      if (!byId.has(bc.id)) byId.set(bc.id, bc);
    }
    return Array.from(byId.values());
  }, [addedBillingCycles, initialBillingCycles, serverMeta]);

  const expenses = React.useMemo(() => {
    const baseSource = serverExpenses ?? initialExpenses;
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseResource>();
    for (const item of addedExpenses) {
      if (!deletedSet.has(item.id)) byId.set(item.id, item);
    }
    for (const item of baseSource) {
      if (!deletedSet.has(item.id) && !byId.has(item.id)) {
        byId.set(item.id, item);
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

  const simplifiedDebts = React.useMemo<SimplifiedDebtResource[]>(() => {
    return serverMeta?.simplifiedDebts ?? initialSimplifiedDebts ?? [];
  }, [initialSimplifiedDebts, serverMeta]);

  const pagination = React.useMemo<PaginationMeta | null>(() => {
    if (serverMeta?.pagination) return serverMeta.pagination;
    if (initialPagination) return initialPagination;
    return null;
  }, [initialPagination, serverMeta]);

  React.useEffect(() => {
    const handleCreated = (event: Event) => {
      const custom = event as CustomEvent<ExpenseResource>;
      const created = custom.detail;
      if (!created || !created.id) return;
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === created.id) ? prev : [created, ...prev],
      );
      triggerExpenseHighlight(created.id);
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
