import * as React from "react";
import { AppShell } from "@/components/shell/app-shell";
import { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import { groupsController } from "@/controllers/groups.controller";
import { notificationsController } from "@/controllers/notifications.controller";
import { shellController } from "@/controllers/shell.controller";
import { userSettingsController } from "@/controllers/user-settings.controller";
import type { UserSettingResource } from "@/dto/user-settings";
import { RecordNotFoundError, UnauthenticatedError } from "@/lib/errors";
import { handleSsrError } from "@/lib/errors/ssr";

async function resolveOptionalList<T>(
  loader: () => Promise<{ data: T[] }>,
): Promise<T[]> {
  try {
    const result = await loader();
    return result.data;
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

const getCachedShellContext = React.cache(
  async function getCachedShellContext(): Promise<
    ReturnType<typeof composeShellState>
  > {
    try {
      const [shellRes, groups, userSettings, notifications] = await Promise.all(
        [
          shellController.getContext({}),
          resolveOptionalList(() => groupsController.list({ pageSize: 100 })),
          (async (): Promise<UserSettingResource | null> => {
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
          })(),
          resolveOptionalList(() =>
            notificationsController.list({ limit: 25 }),
          ),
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
  const { user, groups, notifications } = await getCachedShellContext();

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
