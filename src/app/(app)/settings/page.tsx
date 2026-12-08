import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAccountStatusController } from "@/controllers/account.controller";
import {
  getSecuritySessionsController,
  getSettingsController,
} from "@/controllers/settings.controller";
import { isAppError } from "@/lib/errors";
import { SettingsClient } from "./components/SettingsClient";
import type { SettingsUserProfile } from "./components/types";

export default async function SettingsPage() {
  const requestHeaders = await headers();
  const requestMeta = {
    userAgent: requestHeaders.get("user-agent"),
    ipAddress:
      requestHeaders.get("x-forwarded-for") ||
      requestHeaders.get("x-real-ip") ||
      null,
    location:
      requestHeaders.get("x-vercel-ip-city") ||
      requestHeaders.get("cf-ipcity") ||
      null,
  };

  const [settingsSettled, accountSettled, securitySettled] =
    await Promise.allSettled([
      getSettingsController({ includeHandles: true }),
      getAccountStatusController(),
      getSecuritySessionsController(requestMeta),
    ]);

  if (
    settingsSettled.status === "rejected" &&
    isAppError(settingsSettled.reason) &&
    settingsSettled.reason.status === 401
  ) {
    redirect("/login?next=%2Fsettings");
  }

  const settingsData =
    settingsSettled.status === "fulfilled" ? settingsSettled.value.data : null;
  const profileResource = settingsData?.profile ?? null;

  const initialProfile: SettingsUserProfile = profileResource
    ? {
        ...profileResource,
        notificationPrefs: {
          new_expense_added: profileResource.notificationPrefs.newExpenseAdded,
          settlement_recorded:
            profileResource.notificationPrefs.settlementRecorded,
          cycle_close_reminder:
            profileResource.notificationPrefs.cycleCloseReminder,
          monthly_summary_digest:
            profileResource.notificationPrefs.monthlySummaryDigest,
        },
      }
    : {
        id: "",
        fullName: "LedgerSplit User",
        email: "",
        avatarUrl: null,
        phoneNumber: null,
        timezone: "America/Los_Angeles",
        displayCurrency: "USD",
        personalShareCapCents: null,
        autoIncludeInExpenses: true,
        notificationPrefs: {
          new_expense_added: true,
          settlement_recorded: true,
          cycle_close_reminder: true,
          monthly_summary_digest: true,
        },
        createdAt: new Date().toISOString(),
      };

  const loadError =
    settingsSettled.status === "rejected"
      ? settingsSettled.reason instanceof Error
        ? settingsSettled.reason.message
        : "Failed to load settings."
      : null;

  return (
    <SettingsClient
      initialProfile={initialProfile}
      initialSettlementHandles={settingsData?.settlementHandles ?? []}
      groupCount={settingsData?.groupCount ?? 0}
      balances={
        accountSettled.status === "fulfilled"
          ? accountSettled.value.data.balances
          : []
      }
      initialSecurity={
        securitySettled.status === "fulfilled"
          ? securitySettled.value.data
          : undefined
      }
      loadError={loadError}
    />
  );
}
