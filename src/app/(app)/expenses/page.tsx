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

  const [perGroupResults, fxResults] = await Promise.all([
    Promise.all(
      activeGroups.map(async (group) => {
        const [
          balancesRes,
          debtsRes,
          summariesRes,
          prevSummariesRes,
          settlementsRes,
          billingCyclesRes,
          membersRes,
        ] = await Promise.all([
          loadOrEmptyList(() =>
            groupBalancesController.list({ groupId: group.id }),
          ),
          loadOrEmptyList(() =>
            groupDebtsController.list({ groupId: group.id }),
          ),
          loadOrEmptyList(() =>
            groupCycleSummariesController.list({
              groupId: group.id,
              cycleSlug: currentCycleSlug,
            }),
          ),
          loadOrEmptyList(() =>
            groupCycleSummariesController.list({
              groupId: group.id,
              cycleSlug: prevCycleSlug,
            }),
          ),
          loadOrEmptyList(() =>
            settlementsController.list({
              groupId: group.id,
              page: 1,
              pageSize: 50,
            }),
          ),
          loadOrEmptyList(() =>
            billingCyclesController.list({ groupId: group.id }),
          ),
          loadOrEmptyList(() =>
            groupMembersController.list({ groupId: group.id }),
          ),
        ]);

        const currentMember = membersRes.data.find((m) => m.isCurrentUser);
        const ledgerGroup = {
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
          members: membersRes.data.map((m) => ({
            userId: m.userId,
            fullName: m.user.fullName,
            avatarUrl: m.user.avatarUrl,
            status: m.status,
          })),
        };

        return {
          ledgerGroup,
          balances: balancesRes.data,
          debts: debtsRes.data,
          cycleSummaries: summariesRes.data,
          prevCycleSummaries: prevSummariesRes.data,
          settlements: settlementsRes.data,
          billingCycles: billingCyclesRes.data,
        };
      }),
    ),
    Promise.all(
      foreignCurrencies.map((from) =>
        fxController.getRate({ from, to: userDisplayCurrency }),
      ),
    ),
  ]);

  const initialFxRates: Record<string, number> = {};
  for (const fxRes of fxResults) {
    initialFxRates[fxRes.data.from.toUpperCase()] = fxRes.data.rate;
  }

  return {
    currentUserId: user.id,
    userBaseCurrency: userDisplayCurrency,
    personalShareCapCents: user.personalShareCapCents ?? null,
    initialGroups: perGroupResults.map((r) => r.ledgerGroup),
    initialExpenses: expensesRes.data,
    initialBalances: perGroupResults.flatMap((r) => r.balances),
    initialDebts: perGroupResults.flatMap((r) => r.debts),
    initialCycleSummaries: perGroupResults.flatMap((r) => r.cycleSummaries),
    initialPrevCycleSummaries: perGroupResults.flatMap(
      (r) => r.prevCycleSummaries,
    ),
    initialSettlements: perGroupResults.flatMap((r) => r.settlements),
    initialBillingCycles: perGroupResults.flatMap((r) => r.billingCycles),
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
