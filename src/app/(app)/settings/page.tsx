import type { ReactNode } from "react";
import { headers } from "next/headers";
import { accountController } from "@/controllers/account.controller";
import { securitySessionsController } from "@/controllers/security-sessions.controller";
import { settlementHandlesController } from "@/controllers/settlement-handles.controller";
import { shellController } from "@/controllers/shell.controller";
import { userSettingsController } from "@/controllers/user-settings.controller";
import type { UserSettingResource } from "@/dto/user-settings";
import { RecordNotFoundError } from "@/lib/errors";
import { handleSsrError } from "@/lib/errors/ssr";
import { SPLIT_METHOD } from "@/types";
import { SettingsClient } from "./components/settings-client";
import type { SettingsProfileSummary } from "./utils/types";

async function loadOrFallback<T>(
  loader: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return fallback;
    }
    throw err;
  }
}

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
  let handlesResponse: Awaited<ReturnType<typeof settlementHandlesController.list>>;
  let securityResponse: Awaited<ReturnType<typeof securitySessionsController.list>>;
  let accountResponse: Awaited<ReturnType<typeof accountController.getStatus>>;
  let shellResponse: Awaited<ReturnType<typeof shellController.getContext>>;

  try {
    [
      userSettings,
      handlesResponse,
      securityResponse,
      accountResponse,
      shellResponse,
    ] = await Promise.all([
      loadOrFallback<UserSettingResource | null>(
        async (): Promise<UserSettingResource | null> =>
          (await userSettingsController.get()).data,
        null,
      ),
      loadOrFallback(() => settlementHandlesController.list(), { data: [] }),
      loadOrFallback(() => securitySessionsController.list(requestMeta), {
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
      }),
      loadOrFallback(() => accountController.getStatus(), {
        data: {
          canDelete: true,
          balances: [],
          unsettledGroups: [],
        },
      }),
      shellController.getContext({ includeNotifications: false }),
    ]);
  } catch (err) {
    handleSsrError(err);
  }

  const shellUser = shellResponse.data.user;
  const profileSummary: SettingsProfileSummary = {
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
      accountStatus={accountResponse.data}
      initialSecurity={securityResponse.data}
      groupCount={accountResponse.data.balances.length}
    />
  );
}
