import type { QueryClient } from "@tanstack/react-query";

export const dashboardKeys = {
  all: ["dashboard-ledger"] as const,
  ledger: (
    activeGroupId: string,
    cycle: string,
    scopedGroupIdsKey: string,
  ) => [...dashboardKeys.all, activeGroupId, cycle, scopedGroupIdsKey] as const,
};

export const expenseKeys = {
  all: ["expenses"] as const,
  lists: () => [...expenseKeys.all, "list"] as const,
  list: (params: {
    activeGroupId: string;
    cycle: string;
    selectedCategory: string;
    ownershipFilter: string;
    statusFilter: string;
    trimmedSearch: string;
    sortBy: string;
    currentPage: number;
    pageSize: number;
  }) =>
    [
      ...expenseKeys.lists(),
      params.activeGroupId,
      params.cycle,
      params.selectedCategory,
      params.ownershipFilter,
      params.statusFilter,
      params.trimmedSearch,
      params.sortBy,
      params.currentPage,
      params.pageSize,
    ] as const,
  inspectMeta: (expenseId: string | null, groupId: string | null) =>
    [...expenseKeys.all, "inspect-meta", expenseId, groupId] as const,
};

export const fxKeys = {
  all: ["fx-rate"] as const,
  pair: (fromCurrency: string, toCurrency: string) =>
    [...fxKeys.all, fromCurrency, toCurrency] as const,
  dashboardBatch: (displayCurrency: string, foreignCurrenciesKey: string) =>
    ["dashboard-fx-rates", displayCurrency, foreignCurrenciesKey] as const,
};

export const reportKeys = {
  templatesAll: ["report-templates"] as const,
  templatesList: (params: {
    page: number;
    pageSize: number;
    sort: string;
    search: string;
    pinnedOnly: boolean;
  }) => [...reportKeys.templatesAll, params] as const,
  execution: (specKey: string, resetVersion: number) =>
    ["report-execution", specKey, resetVersion] as const,
};

export const searchKeys = {
  all: ["global-search"] as const,
  query: (debouncedQuery: string) => [...searchKeys.all, debouncedQuery] as const,
};

const GROUP_LISTS_PREFIX = ["groups", "list"] as const;
const groupDetailPrefix = (groupId: string) =>
  ["groups", "detail", groupId] as const;

export const groupKeys = {
  all: ["groups"] as const,
  list: (userId: string) => [...GROUP_LISTS_PREFIX, userId] as const,
  members: (groupId: string) =>
    [...groupDetailPrefix(groupId), "members"] as const,
  settings: (groupId: string) =>
    [...groupDetailPrefix(groupId), "settings"] as const,
  invites: (groupId: string) =>
    [...groupDetailPrefix(groupId), "invites"] as const,
  balances: (scopeKey: string) =>
    [...groupKeys.all, "balances", scopeKey] as const,
  balancesBundle: (scopeKey: string, cycle: string) =>
    [...groupKeys.balances(scopeKey), "bundle", cycle] as const,
  auditLogs: (groupId: string) =>
    [...groupDetailPrefix(groupId), "audit-logs"] as const,
  remindersClock: () => [...groupKeys.all, "reminders-clock"] as const,
  debts: (scopeKey: string) => [...groupKeys.all, "debts", scopeKey] as const,
  cycleSummaries: (scopeKey: string, cycle: string) =>
    [...groupKeys.all, "cycle-summaries", scopeKey, cycle] as const,
  splitGroupsView: (cycle: string, userId: string) =>
    [...groupKeys.all, "split-groups-view", cycle, userId] as const,
};

export function normalizeGroupScopeKey(groupIds: readonly string[]): string {
  const uniqueSorted = Array.from(
    new Set(groupIds.map((id) => id.trim()).filter(Boolean)),
  ).sort();
  return uniqueSorted.length > 0 ? uniqueSorted.join(",") : "all";
}

function matchesScopedGroup(
  rawScope: unknown,
  targetGroupId: string | undefined,
): boolean {
  if (!targetGroupId) return true;
  if (typeof rawScope !== "string") return true;
  if (rawScope === "all" || rawScope === targetGroupId) return true;
  return rawScope.split(",").includes(targetGroupId);
}

export async function invalidateGroupDomain(
  queryClient: QueryClient,
  opts: {
    groupId?: string;
    cycle?: string;
    scope?: "all" | "list" | "detail" | "metrics";
    userId?: string;
  } = {},
): Promise<void> {
  const { groupId, cycle, scope = "all", userId } = opts;

  if (scope === "list") {
    await queryClient.invalidateQueries({
      queryKey: userId ? groupKeys.list(userId) : GROUP_LISTS_PREFIX,
    });
    return;
  }

  if (scope === "detail") {
    if (groupId) {
      await queryClient.invalidateQueries({
        queryKey: groupDetailPrefix(groupId),
      });
    } else {
      await queryClient.invalidateQueries({
        queryKey: [...groupKeys.all, "detail"],
      });
    }
    return;
  }

  const tasks: Array<Promise<void>> = [];

  if (scope === "all" && !groupId && !cycle) {
    await queryClient.invalidateQueries({ queryKey: groupKeys.all });
    return;
  }

  if (scope === "all") {
    tasks.push(
      queryClient.invalidateQueries({
        queryKey: userId ? groupKeys.list(userId) : GROUP_LISTS_PREFIX,
      }),
    );
    if (groupId) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: groupDetailPrefix(groupId),
        }),
      );
    }
  }

  tasks.push(
    queryClient.invalidateQueries({
      predicate: (query) => {
        const key = query.queryKey;
        if (!Array.isArray(key) || key[0] !== groupKeys.all[0]) return false;
        const segment = key[1];
        if (segment === "balances" || segment === "debts") {
          const scopeMatches = matchesScopedGroup(key[2], groupId);
          if (!scopeMatches) return false;
          if (cycle && key[3] === "bundle" && typeof key[4] === "string") {
            return key[4] === cycle;
          }
          return true;
        }
        if (segment === "cycle-summaries") {
          const scopeMatches = matchesScopedGroup(key[2], groupId);
          if (!scopeMatches) return false;
          if (cycle && typeof key[3] === "string") {
            return key[3] === cycle;
          }
          return true;
        }
        if (segment === "billing-cycles") {
          return matchesScopedGroup(key[2], groupId);
        }
        if (segment === "split-groups-view") {
          if (cycle && typeof key[2] === "string" && key[2] !== cycle) {
            return false;
          }
          if (userId && typeof key[3] === "string" && key[3] !== userId) {
            return false;
          }
          return true;
        }
        return false;
      },
    }),
  );

  await Promise.all(tasks);
}
