import { notFound, redirect } from "next/navigation";
import {
  loadDashboardPageController,
  type DashboardPageViewData,
} from "@/controllers/dashboard.controller";
import { isAppError } from "@/lib/errors";
import { DashboardClient } from "./components/DashboardClient";

export default async function DashboardPage() {
  let viewData: DashboardPageViewData | null = null;
  let loadError: string | null = null;

  try {
    viewData = await loadDashboardPageController();
  } catch (err) {
    if (isAppError(err) && err.status === 401) {
      redirect("/login");
    }
    if (isAppError(err) && err.status === 404) {
      notFound();
    }
    loadError = isAppError(err) ? err.message : "Unable to load dashboard.";
  }

  if (!viewData) {
    return (
      <DashboardClient
        initialExpenses={[]}
        currentUserId=""
        userBaseCurrency="USD"
        initialGroups={[]}
        initialSettlements={[]}
        initialBillingCycles={[]}
        initialReminderCooldowns={[]}
        loadError={loadError}
      />
    );
  }

  const { response, currentUserId, userBaseCurrency, groups } = viewData;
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
