"use client";

import { searchKeys } from "@/utils/query-keys";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
import type { GroupResource, ListGroupsResponse } from "@/dto/groups";
import { clampAnchorDay, getCurrentCycleSlug } from "@/utils/cycles";
import { formatShortDate } from "@/utils/date";
import { fetchJsonOrEmptyList } from "@/utils/http";
import { formatMinorUnits } from "@/utils/money";
import { buildShellHref } from "@/utils/url-state";
import { useActiveGroup } from "./active-group-context";

function computeCycleSlugForDate(expenseDate: string, anchorDay = 1): string {
  const parsed = new Date(expenseDate);
  if (Number.isNaN(parsed.getTime())) {
    return getCurrentCycleSlug();
  }
  const safeAnchor = clampAnchorDay(anchorDay);
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth();
  const day = parsed.getUTCDate();
  const effectiveDate =
    day >= safeAnchor
      ? new Date(Date.UTC(year, month, 1))
      : new Date(Date.UTC(year, month - 1, 1));
  const y = effectiveDate.getUTCFullYear();
  const m = String(effectiveDate.getUTCMonth() + 1).padStart(2, "0");
  return `${String(y).padStart(4, "0")}-${m}`;
}

export function GlobalSearchDialog() {
  const router = useRouter();
  const { groups, searchOpen, setSearchOpen, buildNavHref } = useActiveGroup();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const debounceTimerRef = React.useRef<number | null>(null);

  const shellGroupById = React.useMemo(
    () => new Map(groups.map((g) => [g.id, g])),
    [groups],
  );

  const clearDebounceTimer = React.useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const resetSearchState = React.useCallback(() => {
    clearDebounceTimer();
    setSearchQuery("");
    setDebouncedQuery("");
  }, [clearDebounceTimer]);

  const formRefCallback = React.useCallback(
    (node: HTMLFormElement | null) => {
      if (!node) return;
      return () => {
        clearDebounceTimer();
      };
    },
    [clearDebounceTimer],
  );

  const trimmedSearchQuery = searchQuery.trim();

  const searchResultQuery = useQuery({
    queryKey: searchKeys.query(debouncedQuery),
    enabled:
      searchOpen && debouncedQuery.length > 0 && typeof fetch === "function",
    retry: false,
    queryFn: async ({ signal }) => {
      const q = debouncedQuery;
      try {
        const [groupsPayload, expensesPayload] = await Promise.all([
          fetchJsonOrEmptyList<ListGroupsResponse>(
            `/api/groups?q=${encodeURIComponent(q)}&pageSize=6`,
            signal,
          ),
          fetchJsonOrEmptyList<ListExpensesResponse>(
            `/api/expenses?searchQuery=${encodeURIComponent(q)}&pageSize=8`,
            signal,
          ),
        ]);

        const rawGroups = Array.isArray(groupsPayload.data)
          ? groupsPayload.data
          : [];
        const activeGroups = rawGroups
          .filter((g) => g.status !== "ARCHIVED")
          .slice(0, 6);
        const matchedGroupById = new Map<string, GroupResource>(
          activeGroups.map((g) => [g.id, g]),
        );

        const rawExpenses: ExpenseResource[] = Array.isArray(
          expensesPayload.data,
        )
          ? expensesPayload.data
          : [];
        const expenseItems = rawExpenses.slice(0, 8).map((exp) => {
          const matchedGroup = matchedGroupById.get(exp.groupId);
          const shellGroup = shellGroupById.get(exp.groupId);
          return {
            id: exp.id,
            groupId: exp.groupId,
            groupName: matchedGroup?.name ?? shellGroup?.name ?? "Group",
            description: exp.description,
            category: exp.category,
            amountCents: exp.amountCents,
            currency: exp.currency,
            expenseDate: exp.expenseDate,
            cycleSlug: computeCycleSlugForDate(
              exp.expenseDate,
              matchedGroup?.billingCycleAnchorDay ?? 1,
            ),
          };
        });

        return {
          query: q,
          groups: activeGroups,
          expenses: expenseItems,
        };
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          console.error("[global-search] Search failed:", err);
        }
        throw err;
      }
    },
  });

  const searchResultData = searchResultQuery.data;

  const filteredGroups = React.useMemo<
    Array<
      Pick<GroupResource, "id" | "name" | "baseCurrency"> & {
        activeSplitCount?: number;
      }
    >
  >(() => {
    if (!trimmedSearchQuery) {
      return groups;
    }
    if (searchResultData && searchResultData.query === trimmedSearchQuery) {
      return searchResultData.groups.map((g) => ({
        id: g.id,
        name: g.name,
        baseCurrency: g.baseCurrency,
        activeSplitCount: shellGroupById.get(g.id)?.activeSplitCount,
      }));
    }
    const lowerQ = trimmedSearchQuery.toLowerCase();
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(lowerQ) ||
        (g.slug?.toLowerCase().includes(lowerQ) ?? false),
    );
  }, [groups, searchResultData, shellGroupById, trimmedSearchQuery]);

  const visibleSearchExpenses =
    searchOpen &&
    trimmedSearchQuery.length > 0 &&
    searchResultData &&
    searchResultData.query === trimmedSearchQuery
      ? searchResultData.expenses
      : [];
  const visibleSearchError =
    searchOpen && trimmedSearchQuery.length > 0 && searchResultQuery.isError
      ? "Unable to search expenses right now. Please try again."
      : null;
  const visibleSearching =
    searchOpen && trimmedSearchQuery.length > 0 && searchResultQuery.isFetching;

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    clearDebounceTimer();
    const nextTrimmed = value.trim();
    if (!nextTrimmed) {
      setDebouncedQuery("");
      return;
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      setDebouncedQuery(nextTrimmed);
    }, 150);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    resetSearchState();
    router.push(
      buildNavHref("/expenses", trimmed ? { q: trimmed } : undefined),
    );
  };

  return (
    <Dialog
      id="topbar-quick-search-dialog"
      open={searchOpen}
      onClose={() => {
        setSearchOpen(false);
        resetSearchState();
      }}
      title="Quick Search"
      description="Jump to expenses or switch into an active split group."
      size="md"
    >
      <form
        ref={formRefCallback}
        id="topbar-quick-search-form"
        aria-label="Quick search"
        onSubmit={handleSearchSubmit}
        className="flex min-w-0 flex-col gap-4"
      >
        <SearchInput
          id="topbar-quick-search-input"
          aria-label="Search expenses, merchants, or split groups"
          autoFocus
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          onClear={resetSearchState}
          placeholder="Search expenses, merchants, or split groups..."
          shortcut="Enter"
        />

        {trimmedSearchQuery.length > 0 && (
          <Button
            id="topbar-quick-search-submit-button"
            type="submit"
            variant="secondary"
            size="sm"
            aria-label={`Search expenses for ${trimmedSearchQuery}`}
            className="w-full min-w-0 justify-between gap-2 text-left"
          >
            <span className="min-w-0 flex-1 truncate">
              Search expenses for &ldquo;{trimmedSearchQuery}&rdquo;
            </span>
            <Badge tone="info" size="sm" className="shrink-0">
              Expenses
            </Badge>
          </Button>
        )}

        {trimmedSearchQuery.length > 0 && (
          <div className="motion-popover-in flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-label-sm uppercase tracking-wider text-outline">
                Matching Expenses
              </span>
              {visibleSearching && (
                <span
                  role="status"
                  aria-live="polite"
                  className="text-label-sm text-outline"
                >
                  Searching...
                </span>
              )}
            </div>
            {visibleSearchError ? (
              <AlertBanner
                id="topbar-quick-search-error"
                tone="error"
                description={visibleSearchError}
              />
            ) : visibleSearchExpenses.length === 0 ? (
              !visibleSearching && (
                <EmptyState
                  title="No matching expenses"
                  description="No matching expense records found."
                  className="max-w-none rounded-sm bg-surface-container-low px-3 py-3"
                />
              )
            ) : (
              <ul className="flex max-h-48 min-w-0 flex-col gap-1 overflow-y-auto">
                {visibleSearchExpenses.map((exp) => (
                  <li key={exp.id} className="min-w-0">
                    <Button
                      id={`topbar-search-expense-${exp.id}`}
                      type="button"
                      variant="ghost"
                      aria-label={`View expense ${exp.description} in ${exp.groupName}`}
                      onClick={() => {
                        setSearchOpen(false);
                        resetSearchState();
                        router.push(
                          buildShellHref(
                            "/expenses",
                            { group: exp.groupId, cycle: exp.cycleSlug },
                            { q: exp.description },
                          ),
                        );
                      }}
                      className="h-auto w-full min-w-0 items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-body-sm font-normal text-on-surface hover:bg-surface-container-low active:scale-100"
                    >
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block truncate font-medium">
                          {exp.description}
                        </span>
                        <span className="block truncate text-label-sm text-outline">
                          {exp.groupName} · {exp.category} ·{" "}
                          {formatShortDate(exp.expenseDate)}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-on-surface tabular-nums">
                        {formatMinorUnits(exp.amountCents, exp.currency)}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="motion-popover-in flex flex-col gap-1.5">
          <span className="text-label-sm uppercase tracking-wider text-outline">
            Split Groups
          </span>
          {filteredGroups.length === 0 ? (
            <EmptyState
              title="No matching groups"
              description="No matching groups found."
              className="max-w-none rounded-sm bg-surface-container-low px-3 py-3"
            />
          ) : (
            <ul className="flex min-w-0 flex-col gap-1">
              {filteredGroups.map((group) => (
                <li key={group.id} className="min-w-0">
                  <Button
                    id={`topbar-search-group-${group.id}`}
                    type="button"
                    variant="ghost"
                    aria-label={`Open split group ${group.name}`}
                    onClick={() => {
                      setSearchOpen(false);
                      resetSearchState();
                      router.push(
                        buildNavHref("/split-groups", { group: group.id }),
                      );
                    }}
                    className="h-auto w-full min-w-0 items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-body-sm font-normal text-on-surface hover:bg-surface-container-low active:scale-100"
                  >
                    <span className="min-w-0 flex-1 truncate text-left font-medium">
                      {group.name}
                    </span>
                    <span className="shrink-0 text-xs text-outline tabular-nums">
                      {group.activeSplitCount !== undefined
                        ? `${group.activeSplitCount} splits · ${group.baseCurrency}`
                        : group.baseCurrency}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </form>
    </Dialog>
  );
}
