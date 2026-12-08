"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  parseCategoryParam,
  parseOwnershipParam,
  parsePageParam,
  parseSortParam,
  parseStatusParam,
  type ExpenseOwnershipFilter,
  type ExpenseSortOption,
  type ExpenseStatusFilter,
} from "@/app/(app)/expenses/components/expenses-rollup";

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
