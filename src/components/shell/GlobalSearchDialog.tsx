"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SearchInput } from "@/components/ui/Input";
import type { SearchExpenseMatchResource, SearchResponse } from "@/dto/search";
import { formatMinorUnits } from "@/utils/money";
import { buildShellHref } from "@/utils/url-state";
import { useActiveGroup } from "./ActiveGroupContext";

export function GlobalSearchDialog() {
  const router = useRouter();
  const { groups, searchOpen, setSearchOpen, buildNavHref } = useActiveGroup();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchExpenses, setSearchExpenses] = React.useState<
    SearchExpenseMatchResource[]
  >([]);
  const [isSearching, setIsSearching] = React.useState(false);

  const filteredGroups = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, searchQuery]);

  React.useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (!q || typeof fetch !== "function") return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setSearchExpenses([]);
          return;
        }
        const payload = (await res.json()) as Partial<SearchResponse>;
        const expenses = payload.data?.expenses;
        if (!controller.signal.aborted && Array.isArray(expenses)) {
          setSearchExpenses(expenses);
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          console.error("[global-search] Search failed:", err);
        }
        if (!controller.signal.aborted) {
          setSearchExpenses([]);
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
  }, [searchOpen, searchQuery]);

  const trimmedSearchQuery = searchQuery.trim();
  const visibleSearchExpenses =
    searchOpen && trimmedSearchQuery.length > 0 ? searchExpenses : [];
  const visibleSearching =
    searchOpen && trimmedSearchQuery.length > 0 && isSearching;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    setSearchQuery("");
    setSearchExpenses([]);
    setIsSearching(false);
    router.push(
      buildNavHref("/expenses", trimmed ? { q: trimmed } : undefined),
    );
  };

  return (
    <Dialog
      open={searchOpen}
      onClose={() => {
        setSearchOpen(false);
        setSearchQuery("");
      }}
      title="Quick Search"
      description="Jump to expenses or switch into an active split group."
      size="md"
    >
      <form onSubmit={handleSearchSubmit} className="flex min-w-0 flex-col gap-4">
        <SearchInput
          id="topbar-quick-search-input"
          aria-label="Search expenses, merchants, or split groups"
          autoFocus
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery("")}
          placeholder="Search expenses, merchants, or split groups..."
          shortcut="Enter"
        />

        {trimmedSearchQuery.length > 0 && (
          <Button
            id="topbar-quick-search-submit-button"
            type="submit"
            variant="secondary"
            size="sm"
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
                <span className="text-label-sm text-outline">Searching...</span>
              )}
            </div>
            {visibleSearchExpenses.length === 0 ? (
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
                    onClick={() => {
                      setSearchOpen(false);
                      setSearchQuery("");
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
                      {group.activeSplitCount} splits · {group.baseCurrency}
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
