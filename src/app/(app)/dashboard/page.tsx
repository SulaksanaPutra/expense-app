import { redirect } from "next/navigation";
import { loadDashboardPageController } from "@/controllers/dashboard.controller";
import { DashboardClient } from "./components/DashboardClient";

export default async function DashboardPage() {
  const result = await loadDashboardPageController();
  if (!result.ok) {
    if (result.status === 401) {
      redirect("/login");
    }
    return (
      <DashboardClient
        initialExpenses={[]}
        currentUserId=""
        userBaseCurrency="USD"
        initialGroups={[]}
        initialSettlements={[]}
        initialBillingCycles={[]}
        initialReminderCooldowns={[]}
        loadError={result.error}
      />
    );
  }

  const { response, currentUserId, userBaseCurrency, groups } = result.data;
  const payload = response.data;

  return (
    <DashboardClient
      initialExpenses={payload.recentExpenses}
      currentUserId={currentUserId}
      userBaseCurrency={userBaseCurrency}
      initialGroups={groups}
      initialSettlements={payload.settlements}
      initialBillingCycles={payload.billingCycles}
      initialReminderCooldowns={[]}
      initialSummary={payload.summary}
      initialSimplifiedDebts={payload.simplifiedDebts}
      loadError={null}
    />
  );
}
