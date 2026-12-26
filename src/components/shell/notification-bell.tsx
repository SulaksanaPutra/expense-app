"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell, Calendar } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import { cn } from "@/utils/cn";
import { sanitizeRedirectPath } from "@/utils/url-state";
import { useActiveGroup } from "./active-group-context";
import { getNotificationTypeLabel } from "./utils/notifications";
import type { NotificationResource } from "@/dto/notifications";

function getNotificationAvatarLabel(
  item: Pick<
    NotificationResource,
    "id" | "title" | "description" | "timestamp" | "unread"
  > &
    Partial<
      Pick<
        NotificationResource,
        "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency"
      >
    >,
): string | null {
  if (item.type === "LEASE_ARCHIVE_PROMPT") return null;
  const source = `${item.title} ${item.description}`.trim();
  const match = source.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+/);
  if (
    match &&
    !["New", "Share", "Settlement", "Cycle", "You"].includes(match[1])
  ) {
    return match[1];
  }
  return item.title;
}

export interface NotificationBellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBeforeOpen?: () => void;
}

export function NotificationBell({
  open,
  onOpenChange,
  onBeforeOpen,
}: NotificationBellProps) {
  const router = useRouter();
  const {
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useActiveGroup();

  const [bellSwingEpoch, setBellSwingEpoch] = React.useState(0);
  const [notifFilter, setNotifFilter] = React.useState<"all" | "unread">("all");
  const containerRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);

  const popoverRefCallback = React.useCallback(
    (popover: HTMLDivElement | null) => {
      popoverRef.current = popover;
      if (!popover) return;

      if (!popover.contains(document.activeElement)) {
        const firstFocusable = popover.querySelector<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        (firstFocusable ?? popover).focus();
      }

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
          queueMicrotask(() => {
            buttonRef.current?.focus();
          });
          return;
        }

        if (event.key === "Tab") {
          const selector =
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
          const focusables = Array.from(
            popover.querySelectorAll<HTMLElement>(selector),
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
            popover.focus();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const activeEl = document.activeElement;
          if (event.shiftKey) {
            if (activeEl === first || !popover.contains(activeEl)) {
              event.preventDefault();
              last.focus();
            }
          } else if (activeEl === last || !popover.contains(activeEl)) {
            event.preventDefault();
            first.focus();
          }
        }
      };

      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleKey);
      return () => {
        popoverRef.current = null;
        document.removeEventListener("mousedown", handleOutside);
        document.removeEventListener("keydown", handleKey);
      };
    },
    [onOpenChange],
  );

  const filterOptions = React.useMemo<
    Array<SegmentedOptionProps<"all" | "unread">>
  >(
    () => [
      { value: "all", label: "All" },
      { value: "unread", label: `Unread (${unreadNotificationCount})` },
    ],
    [unreadNotificationCount],
  );

  const visibleNotifications = React.useMemo(
    () =>
      notifFilter === "unread"
        ? notifications.filter((item) => item.unread)
        : notifications,
    [notifFilter, notifications],
  );

  return (
    <div ref={containerRef} className="relative">
      <Button
        id="topbar-notifications-button"
        data-helper-inspect="topbar-notifications-button"
        ref={buttonRef}
        type="button"
        variant="icon-circle"
        size="sm"
        aria-label={
          unreadNotificationCount > 0
            ? `Notifications (${unreadNotificationCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-controls={open ? "topbar-notifications-popover" : undefined}
        onClick={() => {
          onBeforeOpen?.();
          if (!open) setBellSwingEpoch((e) => e + 1);
          onOpenChange(!open);
        }}
        className="relative h-11 w-11 min-h-11 min-w-11 sm:h-9 sm:w-9 sm:min-h-9 sm:min-w-9 px-0 py-0 border-hairline bg-surface-container-lowest lg:border-outline-variant/60"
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

      {open && (
        <div
          id="topbar-notifications-popover"
          ref={popoverRefCallback}
          tabIndex={-1}
          role="region"
          aria-label="Notifications"
          className="motion-popover-in fixed inset-x-3 top-17 z-40 flex flex-col popover-viewport-max-h overflow-y-auto pb-safe-footer rounded-card border border-hairline bg-surface-container-lowest shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96 sm:overflow-hidden sm:pb-0"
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
                popoverRef.current?.focus();
              }}
              disabled={unreadNotificationCount === 0}
              className="h-11 sm:h-7 px-2 text-xs font-medium text-primary hover:bg-primary/5 hover:text-primary"
            >
              Mark all read
            </Button>
          </div>

          <div className="border-b border-divider-soft bg-surface-pearl px-4 py-2.5">
            <SegmentedControl
              id="topbar-notifications-filter"
              idPrefix="topbar-notifications-filter"
              variant="pill-tabs"
              size="sm"
              ariaLabel="Filter notifications"
              options={filterOptions}
              value={notifFilter}
              onChange={setNotifFilter}
            />
          </div>

          {visibleNotifications.length === 0 ? (
            <EmptyState
              title={
                notifFilter === "unread"
                  ? "No unread notifications"
                  : "All caught up"
              }
              description={
                notifFilter === "unread"
                  ? "No unread notifications."
                  : "All caught up. New expenses, share revisions, and settlement nudges appear here."
              }
              className="px-4 py-6"
            />
          ) : (
            <ul className="max-h-80 divide-y divide-divider-soft overflow-y-auto tabular-nums">
              {visibleNotifications.map((item) => {
                const typeLabel = getNotificationTypeLabel(item.type);
                const avatarLabel = getNotificationAvatarLabel(item);
                const handleSelect = () => {
                  if (item.unread) markNotificationRead(item.id);
                  if (item.href) {
                    onOpenChange(false);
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
                        "min-h-11 sm:min-h-8 h-auto w-full items-start justify-start gap-3 rounded-none px-4 py-3.5 text-left font-normal whitespace-normal transition-colors duration-200 active:scale-100",
                        item.unread
                          ? "bg-surface-pearl hover:bg-surface-container-low/70"
                          : "bg-surface-container-lowest hover:bg-surface-pearl",
                      )}
                    >
                      {avatarLabel ? (
                        <Avatar
                          name={avatarLabel}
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
  );
}
