import * as React from "react";
import { AppShell } from "@/components/shell";
import { getShellContextController } from "@/controllers/shell.controller";
import type { ShellContextResource } from "@/dto/shell";

const getCachedShellContext = React.cache(
  async function getCachedShellContext(): Promise<ShellContextResource> {
    const result = await getShellContextController();
    if (!result.ok) {
      return { user: null, groups: [], notifications: [] };
    }
    return result.data.data;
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
      <AppShell groups={groups} user={user} initialNotifications={notifications}>
        {children}
      </AppShell>
    </React.Suspense>
  );
}
