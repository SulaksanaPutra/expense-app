import type {
  BillingCycleResource,
  ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
import type {
  GroupBalanceResource,
  ListGroupBalancesResponse,
} from "@/dto/group-balances";
import type {
  GroupCycleSummaryResource,
  ListGroupCycleSummariesResponse,
} from "@/dto/group-cycle-summaries";
import type { GroupDebtResource, ListGroupDebtsResponse } from "@/dto/group-debts";
import type {
  ListRemindersResponse,
  ReminderCooldownResource,
} from "@/dto/reminders";
import type {
  ListSettlementsResponse,
  SettlementResource,
} from "@/dto/settlements";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { stepCycleSlugSafe } from "./dashboard-cycles";

export interface DashboardFlatSnapshot {
  expenses: ExpenseResource[];
  totalExpenseCount: number;
  balances: GroupBalanceResource[];
  debts: GroupDebtResource[];
  cycleSummaries: GroupCycleSummaryResource[];
  prevCycleSummaries: GroupCycleSummaryResource[];
  settlements: SettlementResource[];
  billingCycles: BillingCycleResource[];
  reminderCooldowns: ReminderCooldownResource[];
}

async function extractErrorMessage(res: Response): Promise<string> {
  const fallback = `Request failed (${res.status})`;
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return fallback;
  }
  try {
    const payload = (await res.json()) as { error?: unknown } | null;
    if (typeof payload?.error === "string" && payload.error.trim().length > 0) {
      return payload.error.trim();
    }
    return fallback;
  } catch (err) {
    return err instanceof Error && err.message ? fallback : fallback;
  }
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }
  return (await res.json()) as T;
}

export async function fetchDashboardFlatSnapshot(params: {
  groupIds: readonly string[];
  activeGroupId: string;
  cycle: string;
  fallbackExpenses: ExpenseResource[];
  fallbackReminderCooldowns: ReminderCooldownResource[];
  signal: AbortSignal;
}): Promise<DashboardFlatSnapshot> {
  const {
    groupIds,
    activeGroupId,
    cycle,
    fallbackExpenses,
    fallbackReminderCooldowns,
    signal,
  } = params;

  const prevCycle = stepCycleSlugSafe(cycle, -1);
  const isSingleGroup = Boolean(
    activeGroupId && activeGroupId !== ALL_GROUPS_VALUE,
  );

  const expensesQs = new URLSearchParams({
    cycleSlug: cycle,
    page: "1",
    pageSize: "50",
  });
  if (isSingleGroup) expensesQs.set("groupId", activeGroupId);

  const remindersUrl = isSingleGroup
    ? `/api/reminders?groupId=${encodeURIComponent(activeGroupId)}`
    : "/api/reminders";

  const [expensesRes, remindersRes, perGroupResults] = await Promise.all([
    fetchJson<ListExpensesResponse>(
      `/api/expenses?${expensesQs.toString()}`,
      signal,
    ),
    fetchJson<ListRemindersResponse>(remindersUrl, signal),
    Promise.all(
      groupIds.map(async (groupId) => {
        const encodedId = encodeURIComponent(groupId);
        const [
          balancesRes,
          debtsRes,
          summariesRes,
          prevSummariesRes,
          settlementsRes,
          billingCyclesRes,
        ] = await Promise.all([
          fetchJson<ListGroupBalancesResponse>(
            `/api/groups/${encodedId}/balances`,
            signal,
          ),
          fetchJson<ListGroupDebtsResponse>(
            `/api/groups/${encodedId}/debts`,
            signal,
          ),
          fetchJson<ListGroupCycleSummariesResponse>(
            `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`,
            signal,
          ),
          fetchJson<ListGroupCycleSummariesResponse>(
            `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`,
            signal,
          ),
          fetchJson<ListSettlementsResponse>(
            `/api/settlements?groupId=${encodedId}&page=1&pageSize=50`,
            signal,
          ),
          fetchJson<ListBillingCyclesResponse>(
            `/api/billing-cycles?groupId=${encodedId}`,
            signal,
          ),
        ]);

        return {
          balances: balancesRes.data,
          debts: debtsRes.data,
          cycleSummaries: summariesRes.data,
          prevCycleSummaries: prevSummariesRes.data,
          settlements: settlementsRes.data,
          billingCycles: billingCyclesRes.data,
        };
      }),
    ),
  ]);

  const nextExpenses = Array.isArray(expensesRes.data)
    ? expensesRes.data
    : fallbackExpenses;
  const nextReminders = Array.isArray(remindersRes.data)
    ? remindersRes.data
    : fallbackReminderCooldowns;

  return {
    expenses: nextExpenses,
    totalExpenseCount: expensesRes.meta?.totalCount ?? nextExpenses.length,
    balances: perGroupResults.flatMap((r) => r.balances),
    debts: perGroupResults.flatMap((r) => r.debts),
    cycleSummaries: perGroupResults.flatMap((r) => r.cycleSummaries),
    prevCycleSummaries: perGroupResults.flatMap((r) => r.prevCycleSummaries),
    settlements: perGroupResults.flatMap((r) => r.settlements),
    billingCycles: perGroupResults.flatMap((r) => r.billingCycles),
    reminderCooldowns: nextReminders,
  };
}
