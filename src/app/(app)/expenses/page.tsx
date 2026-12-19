import { redirect } from "next/navigation";
import { billingCyclesController } from "@/controllers/billing-cycles.controller";
import { expensesController } from "@/controllers/expenses.controller";
import { fxController } from "@/controllers/fx.controller";
import { groupBalancesController } from "@/controllers/group-balances.controller";
import { groupCycleSummariesController } from "@/controllers/group-cycle-summaries.controller";
import { groupDebtsController } from "@/controllers/group-debts.controller";
import { groupMembersController } from "@/controllers/group-members.controller";
import { groupsController } from "@/controllers/groups.controller";
import { settlementsController } from "@/controllers/settlements.controller";
import { shellController } from "@/controllers/shell.controller";
import { handleSsrError } from "@/lib/errors/ssr";
import { loadOrEmptyList } from "@/lib/api/ssr-helpers";
import {
  getCurrentCycleSlug,
  isValidCycleSlug,
  stepCycleSlug,
} from "@/utils/cycles";
import { ExpensesClient } from "./components/expenses-client";

async function loadExpensesSsrData(options?: {
  groupId?: string;
  cycleSlug?: string;
}) {
  const currentCycleSlug =
    options?.cycleSlug && isValidCycleSlug(options.cycleSlug)
      ? options.cycleSlug
      : getCurrentCycleSlug();
  const prevCycleSlug = stepCycleSlug(currentCycleSlug, -1);
  const selectedGroupId =
    options?.groupId && options.groupId !== "all" ? options.groupId : undefined;

  const [shellRes, groupsRes, expensesRes] = await Promise.all([
    shellController.getContext({}),
    loadOrEmptyList(() => groupsController.list({ pageSize: 100 })),
    loadOrEmptyList(() =>
      expensesController.list({
        ...(selectedGroupId ? { groupId: selectedGroupId } : {}),
        cycleSlug: currentCycleSlug,
        page: 1,
        pageSize: 8,
      }),
    ),
  ]);

  const user = shellRes.data.user;
  if (!user) {
    redirect("/login");
  }

  const userDisplayCurrency = (
    user.displayCurrency ??
    user.baseCurrency ??
    "USD"
  )
    .trim()
    .toUpperCase();

  const activeGroups = groupsRes.data.filter((g) => g.status !== "ARCHIVED");

  const foreignCurrencies = Array.from(
    new Set(
      activeGroups
        .map((g) => g.baseCurrency.trim().toUpperCase())
        .filter((code) => code !== userDisplayCurrency),
    ),
  );

  const activeGroupIds = activeGroups.map((g) => g.id);
  const [
    balancesRes,
    debtsRes,
    summariesRes,
    prevSummariesRes,
    settlementsRes,
    billingCyclesRes,
    membersRes,
    fxResults,
  ] = await Promise.all([
    activeGroupIds.length > 0
      ? loadOrEmptyList(() => groupBalancesController.list())
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() => groupDebtsController.list())
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupCycleSummariesController.list({
            cycleSlug: currentCycleSlug,
          }),
        )
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupCycleSummariesController.list({
            cycleSlug: prevCycleSlug,
          }),
        )
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() =>
          settlementsController.list({ page: 1, pageSize: 200 }),
        )
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() => billingCyclesController.list({}))
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupMembersController.list({
            groupIds: activeGroupIds,
          }),
        )
      : Promise.resolve({ data: [] }),
    Promise.all(
      foreignCurrencies.map((from) =>
        fxController.getRate({ from, to: userDisplayCurrency }),
      ),
    ),
  ]);

  const membersByGroupId = new Map<
    string,
    Array<(typeof membersRes.data)[number]>
  >();
  for (const member of membersRes.data) {
    const existing = membersByGroupId.get(member.groupId);
    if (existing) {
      existing.push(member);
    } else {
      membersByGroupId.set(member.groupId, [member]);
    }
  }

  const initialGroups = activeGroups.map((group) => {
    const groupMembers = membersByGroupId.get(group.id) ?? [];
    const currentMember = groupMembers.find((m) => m.isCurrentUser);
    return {
      id: group.id,
      name: group.name,
      slug: group.slug,
      status: group.status,
      baseCurrency: group.baseCurrency,
      splitMode: group.splitMode,
      operationalBudgetCents: group.operationalBudgetCents,
      billingCycleAnchorDay: group.billingCycleAnchorDay,
      cycleResetDay: group.cycleResetDay,
      autoSettleOnReset: true,
      currentUserRole: group.currentUserRole,
      currentUserStatus: currentMember?.status ?? null,
      members: groupMembers.map((m) => ({
        userId: m.userId,
        fullName: m.user.fullName,
        avatarUrl: m.user.avatarUrl,
        status: m.status,
      })),
    };
  });

  const initialFxRates: Record<string, number> = {};
  for (const fxRes of fxResults) {
    initialFxRates[fxRes.data.from.toUpperCase()] = fxRes.data.rate;
  }

  return {
    currentUserId: user.id,
    userBaseCurrency: userDisplayCurrency,
    personalShareCapCents: user.personalShareCapCents ?? null,
    initialGroups,
    initialExpenses: expensesRes.data,
    initialBalances: balancesRes.data,
    initialDebts: debtsRes.data,
    initialCycleSummaries: summariesRes.data,
    initialPrevCycleSummaries: prevSummariesRes.data,
    initialSettlements: settlementsRes.data,
    initialBillingCycles: billingCyclesRes.data,
    initialFxRates,
    initialPagination: expensesRes.meta?.pagination,
  };
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams?: Promise<{ group?: string; cycle?: string }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  let data: Awaited<ReturnType<typeof loadExpensesSsrData>>;
  try {
    data = await loadExpensesSsrData({
      groupId: params?.group,
      cycleSlug: params?.cycle,
    });
  } catch (err) {
    handleSsrError(err);
  }

  return <ExpensesClient {...data} loadError={null} />;
}
