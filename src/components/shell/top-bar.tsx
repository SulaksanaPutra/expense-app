"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Plus,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ToastContainer } from "@/components/ui/toast";
import type { ToastItemProps } from "@/components/ui/toast";
import { AddEditExpenseModal } from "@/components/shared/add-edit-expense-modal";
import { getRouteTourScope } from "@/components/shared/utils/tour-steps";
import { useOnboarding } from "@/components/shared/onboarding-context";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import {
  formatCycleLabel,
  getCurrentCycleSlug,
  parseCycleParam,
  stepCycleSlug,
} from "@/utils/url-state";
import { AccountMenu } from "./account-menu";
import { useActiveGroup } from "./active-group-context";
import { GlobalSearchDialog } from "./global-search-dialog";
import { NotificationBell } from "./notification-bell";
import { useIsDesktop } from "./hooks/use-is-desktop";

function getCyclePickerOptions(
  activeCycle: string,
  monthsBack = 11,
  monthsForward = 1,
) {
  const current = getCurrentCycleSlug();
  const safeActive = parseCycleParam(activeCycle);
  const optionsMap = new Map<string, { value: string; label: string }>();

  for (let offset = monthsForward; offset >= -monthsBack; offset -= 1) {
    const slug = stepCycleSlug(current, offset);
    optionsMap.set(slug, {
      value: slug,
      label: formatCycleLabel(slug, "long"),
    });
  }

  for (let offset = 3; offset >= -3; offset -= 1) {
    const slug = stepCycleSlug(safeActive, offset);
    if (!optionsMap.has(slug)) {
      optionsMap.set(slug, {
        value: slug,
        label: formatCycleLabel(slug, "long"),
      });
    }
  }

  return Array.from(optionsMap.values()).sort((a, b) =>
    b.value.localeCompare(a.value),
  );
}

function formatCompactCycleLabel(cycle: string): string {
  const safe = parseCycleParam(cycle);
  const [yearStr, monthStr] = safe.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const date = new Date(Date.UTC(year, monthIdx, 1));
  const month = new Intl.DateTimeFormat("en-US", {
    month: "short",
    timeZone: "UTC",
  }).format(date);
  return `${month} '${String(year).slice(-2)}`;
}

export interface TopBarProps {
  mobileMenuButtonRef?: React.RefObject<HTMLButtonElement | null>;
}

export function TopBar({ mobileMenuButtonRef }: TopBarProps) {
  const router = useRouter();
  const {
    pathname,
    groups,
    activeGroupId,
    activeGroup,
    cycle,
    user,
    updateReceiptStorageUsedBytes,
    setCycle,
    stepCycle,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    setSearchOpen,
    addExpenseOpen,
    openAddExpense,
    closeAddExpense,
  } = useActiveGroup();
  const isDesktop = useIsDesktop();
  const routePathname = usePathname();
  const { startTour } = useOnboarding();
  const currentPath = routePathname ?? pathname ?? "";
  const isSettingsRoute =
    currentPath === "/settings" || currentPath.startsWith("/settings/");
  const routeTourScope = getRouteTourScope(currentPath);

  const [notifOpen, setNotifOpen] = React.useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = React.useState(false);
  const [toasts, setToasts] = React.useState<ToastItemProps[]>([]);
  const toastCounterRef = React.useRef(0);

  const pushToast = React.useCallback((toast: Omit<ToastItemProps, "id">) => {
    toastCounterRef.current += 1;
    const id = `shell-toast-${toastCounterRef.current}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
  }, []);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const cycleOptions = React.useMemo(
    () => getCyclePickerOptions(cycle),
    [cycle],
  );

  const headerRefCallback = React.useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      const handleGlobalKeyDown = (event: KeyboardEvent) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "k"
        ) {
          event.preventDefault();
          setNotifOpen(false);
          setAccountMenuOpen(false);
          setSearchOpen(true);
        }
      };
      window.addEventListener("keydown", handleGlobalKeyDown);
      return () => {
        window.removeEventListener("keydown", handleGlobalKeyDown);
      };
    },
    [setSearchOpen],
  );

  return (
    <>
      <header
        ref={headerRefCallback}
        className="sticky top-0 z-30 border-b border-hairline bg-surface-container-lowest lg:z-20 lg:border-outline-variant/60 lg:bg-surface-container-lowest/85 lg:backdrop-blur-md"
      >
        <div className="flex h-14 w-full items-center justify-between gap-1.5 px-2.5 sm:gap-2 sm:px-3.5 lg:h-16 lg:gap-3 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5 lg:hidden">
            <Button
              id="topbar-mobile-menu-button"
              ref={mobileMenuButtonRef}
              type="button"
              variant="secondary"
              size="sm"
              aria-label={`${activeGroup ? activeGroup.name : "All Groups"} — Open navigation and group switcher`}
              aria-expanded={mobileDrawerOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMobileDrawerOpen(true)}
              className={cn(
                "h-9 min-w-0 gap-1 bg-surface-container-lowest px-2 text-xs font-semibold text-on-surface sm:max-w-44 sm:gap-1.5 sm:px-2.5",
                activeGroup ? "max-w-36 shrink" : "max-w-36 shrink-0",
              )}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
              />
              <span className="truncate">
                {activeGroup ? activeGroup.name : "All Groups"}
              </span>
              <ChevronDown
                className="h-3.5 w-3.5 shrink-0 text-outline"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>

            {!isDesktop && !isSettingsRoute && (
              <div
                role="group"
                aria-label="Billing cycle picker"
                className="inline-flex h-9 shrink-0 items-center gap-0 rounded-pill border border-hairline bg-surface-container-lowest px-0.5 text-xs font-medium text-on-surface-variant tabular-nums"
              >
                <Button
                  id="topbar-mobile-prev-cycle-button"
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Previous billing cycle"
                  onClick={() => stepCycle(-1)}
                  className="h-9 w-8 min-h-9 min-w-8 shrink-0 px-0 py-0 text-outline hover:bg-surface-container-low hover:text-on-surface sm:w-9 sm:min-w-9"
                >
                  <ChevronLeft
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </Button>
                <span
                  key={cycle}
                  className="motion-month-swap whitespace-nowrap px-0.5 text-label-sm font-semibold tracking-tight text-on-surface"
                >
                  {formatCompactCycleLabel(cycle)}
                </span>
                <Button
                  id="topbar-mobile-next-cycle-button"
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Next billing cycle"
                  onClick={() => stepCycle(1)}
                  className="h-9 w-8 min-h-9 min-w-8 shrink-0 px-0 py-0 text-outline hover:bg-surface-container-low hover:text-on-surface sm:w-9 sm:min-w-9"
                >
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </Button>
              </div>
            )}
          </div>

          {isDesktop &&
            (isSettingsRoute ? (
              <div className="hidden lg:block" aria-hidden="true" />
            ) : (
              <div className="hidden min-w-0 flex-none items-center gap-3 lg:flex">
                <div
                  role="group"
                  aria-label="Billing cycle picker"
                  data-tour="billing-cycle-picker"
                  className="flex h-9 min-w-0 flex-none items-center gap-0.5 rounded-full border border-outline-variant/60 bg-surface-container-lowest px-1 shadow-2xs"
                >
                  <Button
                    id="topbar-prev-cycle-button"
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="Previous billing cycle"
                    onClick={() => stepCycle(-1)}
                    className="!h-7 !w-7 shrink-0 !px-0 text-on-surface-variant transition-transform duration-150 hover:bg-surface-container-low active:-translate-x-0.5"
                  >
                    <ChevronLeft
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                  </Button>
                  <Select
                    id="topbar-cycle-select"
                    aria-label="Select billing cycle"
                    variant="pill-select"
                    options={cycleOptions}
                    value={cycle}
                    selectedLabel={
                      <span
                        key={cycle}
                        className="motion-month-swap inline-flex items-center"
                      >
                        <span>{formatCycleLabel(cycle, "long")}</span>
                      </span>
                    }
                    onChange={setCycle}
                    containerClassName="min-w-0 flex-none"
                    className="!h-7 w-auto min-w-0 max-w-full border-transparent bg-transparent !gap-2 !px-2.5 text-body-sm font-semibold tracking-tight text-on-surface hover:bg-surface-container-low"
                  />
                  <Button
                    id="topbar-next-cycle-button"
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="Next billing cycle"
                    onClick={() => stepCycle(1)}
                    className="!h-7 !w-7 shrink-0 !px-0 text-on-surface-variant transition-transform duration-150 hover:bg-surface-container-low active:translate-x-0.5"
                  >
                    <ChevronRight
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                  </Button>
                </div>
              </div>
            ))}

          <div className="flex shrink-0 items-center gap-1 sm:gap-2 lg:gap-3">
            <Button
              id="topbar-search-trigger-button"
              type="button"
              data-tour="quick-search"
              variant="secondary"
              size="sm"
              aria-label="Search expenses and groups"
              aria-haspopup="dialog"
              onClick={() => setSearchOpen(true)}
              className="!hidden h-9 w-64 justify-between border-outline-variant/60 bg-surface-container-low px-3 text-body-sm font-normal text-outline hover:border-outline/40 hover:bg-surface-container-lowest hover:text-on-surface lg:!inline-flex"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search
                  className="h-4 w-4 shrink-0 text-outline"
                  aria-hidden="true"
                />
                <span className="truncate">Search transactions...</span>
              </span>
              <kbd className="rounded border border-outline-variant/60 bg-surface-container-lowest px-1.5 py-0.5 font-sans text-label-sm font-medium text-outline">
                ⌘K
              </kbd>
            </Button>

            <Button
              id="topbar-mobile-search-trigger-button"
              type="button"
              variant="icon-circle"
              size="sm"
              aria-label="Search expenses and groups"
              aria-haspopup="dialog"
              onClick={() => setSearchOpen(true)}
              className="h-9 w-9 min-h-9 min-w-9 px-0 py-0 border-hairline bg-surface-container-lowest text-on-surface-variant lg:hidden"
            >
              <Search
                className="h-4 w-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>

            {routeTourScope && (
              <Button
                type="button"
                variant="icon-circle"
                size="sm"
                aria-label="Replay page guide"
                title="Page guide"
                data-testid="topbar-guide-replay"
                onClick={() => startTour(routeTourScope)}
                className="!hidden shrink-0 border-hairline bg-canvas text-outline hover:border-primary/40 hover-info-tint hover:text-primary lg:!inline-flex"
              >
                <HelpCircle
                  className="h-4.5 w-4.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Button>
            )}

            <NotificationBell
              open={notifOpen}
              onOpenChange={setNotifOpen}
              onBeforeOpen={() => setAccountMenuOpen(false)}
            />

            <Button
              id="topbar-add-expense-button"
              type="button"
              data-tour="add-expense-btn"
              variant="primary"
              size="sm"
              aria-label="Add Expense"
              onClick={openAddExpense}
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              className="!hidden h-9 !px-4 lg:!inline-flex"
            >
              <span>Add Expense</span>
            </Button>

            <AccountMenu
              open={accountMenuOpen}
              onOpenChange={setAccountMenuOpen}
              onBeforeOpen={() => setNotifOpen(false)}
              routeTourScope={routeTourScope}
              onPushToast={pushToast}
            />
          </div>
        </div>
      </header>

      <GlobalSearchDialog />

      <AddEditExpenseModal
        open={addExpenseOpen}
        onClose={closeAddExpense}
        mode="create"
        groups={groups}
        activeGroupId={activeGroupId}
        currentUser={user}
        cycle={cycle}
        onReceiptStorageUsedBytesChange={updateReceiptStorageUsedBytes}
        onCreated={(expense) => {
          pushToast({
            tone: "success",
            title: "Expense logged",
            description: `${expense.description} (${formatMinorUnits(expense.amountCents, expense.currency)}) saved.`,
          });
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("ledgersplit:expense-created", {
                detail: expense,
              }),
            );
          }
          router.refresh();
        }}
      />

      {toasts.length > 0 && (
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      )}
    </>
  );
}
