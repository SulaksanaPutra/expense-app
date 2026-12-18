"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/input";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
import type { GroupResource, ListGroupsResponse } from "@/dto/groups";
import { clampAnchorDay, getCurrentCycleSlug } from "@/utils/cycles";
import { fetchJsonOrEmptyList } from "@/utils/http";
import { formatMinorUnits } from "@/utils/money";
import { buildShellHref } from "@/utils/url-state";
import { useActiveGroup } from "./active-group-context";

function computeCycleSlugForDate(
  expenseDate: string,
  anchorDay = 1,
): string {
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
  const [searchExpenses, setSearchExpenses] = React.useState<
    Array<
      Pick<
        ExpenseResource,
        | "id"
        | "groupId"
        | "description"
        | "category"
        | "amountCents"
        | "currency"
        | "expenseDate"
      > & {
        groupName: string;
        cycleSlug: string;
      }
    >
  >([]);
  const [searchGroupsState, setSearchGroupsState] = React.useState<{
    query: string;
    groups: GroupResource[];
  } | null>(null);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const [isSearching, setIsSearching] = React.useState(false);

  const shellGroupById = React.useMemo(
    () => new Map(groups.map((g) => [g.id, g])),
    [groups],
  );

  const trimmedSearchQuery = searchQuery.trim();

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
    if (searchGroupsState && searchGroupsState.query === trimmedSearchQuery) {
      return searchGroupsState.groups.map((g) => ({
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
  }, [groups, searchGroupsState, shellGroupById, trimmedSearchQuery]);

  React.useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (!q || typeof fetch !== "function") return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const [groupsPayload, expensesPayload] = await Promise.all([
          fetchJsonOrEmptyList<ListGroupsResponse>(
            `/api/groups?q=${encodeURIComponent(q)}&pageSize=6`,
            controller.signal,
          ),
          fetchJsonOrEmptyList<ListExpensesResponse>(
            `/api/expenses?searchQuery=${encodeURIComponent(q)}&pageSize=8`,
            controller.signal,
          ),
        ]);
        if (controller.signal.aborted) return;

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
        const expenseItems = rawExpenses
          .slice(0, 8)
          .map((exp) => {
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

        setSearchGroupsState({ query: q, groups: activeGroups });
        setSearchExpenses(expenseItems);
        setSearchError(null);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          console.error("[global-search] Search failed:", err);
        }
        if (!controller.signal.aborted) {
          setSearchExpenses([]);
          setSearchError(
            "Unable to search expenses right now. Please try again.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchOpen, searchQuery, shellGroupById]);

  const visibleSearchExpenses =
    searchOpen && trimmedSearchQuery.length > 0 ? searchExpenses : [];
  const visibleSearchError =
    searchOpen && trimmedSearchQuery.length > 0 ? searchError : null;
  const visibleSearching =
    searchOpen && trimmedSearchQuery.length > 0 && isSearching;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    setSearchQuery("");
    setSearchGroupsState(null);
    setSearchExpenses([]);
    setSearchError(null);
    setIsSearching(false);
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
        setSearchQuery("");
        setSearchGroupsState(null);
        setSearchError(null);
      }}
      title="Quick Search"
      description="Jump to expenses or switch into an active split group."
      size="md"
    >
      <form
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
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => {
            setSearchQuery("");
            setSearchGroupsState(null);
            setSearchError(null);
          }}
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
                <p className="rounded-sm bg-surface-container-low px-3 py-2.5 text-xs text-outline">
                  No matching expense records found.
                </p>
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
                        setSearchQuery("");
                        setSearchGroupsState(null);
                        setSearchError(null);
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
                          {exp.expenseDate.slice(0, 10)}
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
            <p className="rounded-sm bg-surface-container-low px-3 py-3 text-body-sm text-outline">
              No matching groups found.
            </p>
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
                      setSearchQuery("");
                      setSearchGroupsState(null);
                      setSearchError(null);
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
