"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  Keyboard,
  LogOut,
  Settings,
  Sparkles,
  User,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ToastItemProps } from "@/components/ui/toast";
import { getRouteTourScope } from "@/components/shared/utils/tour-steps";
import { useOnboarding } from "@/components/shared/onboarding-context";
import {
  exportMonthlyLedger,
  formatCurrencyBadge,
  signOutAccount,
} from "./utils/account-menu-helpers";
import { useActiveGroup } from "./active-group-context";

export interface AccountMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBeforeOpen?: () => void;
  routeTourScope: ReturnType<typeof getRouteTourScope>;
  onPushToast: (toast: Omit<ToastItemProps, "id">) => void;
}

export function AccountMenu({
  open,
  onOpenChange,
  onBeforeOpen,
  routeTourScope,
  onPushToast,
}: AccountMenuProps) {
  const router = useRouter();
  const { startTour } = useOnboarding();
  const {
    activeGroupId,
    activeGroup,
    cycle,
    user,
    buildNavHref,
    setSearchOpen,
  } = useActiveGroup();

  const containerRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRefCallback = React.useCallback(
    (menu: HTMLDivElement | null) => {
      if (!menu) return;

      const items = Array.from(
        menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
      );
      items[0]?.focus();

      const handleOutside = (event: MouseEvent) => {
        if (
          containerRef.current &&
          !containerRef.current.contains(event.target as Node)
        ) {
          onOpenChange(false);
        }
      };

      const handleKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onOpenChange(false);
          queueMicrotask(() => buttonRef.current?.focus());
          return;
        }
        if (event.key === "Tab") {
          onOpenChange(false);
          return;
        }
        const menuItems = Array.from(
          menu.querySelectorAll<HTMLElement>(
            '[role="menuitem"]:not([disabled])',
          ),
        );
        if (menuItems.length === 0) return;
        const currentIndex = menuItems.indexOf(
          document.activeElement as HTMLElement,
        );
        if (event.key === "ArrowDown") {
          event.preventDefault();
          menuItems[
            currentIndex === -1 ? 0 : (currentIndex + 1) % menuItems.length
          ]?.focus();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          menuItems[
            currentIndex <= 0 ? menuItems.length - 1 : currentIndex - 1
          ]?.focus();
        } else if (event.key === "Home") {
          event.preventDefault();
          menuItems[0]?.focus();
        } else if (event.key === "End") {
          event.preventDefault();
          menuItems[menuItems.length - 1]?.focus();
        }
      };

      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleKey);
      return () => {
        document.removeEventListener("mousedown", handleOutside);
        document.removeEventListener("keydown", handleKey);
      };
    },
    [onOpenChange],
  );

  const fullName = user?.fullName?.trim() || user?.email || "LedgerSplit User";
  const email = user?.email?.trim() || "";
  const defaultCurrencyLabel = formatCurrencyBadge(
    user?.displayCurrency || user?.baseCurrency || "USD",
  );

  return (
    <div ref={containerRef} className="relative">
      <Button
        id="topbar-account-menu-button"
        ref={buttonRef}
        type="button"
        variant="icon-circle"
        size="sm"
        aria-label="User profile menu"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? "topbar-account-menu" : undefined}
        onClick={() => {
          onBeforeOpen?.();
          onOpenChange(!open);
        }}
        className="h-11 w-11 min-h-11 min-w-11 sm:h-9 sm:w-9 sm:min-h-9 sm:min-w-9 px-0 py-0 border-transparent bg-transparent hover:bg-transparent"
      >
        <Avatar
          name={fullName}
          src={user?.avatarUrl}
          size="md"
          toneClassName="bg-primary-container text-on-primary"
          className="h-8 w-8 text-label-sm sm:h-9 sm:w-9 sm:text-body-sm"
        />
      </Button>

      {open && (
        <div
          id="topbar-account-menu"
          ref={menuRefCallback}
          role="menu"
          aria-label="User account menu"
          className="motion-popover-in fixed inset-x-3 top-17 z-40 popover-viewport-max-h overflow-y-auto rounded-card border border-hairline bg-surface-container-lowest shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-72 sm:max-h-96"
        >
          <div className="flex items-center gap-3 border-b border-divider-soft p-4">
            <Avatar
              name={fullName}
              src={user?.avatarUrl}
              size="md"
              toneClassName="bg-primary-container text-on-primary"
              className="h-10 w-10 text-body-sm"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-tight text-on-surface">
                {fullName}
              </p>
              {email && (
                <p className="mt-0.5 truncate text-xs leading-tight text-outline">
                  {email}
                </p>
              )}
            </div>
          </div>

          <Card
            variant="sub-card"
            padding="none"
            className="mx-3 mt-3 flex items-center justify-between rounded-panel border-hairline bg-surface px-3 py-2.5 text-xs"
          >
            <span className="font-medium text-outline">Display Currency</span>
            <span className="font-semibold text-on-surface tabular-nums">
              {defaultCurrencyLabel}
            </span>
          </Card>

          <div className="mt-1 flex flex-col gap-0.5 p-2">
            <Button
              id="topbar-account-profile-menuitem"
              type="button"
              role="menuitem"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                router.push(buildNavHref("/settings"));
              }}
              leftIcon={
                <User
                  className="h-4.5 w-4.5 shrink-0 text-outline"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              className="min-h-11 sm:min-h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
            >
              Account &amp; Profile
            </Button>

            <Button
              id="topbar-account-settings-menuitem"
              type="button"
              role="menuitem"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                router.push(buildNavHref("/settings"));
              }}
              leftIcon={
                <Settings
                  className="h-4.5 w-4.5 shrink-0 text-outline"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              className="min-h-11 sm:min-h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
            >
              Settings
            </Button>

            <Button
              id="topbar-account-shortcuts-menuitem"
              type="button"
              role="menuitem"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                setSearchOpen(true);
              }}
              leftIcon={
                <Keyboard
                  className="h-4.5 w-4.5 shrink-0 text-outline"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              rightIcon={
                <kbd className="rounded-xs border border-hairline bg-surface-container-lowest px-1.5 py-0.5 font-mono text-label-sm font-medium text-outline">
                  ⌘K
                </kbd>
              }
              className="min-h-11 sm:min-h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
            >
              <span className="min-w-0 flex-1 truncate text-left">
                Keyboard Shortcuts{" "}
                <span className="font-normal text-outline">· Quick Search</span>
              </span>
            </Button>

            <Button
              id="topbar-account-export-menuitem"
              type="button"
              role="menuitem"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                void exportMonthlyLedger({
                  activeGroupId,
                  activeGroupName: activeGroup?.name,
                  cycle,
                  onPushToast,
                });
              }}
              leftIcon={
                <Download
                  className="h-4.5 w-4.5 shrink-0 text-outline"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              className="min-h-11 sm:min-h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
            >
              Export Monthly Ledger
            </Button>

            {routeTourScope && (
              <Button
                id="topbar-account-tour-menuitem"
                type="button"
                role="menuitem"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  startTour(routeTourScope);
                }}
                leftIcon={
                  <Sparkles
                    className="h-4.5 w-4.5 shrink-0 text-outline"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                }
                className="min-h-11 sm:min-h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
              >
                Page Guide
              </Button>
            )}
          </div>

          <div className="mx-2 my-1 border-t border-divider-soft" />

          <div className="p-2 pt-1 pb-safe-footer">
            <Button
              id="topbar-account-signout-menuitem"
              type="button"
              role="menuitem"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                void signOutAccount(onPushToast);
              }}
              leftIcon={
                <LogOut
                  className="h-4.5 w-4.5 shrink-0 text-error"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              className="min-h-11 sm:min-h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-error hover:bg-error-container/40 focus:bg-error-container/40 hover:text-error active:scale-100"
            >
              Sign Out
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
