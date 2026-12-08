import { DashboardClient } from "./components/DashboardClient";
import { requireAuthenticatedUser } from "@/lib/auth/guards";
import { loadExpensesPage } from "@/services/expenses";

export default async function DashboardPage() {
  const user = await requireAuthenticatedUser("/dashboard");
  const data = await loadExpensesPage(user.id);

  return (
    <DashboardClient
      initialExpenses={data.expenses}
      currentUserId={data.currentUserId}
      userBaseCurrency={data.userBaseCurrency}
      initialGroups={data.groups}
      initialSettlements={data.settlements}
      initialBillingCycles={data.billingCycles}
      initialReminderCooldowns={data.reminderCooldowns}
      loadError={data.loadError}
    />
  );
}
