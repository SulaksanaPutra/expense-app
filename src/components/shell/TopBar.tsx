"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  HelpCircle,
  Keyboard,
  LogOut,
  Plus,
  Search,
  Settings,
  Sparkles,
  User,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  SearchInput,
  SegmentedControl,
  Select,
  ToastContainer,
} from "@/components/ui";
import type { SegmentedOption, ToastItem } from "@/components/ui";
import { AddEditExpenseModal } from "@/components/shared";
import { getRouteTourScope, useOnboarding } from "@/components/onboarding";
import { cn } from "@/utils/cn";
import {
  downloadExpensesReport,
  type ExpensesReportExportRow,
} from "@/utils/export";
import { formatMinorUnits } from "@/utils/money";
import { useActiveGroup } from "./ActiveGroupContext";
import { useIsDesktop } from "./useIsDesktop";
import { getNotificationTypeLabel } from "./notifications";
import type { ShellNotificationItem } from "./types";
import {
  buildShellHref,
  formatCycleLabel,
  getCyclePickerOptions,
  parseCycleParam,
  sanitizeRedirectPath,
} from "@/utils/url-state";

interface GlobalSearchExpenseResult {
  id: string;
  groupId: string;
  groupName: string;
  description: string;
  category: string;
  amountCents: number;
  currency: string;
  expenseDate: string;
  cycleSlug: string;
}

type NotificationFilter = "all" | "unread";

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  CAD: "CA$",
  AUD: "A$",
  JPY: "¥",
  CHF: "CHF",
  SGD: "S$",
  INR: "₹",
};

function formatCurrencyBadge(currencyCode?: string | null): string {
  const code = (currencyCode || "USD").trim().toUpperCase();
  if (CURRENCY_SYMBOLS[code]) {
    return `${code} (${CURRENCY_SYMBOLS[code]})`;
  }
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    const symbol = parts.find((p) => p.type === "currency")?.value;
    if (symbol && symbol !== code) {
      return `${code} (${symbol})`;
    }
  } catch {
    // Fallback to bare ISO code.
  }
  return code;
}

function getNotificationActorName(item: ShellNotificationItem): string | null {
  if (item.type === "LEASE_ARCHIVE_PROMPT") {
    return null;
  }
  const source = `${item.title} ${item.description}`.trim();
  const match = source.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+/);
  if (match && !["New", "Share", "Settlement", "Cycle", "You"].includes(match[1])) {
    return match[1];
  }
  return item.title;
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
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    setCycle,
    stepCycle,
    buildNavHref,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    searchOpen,
    setSearchOpen,
    addExpenseOpen,
    openAddExpense,
    closeAddExpense,
  } = useActiveGroup();
  const isDesktop = useIsDesktop();
  const routePathname = usePathname();
  const { startTour } = useOnboarding();
  const currentPath = routePathname ?? pathname ?? "";
  const routeTourScope = getRouteTourScope(currentPath);

  const [notifOpen, setNotifOpen] = React.useState(false);
  const [bellSwingEpoch, setBellSwingEpoch] = React.useState(0);
  const [notifFilter, setNotifFilter] = React.useState<NotificationFilter>("all");
  const [accountMenuOpen, setAccountMenuOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchExpenses, setSearchExpenses] = React.useState<
    GlobalSearchExpenseResult[]
  >([]);
  const [isSearching, setIsSearching] = React.useState(false);
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const toastCounterRef = React.useRef(0);
  const notifContainerRef = React.useRef<HTMLDivElement>(null);
  const notifButtonRef = React.useRef<HTMLButtonElement>(null);
  const notifPopoverRef = React.useRef<HTMLDivElement>(null);
  const accountContainerRef = React.useRef<HTMLDivElement>(null);
  const accountButtonRef = React.useRef<HTMLButtonElement>(null);
  const accountMenuRef = React.useRef<HTMLDivElement>(null);
  const signOutFormRef = React.useRef<HTMLFormElement>(null);

  const pushToast = React.useCallback((toast: Omit<ToastItem, "id">) => {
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

  React.useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setNotifOpen(false);
        setAccountMenuOpen(false);
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [setSearchOpen]);

  React.useEffect(() => {
    if (!notifOpen) return;

    const popover = notifPopoverRef.current;
    if (popover && !popover.contains(document.activeElement)) {
      const firstFocusable = popover.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      (firstFocusable ?? popover).focus();
    }

    const handleOutside = (event: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
      }
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setNotifOpen(false);
        queueMicrotask(() => {
          notifButtonRef.current?.focus();
        });
        return;
      }

      if (event.key === "Tab" && notifPopoverRef.current) {
        const selector =
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        const focusables = Array.from(
          notifPopoverRef.current.querySelectorAll<HTMLElement>(selector),
        ).filter((el) => {
          const style = window.getComputedStyle(el);
          return (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            !el.hasAttribute("disabled") &&
            el.getAttribute("aria-hidden") !== "true"
          );
        });
        if (focusables.length === 0) {
          event.preventDefault();
          notifPopoverRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const activeEl = document.activeElement;
        if (event.shiftKey) {
          if (activeEl === first || !notifPopoverRef.current.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (activeEl === last || !notifPopoverRef.current.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [notifOpen]);

  React.useEffect(() => {
    if (!accountMenuOpen) return;

    const menu = accountMenuRef.current;
    if (menu) {
      const items = Array.from(
        menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
      );
      items[0]?.focus();
    }

    const handleOutside = (event: MouseEvent) => {
      if (
        accountContainerRef.current &&
        !accountContainerRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setAccountMenuOpen(false);
        queueMicrotask(() => {
          accountButtonRef.current?.focus();
        });
        return;
      }
      if (event.key === "Tab") {
        setAccountMenuOpen(false);
        return;
      }
      const currentMenu = accountMenuRef.current;
      if (!currentMenu) return;
      const items = Array.from(
        currentMenu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
      );
      if (items.length === 0) return;
      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % items.length;
        items[nextIndex]?.focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        const prevIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
        items[prevIndex]?.focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1]?.focus();
      }
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [accountMenuOpen]);

  const handleSignOut = () => {
    setAccountMenuOpen(false);
    const form = signOutFormRef.current;
    if (!form) return;
    if (typeof form.requestSubmit === "function") {
      try {
        form.requestSubmit();
        return;
      } catch {
        // Fallback to submit() when requestSubmit is unsupported.
      }
    }
    form.submit();
  };

  const handleExportMonthlyLedger = async () => {
    setAccountMenuOpen(false);
    const params = new URLSearchParams({
      groupId: activeGroupId,
      cycleSlug: cycle,
    });
    const reportUrl = `/api/expenses/report?${params.toString()}`;
    pushToast({
      tone: "info",
      title: "Export started",
      description: `Preparing ${formatCycleLabel(cycle, "long")} ledger CSV.`,
    });
    try {
      const res = await fetch(reportUrl);
      if (!res.ok) {
        pushToast({
          tone: "error",
          title: "Export failed",
          description: "Unable to load ledger report right now.",
        });
        return;
      }
      const payload = (await res.json()) as {
        data?: { expenses?: ExpensesReportExportRow[] };
      };
      const expenses = payload.data?.expenses ?? [];
      downloadExpensesReport({
        scopeLabel: activeGroup?.name ?? "All Groups",
        cycleSlug: cycle,
        expenses,
        format: "csv",
      });
    } catch {
      pushToast({
        tone: "error",
        title: "Export failed",
        description: "Unable to download ledger CSV.",
      });
    }
  };

  const displayName = user?.fullName?.trim() || user?.email || "LedgerSplit User";
  const displayEmail = user?.email?.trim() || "";
  const defaultCurrencyLabel = formatCurrencyBadge(
    user?.displayCurrency || user?.baseCurrency || "USD",
  );

  const notificationFilterOptions = React.useMemo<
    Array<SegmentedOption<NotificationFilter>>
  >(
    () => [
      { value: "all", label: "All" },
      { value: "unread", label: `Unread (${unreadNotificationCount})` },
    ],
    [unreadNotificationCount],
  );

  const visibleNotifications = React.useMemo(() => {
    if (notifFilter === "unread") {
      return notifications.filter((item) => item.unread);
    }
    return notifications;
  }, [notifFilter, notifications]);

  const filteredGroups = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, searchQuery]);

  React.useEffect(() => {
    if (!searchOpen) {
      return;
    }

    const q = searchQuery.trim();
    if (!q) {
      return;
    }

    if (typeof fetch !== "function") {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setSearchExpenses([]);
          return;
        }
        const payload = (await res.json()) as {
          data?: { expenses?: GlobalSearchExpenseResult[] };
          expenses?: GlobalSearchExpenseResult[];
        };
        const expenses = payload.data?.expenses ?? payload.expenses;
        if (!controller.signal.aborted && Array.isArray(expenses)) {
          setSearchExpenses(expenses);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSearchExpenses([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchOpen, searchQuery]);

  const trimmedSearchQuery = searchQuery.trim();
  const visibleSearchExpenses =
    searchOpen && trimmedSearchQuery.length > 0 ? searchExpenses : [];
  const visibleSearching =
    searchOpen && trimmedSearchQuery.length > 0 && isSearching;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    setSearchQuery("");
    setSearchExpenses([]);
    setIsSearching(false);
    router.push(
      buildNavHref("/expenses", trimmed ? { q: trimmed } : undefined),
    );
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-hairline bg-surface-container-lowest lg:z-20 lg:border-outline-variant/60 lg:bg-surface-container-lowest/85 lg:backdrop-blur-md">
        <div className="flex h-14 w-full items-center justify-between gap-1.5 px-2.5 sm:gap-2 sm:px-3.5 lg:h-16 lg:gap-3 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5 lg:hidden">
            <Button
              id="topbar-mobile-menu-button"
              ref={mobileMenuButtonRef}
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Open navigation menu"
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

            {!isDesktop && (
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

          {isDesktop && (
          <div className="hidden min-w-0 flex-none items-center gap-3 lg:flex">
            <div
              role="group"
              aria-label="Billing cycle picker"
              data-tour="billing-cycle-picker"
              className={cn(
                "flex h-9 min-w-0 flex-none items-center gap-0.5 rounded-full border border-outline-variant/60 bg-surface-container-lowest px-1 shadow-2xs",
                (pathname === "/settings" || pathname.startsWith("/settings/")) &&
                  "opacity-45 transition-opacity hover:opacity-100 focus-within:opacity-100",
              )}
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
                <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Button>
              <Select
                id="topbar-cycle-select"
                aria-label="Select billing cycle"
                variant="pill-select"
                options={cycleOptions}
                value={cycle}
                selectedLabel={
                  <span key={cycle} className="motion-month-swap inline-flex items-center">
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
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Button>
            </div>
          </div>
          )}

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
                <Search className="h-4 w-4 shrink-0 text-outline" aria-hidden="true" />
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
              <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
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
                <HelpCircle className="h-4.5 w-4.5" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            )}

            <div
              ref={notifContainerRef}
              className="relative"
            >
              <Button
                id="topbar-notifications-button"
                ref={notifButtonRef}
                type="button"
                variant="icon-circle"
                size="sm"
                aria-label={
                  unreadNotificationCount > 0
                    ? `Notifications (${unreadNotificationCount} unread)`
                    : "Notifications"
                }
                aria-expanded={notifOpen}
                aria-controls={notifOpen ? "topbar-notifications-popover" : undefined}
                onClick={() => {
                  setAccountMenuOpen(false);
                  if (!notifOpen) {
                    setBellSwingEpoch((e) => e + 1);
                  }
                  setNotifOpen((prev) => !prev);
                }}
                className="relative h-9 w-9 min-h-9 min-w-9 px-0 py-0 border-hairline bg-surface-container-lowest lg:border-outline-variant/60"
              >
                <Bell
                  key={bellSwingEpoch}
                  className={cn("h-4 w-4", bellSwingEpoch > 0 && "motion-bell-swing")}
                  aria-hidden="true"
                />
                {unreadNotificationCount > 0 && (
                  <span
                    aria-hidden="true"
                    data-testid="notification-unread-dot"
                    className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-error ring-2 ring-surface-container-lowest"
                  />
                )}
              </Button>

              {notifOpen && (
                <div
                  id="topbar-notifications-popover"
                  ref={notifPopoverRef}
                  tabIndex={-1}
                  role="region"
                  aria-label="Notifications"
                  className="motion-popover-in fixed inset-x-3 top-17 z-40 overflow-hidden rounded-card border border-hairline bg-surface-container-lowest shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-divider-soft px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="text-headline-sm font-semibold tracking-tight text-on-surface">
                        Notifications
                      </span>
                      {unreadNotificationCount > 0 && (
                        <Badge tone="info" size="sm" className="tabular-nums">
                          {unreadNotificationCount} unread
                        </Badge>
                      )}
                    </div>
                    <Button
                      id="topbar-notifications-mark-all-read-button"
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        markAllNotificationsRead();
                        notifPopoverRef.current?.focus();
                      }}
                      disabled={unreadNotificationCount === 0}
                      className="h-7 px-2 text-xs font-medium text-primary hover:bg-primary/5 hover:text-primary"
                    >
                      Mark all read
                    </Button>
                  </div>

                  <div className="border-b border-divider-soft bg-surface-pearl px-4 py-2.5">
                    <SegmentedControl
                      id="topbar-notifications-filter"
                      idPrefix="topbar-notifications-filter"
                      variant="pill-tabs"
                      ariaLabel="Filter notifications"
                      options={notificationFilterOptions}
                      value={notifFilter}
                      onChange={setNotifFilter}
                      className="[&>button]:px-3 [&>button]:py-1 [&>button]:text-xs"
                    />
                  </div>

                  {visibleNotifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs leading-relaxed text-outline">
                      {notifFilter === "unread"
                        ? "No unread notifications."
                        : "All caught up. New expenses, share revisions, and settlement nudges appear here."}
                    </p>
                  ) : (
                    <ul className="max-h-80 divide-y divide-divider-soft overflow-y-auto tabular-nums">
                      {visibleNotifications.map((item) => {
                        const typeLabel = getNotificationTypeLabel(item.type);
                        const actorName = getNotificationActorName(item);
                        const handleSelect = () => {
                          if (item.unread) {
                            markNotificationRead(item.id);
                          }
                          if (item.href) {
                            setNotifOpen(false);
                            router.push(sanitizeRedirectPath(item.href, "/dashboard"));
                          }
                        };
                        return (
                          <li key={item.id}>
                            <Button
                              id={`topbar-notification-item-${item.id}`}
                              type="button"
                              variant="ghost"
                              aria-label={`${item.title}: ${item.description}`}
                              onClick={handleSelect}
                              className={cn(
                                "h-auto w-full items-start justify-start gap-3 rounded-none px-4 py-3.5 text-left font-normal whitespace-normal transition-colors duration-200 active:scale-100",
                                item.unread
                                  ? "bg-surface-pearl hover:bg-surface-container-low/70"
                                  : "bg-surface-container-lowest hover:bg-surface-pearl",
                              )}
                            >
                              {actorName ? (
                                <Avatar
                                  name={actorName}
                                  size="md"
                                  className="mt-0.5 ring-2 ring-surface-container-lowest"
                                />
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-primary"
                                >
                                  <Calendar className="h-4 w-4" aria-hidden="true" />
                                </span>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-xs font-semibold leading-snug text-on-surface">
                                    {item.title}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className={cn(
                                      "mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary motion-transition-interactive",
                                      item.unread
                                        ? "scale-100 opacity-100"
                                        : "scale-0 opacity-0",
                                    )}
                                  />
                                </div>
                                <p className="mt-0.5 text-xs leading-snug text-on-surface-variant">
                                  {item.description}
                                </p>
                                <div className="mt-1 flex items-center gap-1.5 text-label-sm font-medium text-outline">
                                  <span>{item.timestamp}</span>
                                  {typeLabel && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{typeLabel}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>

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

            <div ref={accountContainerRef} className="relative">
              <Button
                id="topbar-account-menu-button"
                ref={accountButtonRef}
                type="button"
                variant="icon-circle"
                size="sm"
                aria-label="User profile menu"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                aria-controls={accountMenuOpen ? "topbar-account-menu" : undefined}
                onClick={() => {
                  setNotifOpen(false);
                  setAccountMenuOpen((prev) => !prev);
                }}
                className="h-9 w-9 min-h-9 min-w-9 px-0 py-0 border-transparent bg-transparent hover:bg-transparent"
              >
                <Avatar
                  name={displayName}
                  src={user?.avatarUrl}
                  size="md"
                  toneClassName="bg-primary-container text-on-primary"
                  className="h-8 w-8 text-label-sm sm:h-9 sm:w-9 sm:text-body-sm"
                />
              </Button>

              {accountMenuOpen && (
                <div
                  id="topbar-account-menu"
                  ref={accountMenuRef}
                  role="menu"
                  aria-label="User account menu"
                  className="motion-popover-in fixed inset-x-3 top-17 z-40 max-h-96 overflow-y-auto rounded-card border border-hairline bg-surface-container-lowest shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-72"
                >
                  <div className="flex items-center gap-3 border-b border-divider-soft p-4">
                    <Avatar
                      name={displayName}
                      src={user?.avatarUrl}
                      size="md"
                      toneClassName="bg-primary-container text-on-primary"
                      className="h-10 w-10 text-body-sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold leading-tight text-on-surface">
                        {displayName}
                      </p>
                      {displayEmail && (
                        <p className="mt-0.5 truncate text-xs leading-tight text-outline">
                          {displayEmail}
                        </p>
                      )}
                    </div>
                  </div>

                  <Card
                    variant="sub-card"
                    padding="none"
                    className="mx-3 mt-3 flex items-center justify-between rounded-panel border-hairline bg-surface px-3 py-2.5 text-xs"
                  >
                    <span className="font-medium text-outline">
                      Display Currency
                    </span>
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
                        setAccountMenuOpen(false);
                        router.push(buildNavHref("/settings"));
                      }}
                      leftIcon={
                        <User className="h-4.5 w-4.5 shrink-0 text-outline" strokeWidth={1.75} aria-hidden="true" />
                      }
                      className="h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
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
                        setAccountMenuOpen(false);
                        router.push(buildNavHref("/settings"));
                      }}
                      leftIcon={
                        <Settings className="h-4.5 w-4.5 shrink-0 text-outline" strokeWidth={1.75} aria-hidden="true" />
                      }
                      className="h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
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
                        setAccountMenuOpen(false);
                        setSearchOpen(true);
                      }}
                      leftIcon={
                        <Keyboard className="h-4.5 w-4.5 shrink-0 text-outline" strokeWidth={1.75} aria-hidden="true" />
                      }
                      rightIcon={
                        <kbd className="rounded-xs border border-hairline bg-surface-container-lowest px-1.5 py-0.5 font-mono text-label-sm font-medium text-outline">
                          ⌘K
                        </kbd>
                      }
                      className="h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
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
                      onClick={handleExportMonthlyLedger}
                      leftIcon={
                        <Download className="h-4.5 w-4.5 shrink-0 text-outline" strokeWidth={1.75} aria-hidden="true" />
                      }
                      className="h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
                    >
                      Export Monthly Ledger
                    </Button>

                    <Button
                      id="topbar-account-tour-menuitem"
                      type="button"
                      role="menuitem"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        startTour(routeTourScope ?? "dashboard");
                      }}
                      leftIcon={
                        <Sparkles className="h-4.5 w-4.5 shrink-0 text-outline" strokeWidth={1.75} aria-hidden="true" />
                      }
                      className="h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-on-surface hover:bg-surface-pearl active:scale-100"
                    >
                      Page Guide
                    </Button>
                  </div>

                  <div className="mx-2 my-1 border-t border-divider-soft" />

                  <div className="p-2 pt-1">
                    <Button
                      id="topbar-account-signout-menuitem"
                      type="button"
                      role="menuitem"
                      variant="ghost"
                      size="sm"
                      onClick={handleSignOut}
                      leftIcon={
                        <LogOut className="h-4.5 w-4.5 shrink-0 text-danger" strokeWidth={1.75} aria-hidden="true" />
                      }
                      className="h-8 w-full justify-start rounded-sm px-2.5 text-xs font-medium text-danger hover:bg-red-50 hover:text-danger active:scale-100"
                    >
                      Sign Out
                    </Button>
                  </div>
                </div>
              )}
            </div>

          </div>
        </div>
      </header>

      <form
        ref={signOutFormRef}
        action="/auth/signout"
        method="POST"
        className="hidden"
        aria-hidden="true"
      />

      <Dialog
        open={searchOpen}
        onClose={() => {
          setSearchOpen(false);
          setSearchQuery("");
        }}
        title="Quick Search"
        description="Jump to expenses or switch into an active split group."
        size="md"
      >
        <form onSubmit={handleSearchSubmit} className="flex min-w-0 flex-col gap-4">
          <SearchInput
            id="topbar-quick-search-input"
            aria-label="Search expenses, merchants, or split groups"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => setSearchQuery("")}
            placeholder="Search expenses, merchants, or split groups..."
            shortcut="Enter"
          />

          {searchQuery.trim().length > 0 && (
            <Button
              id="topbar-quick-search-submit-button"
              type="submit"
              variant="secondary"
              size="sm"
              className="w-full min-w-0 justify-between gap-2 text-left"
            >
              <span className="min-w-0 flex-1 truncate">
                Search expenses for &ldquo;{searchQuery.trim()}&rdquo;
              </span>
              <Badge tone="info" size="sm" className="shrink-0">
                Expenses
              </Badge>
            </Button>
          )}

          {trimmedSearchQuery.length > 0 && (
            <div className="motion-popover-in flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-label-sm uppercase tracking-wider text-outline">
                  Matching Expenses
                </span>
                {visibleSearching && (
                  <span className="text-label-sm text-outline">Searching...</span>
                )}
              </div>
              {visibleSearchExpenses.length === 0 ? (
                !visibleSearching && (
                  <p className="rounded-sm bg-surface-container-low px-3 py-2.5 text-xs text-outline">
                    No matching expense records found.
                  </p>
                )
              ) : (
                <ul className="flex max-h-48 min-w-0 flex-col gap-1 overflow-y-auto">
                  {visibleSearchExpenses.map((exp) => (
                    <li key={exp.id} className="min-w-0">
                      <Button
                        id={`topbar-search-expense-${exp.id}`}
                        type="button"
                        variant="ghost"
                        aria-label={`View expense ${exp.description} in ${exp.groupName}`}
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery("");
                          router.push(
                            buildShellHref(
                              "/expenses",
                              { group: exp.groupId, cycle: exp.cycleSlug },
                              { q: exp.description },
                            ),
                          );
                        }}
                        className="h-auto w-full min-w-0 items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-body-sm font-normal text-on-surface hover:bg-surface-container-low active:scale-100"
                      >
                        <span className="min-w-0 flex-1 text-left">
                          <span className="block truncate font-medium">
                            {exp.description}
                          </span>
                          <span className="block truncate text-label-sm text-outline">
                            {exp.groupName} · {exp.category} ·{" "}
                            {exp.expenseDate.slice(0, 10)}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-on-surface tabular-nums">
                          {formatMinorUnits(exp.amountCents, exp.currency)}
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="motion-popover-in flex flex-col gap-1.5">
            <span className="text-label-sm uppercase tracking-wider text-outline">
              Split Groups
            </span>
            {filteredGroups.length === 0 ? (
              <p className="rounded-sm bg-surface-container-low px-3 py-3 text-body-sm text-outline">
                No matching groups found.
              </p>
            ) : (
              <ul className="flex min-w-0 flex-col gap-1">
                {filteredGroups.map((group) => (
                  <li key={group.id} className="min-w-0">
                    <Button
                      id={`topbar-search-group-${group.id}`}
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery("");
                        router.push(
                          buildNavHref("/split-groups", { group: group.id }),
                        );
                      }}
                      className="h-auto w-full min-w-0 items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-body-sm font-normal text-on-surface hover:bg-surface-container-low active:scale-100"
                    >
                      <span className="min-w-0 flex-1 truncate text-left font-medium">
                        {group.name}
                      </span>
                      <span className="shrink-0 text-xs text-outline tabular-nums">
                        {group.activeSplitCount} splits · {group.baseCurrency}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>
      </Dialog>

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
              new CustomEvent("ledgersplit:expense-created", { detail: expense }),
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
