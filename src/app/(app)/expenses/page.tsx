import { notFound, redirect } from "next/navigation";
import {
  loadDashboardPageController,
  type DashboardPageViewData,
} from "@/controllers/dashboard.controller";
import { isAppError } from "@/lib/errors";
import { ExpensesClient } from "./components/ExpensesClient";

export default async function ExpensesPage() {
  let viewData: DashboardPageViewData | null = null;
  let loadError: string | null = null;

  try {
    viewData = await loadDashboardPageController({ page: 1, pageSize: 8 });
  } catch (err) {
    if (isAppError(err) && err.status === 401) {
      redirect("/login");
    }
    if (isAppError(err) && err.status === 404) {
      notFound();
    }
    loadError = isAppError(err) ? err.message : "Unable to load expenses.";
  }

  if (!viewData) {
    return (
      <ExpensesClient
        currentUserId=""
        userBaseCurrency="USD"
        personalShareCapCents={null}
        initialGroups={[]}
        initialExpenses={[]}
        initialSettlements={[]}
        initialBillingCycles={[]}
        loadError={loadError}
      />
    );
  }

  const {
    response,
    currentUserId,
    userBaseCurrency,
    personalShareCapCents,
    groups,
  } = viewData;
  const payload = response.data;

  return (
    <ExpensesClient
      currentUserId={currentUserId}
      userBaseCurrency={userBaseCurrency}
      personalShareCapCents={personalShareCapCents}
      initialGroups={groups}
      initialExpenses={payload.recentExpenses}
      initialSettlements={payload.settlements}
      initialBillingCycles={payload.billingCycles}
      initialSummary={payload.summary}
      initialSimplifiedDebts={payload.simplifiedDebts}
      initialPagination={response.meta?.pagination}
      loadError={null}
    />
  );
}
