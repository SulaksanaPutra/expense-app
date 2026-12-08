import { redirect } from "next/navigation";
import { loadDashboardPageController } from "@/controllers/dashboard.controller";
import { ExpensesClient } from "./components/ExpensesClient";

export default async function ExpensesPage() {
  const result = await loadDashboardPageController({ page: 1, pageSize: 8 });
  if (!result.ok) {
    if (result.status === 401) {
      redirect("/login");
    }
    return (
      <ExpensesClient
        currentUserId=""
        userBaseCurrency="USD"
        personalShareCapCents={null}
        initialGroups={[]}
        initialExpenses={[]}
        initialSettlements={[]}
        initialBillingCycles={[]}
        loadError={result.error}
      />
    );
  }

  const {
    response,
    currentUserId,
    userBaseCurrency,
    personalShareCapCents,
    groups,
  } = result.data;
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
