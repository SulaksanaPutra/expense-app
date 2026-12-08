import { ExpensesClient } from "./components/ExpensesClient";
import { requireAuthenticatedUser } from "@/lib/auth/guards";
import { loadExpensesPage } from "@/services/expenses";

export default async function ExpensesPage() {
  const user = await requireAuthenticatedUser("/expenses");
  const data = await loadExpensesPage(user.id);

  return (
    <ExpensesClient
      currentUserId={data.currentUserId}
      userBaseCurrency={data.userBaseCurrency}
      personalShareCapCents={data.personalShareCapCents}
      initialGroups={data.groups}
      initialExpenses={data.expenses}
      initialSettlements={data.settlements}
      initialBillingCycles={data.billingCycles}
      loadError={data.loadError}
    />
  );
}
