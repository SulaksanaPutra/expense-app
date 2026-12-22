import * as React from "react";
import { AppShell } from "@/components/shell/app-shell";
import { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import { groupsController } from "@/controllers/groups.controller";
import { notificationsController } from "@/controllers/notifications.controller";
import { shellController } from "@/controllers/shell.controller";
import { userSettingsController } from "@/controllers/user-settings.controller";
import { loadOrEmptyList } from "@/lib/api/ssr-helpers";
import { RecordNotFoundError, UnauthenticatedError } from "@/lib/errors";
import { handleSsrError } from "@/lib/errors/ssr";

async function resolveOptionalGroupsList() {
  try {
    return (await loadOrEmptyList(() => groupsController.list({ pageSize: 100 }))).data;
  } catch (err) {
    if (err instanceof UnauthenticatedError) {
      return [];
    }
    throw err;
  }
}

async function resolveOptionalUserSettings() {
  try {
    return (await userSettingsController.get()).data;
  } catch (err) {
    if (
      err instanceof RecordNotFoundError ||
      err instanceof UnauthenticatedError
    ) {
      return null;
    }
    throw err;
  }
}

async function resolveOptionalNotificationsList() {
  try {
    return (await notificationsController.list({ limit: 25 })).data;
  } catch (err) {
    if (
      err instanceof RecordNotFoundError ||
      err instanceof UnauthenticatedError
    ) {
      return [];
    }
    throw err;
  }
}

const getCachedLayoutShellState = React.cache(
  async function getCachedLayoutShellState(): Promise<
    ReturnType<typeof composeShellState>
  > {
    try {
      const [shellRes, groups, userSettings, notifications] = await Promise.all(
        [
          shellController.getContext({}),
          resolveOptionalGroupsList(),
          resolveOptionalUserSettings(),
          resolveOptionalNotificationsList(),
        ],
      );

      return composeShellState({
        shell: shellRes.data,
        groups,
        userSettings,
        notifications,
      });
    } catch (err) {
      handleSsrError(err);
    }
  },
);

export default async function AuthenticatedAppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { user, groups, notifications } = await getCachedLayoutShellState();

  return (
    <React.Suspense
      fallback={<div className="min-h-screen w-full bg-surface" />}
    >
      <AppShell
        groups={groups}
        user={user}
        initialNotifications={notifications}
      >
        {children}
      </AppShell>
    </React.Suspense>
  );
}
