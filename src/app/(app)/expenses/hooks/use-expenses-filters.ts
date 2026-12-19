"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { ListExpensesRequest } from "@/dto/expenses";
import {
  parseCategoryParam,
  parseOwnershipParam,
  parsePageParam,
  parseSortParam,
  parseStatusParam,
} from "@/app/(app)/expenses/utils/expenses-rollup";

function parseFiltersFromSearchParams(params: Pick<URLSearchParams, "get">) {
  return {
    q: params.get("q") ?? "",
    ownership: parseOwnershipParam(params.get("ownership")),
    status: parseStatusParam(params.get("status")),
    cat: parseCategoryParam(params.get("cat")),
    sort: parseSortParam(params.get("sort")),
    page: parsePageParam(params.get("page")),
  };
}

let popStateVersion = 0;
const popStateListeners = new Set<() => void>();

function handleGlobalPopState() {
  popStateVersion += 1;
  for (const listener of popStateListeners) {
    listener();
  }
}

function subscribePopState(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  if (popStateListeners.size === 0) {
    window.addEventListener("popstate", handleGlobalPopState);
  }
  popStateListeners.add(onStoreChange);
  return () => {
    popStateListeners.delete(onStoreChange);
    if (popStateListeners.size === 0) {
      window.removeEventListener("popstate", handleGlobalPopState);
    }
  };
}

function getPopStateVersion() {
  return popStateVersion;
}

function getServerPopStateVersion() {
  return 0;
}

export function useExpensesFilters() {
  const pathname = usePathname() || "/expenses";
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const popVersion = React.useSyncExternalStore(
    subscribePopState,
    getPopStateVersion,
    getServerPopStateVersion,
  );

  const [prevSearchKey, setPrevSearchKey] = React.useState(searchKey);
  const [routerPopVersion, setRouterPopVersion] = React.useState(popVersion);
  const [filterOverride, setFilterOverride] = React.useState<{
    forSearchKey: string;
    forPopVersion: number;
    filters: ReturnType<typeof parseFiltersFromSearchParams>;
  } | null>(null);

  if (searchKey !== prevSearchKey) {
    setPrevSearchKey(searchKey);
    setRouterPopVersion(popVersion);
    if (filterOverride !== null) {
      setFilterOverride(null);
    }
  }

  const isOverrideCurrent =
    filterOverride !== null &&
    filterOverride.forSearchKey === searchKey &&
    filterOverride.forPopVersion === popVersion;

  const filters = React.useMemo(() => {
    if (isOverrideCurrent && filterOverride) {
      return filterOverride.filters;
    }
    if (popVersion > routerPopVersion && typeof window !== "undefined") {
      return parseFiltersFromSearchParams(
        new URLSearchParams(window.location.search),
      );
    }
    return parseFiltersFromSearchParams(searchParams);
  }, [
    filterOverride,
    isOverrideCurrent,
    popVersion,
    routerPopVersion,
    searchParams,
  ]);

  const filterTransitionKey = `${filters.cat}|${filters.ownership}|${filters.status}|${filters.sort}|${filters.page}`;

  const syncQueryParams = React.useCallback(
    (updates: {
      q?: string;
      ownership?: NonNullable<ListExpensesRequest["ownership"]>;
      status?: NonNullable<ListExpensesRequest["status"]>;
      cat?: string;
      sort?: NonNullable<ListExpensesRequest["sortBy"]>;
      page?: number;
    }) => {
      const hasLocalUrlSync =
        popVersion > routerPopVersion || isOverrideCurrent;
      const baseSearch =
        typeof window !== "undefined" &&
        (hasLocalUrlSync || window.location.search.length > 0)
          ? window.location.search
          : searchParams.toString();
      const nextParams = new URLSearchParams(baseSearch);
      const nextStatePatch: Partial<
        ReturnType<typeof parseFiltersFromSearchParams>
      > = {};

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
          prev &&
          prev.forSearchKey === searchKey &&
          prev.forPopVersion === popVersion
            ? prev.filters
            : popVersion > routerPopVersion && typeof window !== "undefined"
              ? parseFiltersFromSearchParams(
                  new URLSearchParams(window.location.search),
                )
              : parseFiltersFromSearchParams(searchParams);
        return {
          forSearchKey: searchKey,
          forPopVersion: popVersion,
          filters: { ...current, ...nextStatePatch },
        };
      });

      const qs = nextParams.toString();
      const nextUrl = qs ? `${pathname}?${qs}` : pathname;
      if (typeof window !== "undefined") {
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
    [
      isOverrideCurrent,
      pathname,
      popVersion,
      routerPopVersion,
      searchKey,
      searchParams,
    ],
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
