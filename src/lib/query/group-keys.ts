import type { QueryClient } from "@tanstack/react-query";

export const groupKeys = {
  all: ["groups"] as const,
  lists: () => [...groupKeys.all, "list"] as const,
  list: (userId: string) => [...groupKeys.lists(), userId] as const,
  detail: (groupId: string) => [...groupKeys.all, "detail", groupId] as const,
  members: (groupId: string) =>
    [...groupKeys.detail(groupId), "members"] as const,
  settings: (groupId: string) =>
    [...groupKeys.detail(groupId), "settings"] as const,
  invites: (groupId: string) =>
    [...groupKeys.detail(groupId), "invites"] as const,
  balances: (scopeKey: string) =>
    [...groupKeys.all, "balances", scopeKey] as const,
  balancesBundle: (scopeKey: string, cycle: string) =>
    [...groupKeys.balances(scopeKey), "bundle", cycle] as const,
  auditLogs: (groupId: string) =>
    [...groupKeys.detail(groupId), "audit-logs"] as const,
  remindersClock: () => [...groupKeys.all, "reminders-clock"] as const,
  debts: (scopeKey: string) => [...groupKeys.all, "debts", scopeKey] as const,
  cycleSummaries: (scopeKey: string, cycle: string) =>
    [...groupKeys.all, "cycle-summaries", scopeKey, cycle] as const,
  billingCycles: (scopeKey: string) =>
    [...groupKeys.all, "billing-cycles", scopeKey] as const,
  splitGroupsView: (cycle: string, userId: string) =>
    [...groupKeys.all, "split-groups-view", cycle, userId] as const,
};

export type GroupInvalidationScope = "all" | "list" | "detail" | "metrics";

export interface InvalidateGroupDomainOptions {
  groupId?: string;
  cycle?: string;
  scope?: GroupInvalidationScope;
  userId?: string;
}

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
  opts: InvalidateGroupDomainOptions = {},
): Promise<void> {
  const { groupId, cycle, scope = "all", userId } = opts;

  if (scope === "list") {
    await queryClient.invalidateQueries({
      queryKey: userId ? groupKeys.list(userId) : groupKeys.lists(),
    });
    return;
  }

  if (scope === "detail") {
    if (groupId) {
      await queryClient.invalidateQueries({
        queryKey: groupKeys.detail(groupId),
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
        queryKey: userId ? groupKeys.list(userId) : groupKeys.lists(),
      }),
    );
    if (groupId) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: groupKeys.detail(groupId),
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
