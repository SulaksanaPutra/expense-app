"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { OnboardingProvider } from "@/components/shared/onboarding/OnboardingContext";
import { TourSpotlightOverlay } from "@/components/shared/onboarding/TourSpotlightOverlay";
import { CurrentUserAvatarProvider } from "@/components/ui/Avatar";
import { ActiveGroupProvider } from "./ActiveGroupContext";
import { FloatingAiHelper } from "./FloatingAiHelper";
import { MobileBottomNav } from "./MobileBottomNav";
import { PageSnapshotProvider } from "./PageSnapshotContext";
import { useIsDesktop } from "./hooks/useIsDesktop";
import { MobileDrawer, Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import type { NotificationResource } from "@/dto/notifications";
import type { ShellGroupResource, ShellUserResource } from "@/dto/shell";

export interface AppShellProps {
  groups: Array<ShellGroupResource & { members?: Array<{ id: string; fullName: string; email?: string; avatarUrl?: string | null; sharePercentage?: number; shareUnits?: number }>; allowAnyMemberAddExpense?: boolean; requireReceiptOver100?: boolean }>;
  user?: (ShellUserResource & { autoIncludeInExpenses?: boolean; receiptStorageUsedBytes?: number }) | null;
  initialGroupId?: string;
  initialCycle?: string;
  initialNotifications?: Array<Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>>;
  onAddExpense?: () => void;
  children: React.ReactNode;
}

export function AppShell({
  groups,
  user = null,
  initialGroupId,
  initialCycle,
  initialNotifications,
  onAddExpense,
  children,
}: AppShellProps) {
  const mobileMenuButtonRef = React.useRef<HTMLButtonElement>(null);
  const isDesktop = useIsDesktop();
  const pathname = usePathname();

  const avatarUser = React.useMemo(
    () =>
      user
        ? {
            id: user.id,
            name: user.fullName,
            email: user.email,
            avatarUrl: user.avatarUrl,
          }
        : null,
    [user],
  );

  return (
    <ActiveGroupProvider
      groups={groups}
      user={user}
      initialGroupId={initialGroupId}
      initialCycle={initialCycle}
      initialNotifications={initialNotifications}
      onAddExpense={onAddExpense}
    >
      <PageSnapshotProvider>
      <CurrentUserAvatarProvider user={avatarUser}>
      <OnboardingProvider userId={user?.id}>
      <div className="flex min-h-dvh w-full overflow-x-clip bg-surface text-on-surface">
        <a
          id="skip-to-main-content-link"
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-pill focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-on-primary focus:shadow-md"
        >
          Skip to main content
        </a>
        <Sidebar />
        <MobileDrawer returnFocusRef={mobileMenuButtonRef} />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar mobileMenuButtonRef={mobileMenuButtonRef} />
          <main id="main-content" className="w-full min-w-0 flex-1">
            <div className="mx-auto w-full max-w-7xl px-4 py-4 pb-24 lg:px-8 lg:py-8 lg:pb-8">
              <div key={pathname} className="motion-route-enter">
                {children}
              </div>
            </div>
          </main>
        </div>
        {!isDesktop && <MobileBottomNav />}
      </div>
      <FloatingAiHelper />
      <TourSpotlightOverlay />
      </OnboardingProvider>
      </CurrentUserAvatarProvider>
      </PageSnapshotProvider>
    </ActiveGroupProvider>
  );
}
