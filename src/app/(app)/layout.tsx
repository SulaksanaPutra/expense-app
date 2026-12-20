import * as React from "react";
import { AppShell } from "@/components/shell/app-shell";
import { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import { UnauthenticatedError } from "@/lib/errors";
import { handleSsrError } from "@/lib/errors/ssr";
import {
  getCachedGroupsList,
  getCachedNotificationsList,
  getCachedShellContext,
  getCachedUserSettings,
} from "@/app/(app)/utils/cached-loaders";

async function resolveOptionalGroupsList() {
  try {
    return (await getCachedGroupsList(100)).data;
  } catch (err) {
    if (err instanceof UnauthenticatedError) {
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
          getCachedShellContext(),
          resolveOptionalGroupsList(),
          getCachedUserSettings(),
          getCachedNotificationsList(25),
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
