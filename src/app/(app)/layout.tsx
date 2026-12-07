import * as React from "react";
import { AppShell } from "@/components/shell";
import type { LoadShellContextOutput } from "@/dto/shell";
import { getAuthenticatedUser } from "@/lib/auth/guards";
import { loadShellContext } from "@/services/shell";

const getCachedShellContext = React.cache(
  async function getCachedShellContext(): Promise<LoadShellContextOutput> {
    const authUser = await getAuthenticatedUser();
    if (!authUser) {
      return { user: null, groups: [], notifications: [] };
    }

    return loadShellContext({
      actorUserId: authUser.id,
      email: authUser.email,
      fullName:
        typeof authUser.user_metadata?.full_name === "string"
          ? authUser.user_metadata.full_name
          : undefined,
      avatarUrl:
        typeof authUser.user_metadata?.avatar_url === "string"
          ? authUser.user_metadata.avatar_url
          : null,
    });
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
