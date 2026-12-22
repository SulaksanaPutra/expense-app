import type { ReactNode } from "react";
import { headers } from "next/headers";
import { groupBalancesController } from "@/controllers/group-balances.controller";
import { groupsController } from "@/controllers/groups.controller";
import { securitySessionsController } from "@/controllers/security-sessions.controller";
import { settlementHandlesController } from "@/controllers/settlement-handles.controller";
import { shellController } from "@/controllers/shell.controller";
import { userSettingsController } from "@/controllers/user-settings.controller";
import type { UserSettingResource } from "@/dto/user-settings";
import { handleSsrError } from "@/lib/errors/ssr";
import { RecordNotFoundError, UnauthenticatedError } from "@/lib/errors";
import { loadOrEmptyList } from "@/lib/api/ssr-helpers";

async function loadSettingOrFallback<T>(
  loader: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) return fallback;
    throw err;
  }
}
import { SPLIT_METHOD } from "@/types";
import { SettingsClient } from "./components/settings-client";
import { computeAccountBalances } from "./utils/constants";

export default async function SettingsPage(): Promise<ReactNode> {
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

  let userSettings: UserSettingResource | null;
  let handlesResponse: Awaited<
    ReturnType<typeof settlementHandlesController.list>
  >;
  let securityResponse: Awaited<
    ReturnType<typeof securitySessionsController.list>
  >;
  let balancesResponse: Awaited<
    ReturnType<typeof groupBalancesController.listByUser>
  >;
  let groupsResponse: Awaited<ReturnType<typeof groupsController.list>> | { data: never[] };
  let shellResponse: Awaited<ReturnType<typeof shellController.getContext>>;

  try {
    [
      userSettings,
      handlesResponse,
      securityResponse,
      balancesResponse,
      groupsResponse,
      shellResponse,
    ] = await Promise.all([
      loadSettingOrFallback(
        () => userSettingsController.get().then((res) => res.data),
        null,
      ),
      loadOrEmptyList(() => settlementHandlesController.list()),
      loadSettingOrFallback(
        () => securitySessionsController.list(requestMeta),
        {
          data: {
            sso: {
              googleConnected: false,
              email: "",
              providerLabel: "Google",
              statusLabel: "Not connected",
              twoFactorEnforced: false,
            },
            passkeys: [],
            sessions: [],
          },
        },
      ),
      loadOrEmptyList(() => groupBalancesController.listByUser()),
      loadOrEmptyList(() => groupsController.list({ pageSize: 100 })),
      shellController.getContext({}),
    ]);
  } catch (err) {
    handleSsrError(err);
  }

  const accountStatus = computeAccountBalances(
    balancesResponse.data,
    groupsResponse.data,
  );

  const shellUser = shellResponse.data.user;
  const profileSummary = {
    id: shellUser?.id ?? userSettings?.userId ?? "",
    fullName: shellUser?.fullName ?? "LedgerSplit User",
    email: shellUser?.email ?? securityResponse.data.sso.email ?? "",
    avatarUrl: shellUser?.avatarUrl ?? null,
    displayCurrency:
      shellUser?.displayCurrency ?? shellUser?.baseCurrency ?? "USD",
    personalShareCapCents: shellUser?.personalShareCapCents ?? null,
  };

  const initialUserSettings: UserSettingResource = userSettings ?? {
    userId: profileSummary.id,
    autoIncludeInExpenses: true,
    notificationPrefs: {
      newExpenseAdded: true,
      settlementRecorded: true,
      cycleCloseReminder: true,
      monthlySummaryDigest: false,
      smsNudgesOptIn: false,
      autoSettlementReminders: true,
      defaultSplitMethod: SPLIT_METHOD.EQUAL,
    },
    updatedAt: new Date().toISOString(),
  };

  return (
    <SettingsClient
      profileSummary={profileSummary}
      initialUserSettings={initialUserSettings}
      initialSettlementHandles={handlesResponse.data}
      accountStatus={accountStatus}
      initialSecurity={securityResponse.data}
      groupCount={accountStatus.balances.length}
    />
  );
}
