import { stepCycleSlugSafe } from "@/components/shared/dashboard/utils/dashboard-cycles";
import type { ListBillingCyclesResponse } from "@/dto/billing-cycles";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
import type { ListGroupBalancesResponse } from "@/dto/group-balances";
import type { ListGroupCycleSummariesResponse } from "@/dto/group-cycle-summaries";
import type { ListGroupDebtsResponse } from "@/dto/group-debts";
import type {
  ListRemindersResponse,
  ReminderCooldownResource,
} from "@/dto/reminders";
import type { ListSettlementsResponse } from "@/dto/settlements";
import { fetchJsonOrEmptyList } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

export async function fetchDashboardFlatSnapshot(params: {
  groupIds: readonly string[];
  activeGroupId: string;
  cycle: string;
  fallbackExpenses: ExpenseResource[];
  fallbackReminderCooldowns: ReminderCooldownResource[];
  signal: AbortSignal;
}) {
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
    fetchJsonOrEmptyList<ListExpensesResponse>(
      `/api/expenses?${expensesQs.toString()}`,
      signal,
    ),
    fetchJsonOrEmptyList<ListRemindersResponse>(remindersUrl, signal),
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
          fetchJsonOrEmptyList<ListGroupBalancesResponse>(
            `/api/groups/${encodedId}/balances`,
            signal,
          ),
          fetchJsonOrEmptyList<ListGroupDebtsResponse>(
            `/api/groups/${encodedId}/debts`,
            signal,
          ),
          fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
            `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`,
            signal,
          ),
          fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
            `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`,
            signal,
          ),
          fetchJsonOrEmptyList<ListSettlementsResponse>(
            `/api/settlements?groupId=${encodedId}&page=1&pageSize=50`,
            signal,
          ),
          fetchJsonOrEmptyList<ListBillingCyclesResponse>(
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
