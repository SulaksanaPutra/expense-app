import { stepCycleSlugSafe } from "@/app/(app)/dashboard/utils/dashboard-cycles";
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

  const singleGroupId = groupIds.length === 1 ? groupIds[0] : null;
  const encSingleId = singleGroupId ? encodeURIComponent(singleGroupId) : null;
  const balancesUrl = encSingleId
    ? `/api/groups/${encSingleId}/balances`
    : "/api/group-balances/active";
  const debtsUrl = encSingleId
    ? `/api/groups/${encSingleId}/debts`
    : "/api/group-debts";
  const summariesUrl = encSingleId
    ? `/api/groups/${encSingleId}/cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`
    : `/api/group-cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`;
  const prevSummariesUrl = encSingleId
    ? `/api/groups/${encSingleId}/cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`
    : `/api/group-cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`;
  const settlementsUrl = encSingleId
    ? `/api/settlements?groupId=${encSingleId}&page=1&pageSize=50`
    : "/api/settlements?page=1&pageSize=100";
  const billingCyclesUrl = encSingleId
    ? `/api/billing-cycles?groupId=${encSingleId}`
    : "/api/billing-cycles";

  const [
    expensesRes,
    remindersRes,
    balancesRes,
    debtsRes,
    summariesRes,
    prevSummariesRes,
    settlementsRes,
    billingCyclesRes,
  ] = await Promise.all([
    fetchJsonOrEmptyList<ListExpensesResponse>(
      `/api/expenses?${expensesQs.toString()}`,
      signal,
    ),
    fetchJsonOrEmptyList<ListRemindersResponse>(remindersUrl, signal),
    groupIds.length > 0
      ? fetchJsonOrEmptyList<ListGroupBalancesResponse>(balancesUrl, signal)
      : Promise.resolve({ data: [] }),
    groupIds.length > 0
      ? fetchJsonOrEmptyList<ListGroupDebtsResponse>(debtsUrl, signal)
      : Promise.resolve({ data: [] }),
    groupIds.length > 0
      ? fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
          summariesUrl,
          signal,
        )
      : Promise.resolve({ data: [] }),
    groupIds.length > 0
      ? fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
          prevSummariesUrl,
          signal,
        )
      : Promise.resolve({ data: [] }),
    groupIds.length > 0
      ? fetchJsonOrEmptyList<ListSettlementsResponse>(settlementsUrl, signal)
      : Promise.resolve({ data: [] }),
    groupIds.length > 0
      ? fetchJsonOrEmptyList<ListBillingCyclesResponse>(
          billingCyclesUrl,
          signal,
        )
      : Promise.resolve({ data: [] }),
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
    balances: balancesRes.data,
    debts: debtsRes.data,
    cycleSummaries: summariesRes.data,
    prevCycleSummaries: prevSummariesRes.data,
    settlements: settlementsRes.data,
    billingCycles: billingCyclesRes.data,
    reminderCooldowns: nextReminders,
  };
}
