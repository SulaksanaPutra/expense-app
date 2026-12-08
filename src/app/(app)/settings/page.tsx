import { headers } from "next/headers";
import { SettingsClient } from "./components/SettingsClient";
import { requireAuthenticatedUser } from "@/lib/auth/guards";
import { loadSettingsPageContext } from "@/services/settings";

export default async function SettingsPage() {
  const user = await requireAuthenticatedUser("/settings");
  const requestHeaders = await headers();

  const settingsContext = await loadSettingsPageContext({
    user,
    requestMeta: {
      userAgent: requestHeaders.get("user-agent"),
      ipAddress:
        requestHeaders.get("x-forwarded-for") ||
        requestHeaders.get("x-real-ip") ||
        null,
      location:
        requestHeaders.get("x-vercel-ip-city") ||
        requestHeaders.get("cf-ipcity") ||
        null,
    },
  });

  return (
    <SettingsClient
      initialProfile={settingsContext.profile}
      initialSettlementHandles={settingsContext.settlementHandles}
      groupCount={settingsContext.groupCount}
      balances={settingsContext.balances}
      initialSecurity={settingsContext.security}
      loadError={settingsContext.loadError}
    />
  );
}
