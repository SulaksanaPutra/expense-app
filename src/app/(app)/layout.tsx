import * as React from "react";
import { AppShell } from "@/components/shell/app-shell";
import { shellController } from "@/controllers/shell.controller";
import type { ShellContextResource } from "@/dto/shell";
import { handleSsrError } from "@/lib/errors/ssr";

const getCachedShellContext = React.cache(
  async function getCachedShellContext(): Promise<ShellContextResource> {
    try {
      const result = await shellController.getContext({});
      return result.data;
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
      <AppShell groups={groups} user={user} initialNotifications={notifications}>
        {children}
      </AppShell>
    </React.Suspense>
  );
}
