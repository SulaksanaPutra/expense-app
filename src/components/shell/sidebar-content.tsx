"use client";

import * as React from "react";
import Link from "next/link";
import {
  BarChart3,
  LayoutGrid,
  ReceiptText,
  Settings,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { CloseButton } from "@/components/ui/close-button";
import type { AvatarStackMemberProps } from "@/components/ui/avatar";
import type { SelectOptionProps } from "@/components/ui/select";
import { cn } from "@/utils/cn";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { useActiveGroup } from "./active-group-context";
import { SidebarActiveGroupCard } from "./sidebar-active-group-card";
import { resolveAiHelperPageConfig } from "./utils/ai-helper-config";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", path: "/dashboard", icon: LayoutGrid },
  { id: "expenses", label: "Expenses", path: "/expenses", icon: ReceiptText },
  {
    id: "split-groups",
    label: "Split Groups",
    path: "/split-groups",
    icon: Users,
  },
  { id: "reports", label: "Reports", path: "/reports", icon: BarChart3 },
  { id: "settings", label: "Settings", path: "/settings", icon: Settings },
];

const MOBILE_DRAWER_DELAY_CLASSES = [
  "motion-drawer-delay-1",
  "motion-drawer-delay-2",
  "motion-drawer-delay-3",
  "motion-drawer-delay-4",
] as const;

function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-primary-container text-on-primary shadow-sm motion-transition-interactive group-hover/brand:scale-105 motion-reduce:transition-none motion-reduce:transform-none"
    >
      <Wallet className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

export interface SidebarContentProps {
  collapsed: boolean;
  isMobile?: boolean;
  onNavigate?: () => void;
  onCloseMobile?: () => void;
}

export function SidebarContent({
  collapsed,
  isMobile = false,
  onNavigate,
  onCloseMobile,
}: SidebarContentProps) {
  const {
    pathname,
    groups,
    activeGroupCount,
    activeGroupId,
    activeGroup,
    setActiveGroup,
    buildNavHref,
    toggleSidebarCollapsed,
    setSidebarCollapsed,
  } = useActiveGroup();

  const currentHelperConfig = resolveAiHelperPageConfig(pathname);
  const helperHref = React.useMemo(() => {
    const baseHref = buildNavHref("/helper");
    if (!currentHelperConfig) return baseHref;
    const sep = baseHref.includes("?") ? "&" : "?";
    return `${baseHref}${sep}context=${encodeURIComponent(currentHelperConfig.pageId)}`;
  }, [buildNavHref, currentHelperConfig]);
  const isHelperActive =
    pathname === "/helper" || pathname.startsWith("/helper/");

  const groupOptions = React.useMemo<SelectOptionProps[]>(() => {
    const allOption: SelectOptionProps = {
      value: ALL_GROUPS_VALUE,
      label: "All Groups",
      description: `${groups.length} active ${groups.length === 1 ? "group" : "groups"}`,
    };
    return [
      allOption,
      ...groups.map((group) => ({
        value: group.id,
        label: group.name,
        description: `${group.activeSplitCount} ${group.activeSplitCount === 1 ? "split" : "splits"}`,
      })),
    ];
  }, [groups]);

  const displayMembers = React.useMemo<AvatarStackMemberProps[]>(() => {
    const sourceMembers = activeGroup
      ? (activeGroup.members ?? [])
      : groups.flatMap((group) => group.members ?? []);
    const unique = new Map<string, AvatarStackMemberProps>();
    for (const member of sourceMembers) {
      if (!unique.has(member.id)) {
        unique.set(member.id, {
          id: member.id,
          name: member.fullName,
          src: member.avatarUrl,
        });
      }
    }
    return Array.from(unique.values());
  }, [activeGroup, groups]);

  const totalActiveSplits = React.useMemo(
    () => groups.reduce((acc, g) => acc + g.activeSplitCount, 0),
    [groups],
  );

  const splitCount = activeGroup
    ? activeGroup.activeSplitCount
    : totalActiveSplits;
  const splitPillText =
    !activeGroup && splitCount === 0 && groups.length > 0
      ? `${groups.length} ${groups.length === 1 ? "group" : "groups"}`
      : `${splitCount} ${splitCount === 1 ? "split" : "splits"}`;
  const idPrefix = isMobile ? "mobile-sidebar" : "sidebar";
  const navRef = React.useRef<HTMLElement>(null);
  const [indicator, setIndicator] = React.useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  const activeLinkRef = React.useCallback(
    (link: HTMLAnchorElement | null) => {
      void isMobile;
      void pathname;
      void collapsed;
      const measure = () => {
        if (!link || link.offsetHeight === 0 || link.offsetWidth === 0) {
          setIndicator((prev) => (prev === null ? prev : null));
          return;
        }
        setIndicator((prev) => {
          const next = {
            top: link.offsetTop,
            left: link.offsetLeft,
            width: link.offsetWidth,
            height: link.offsetHeight,
          };
          if (
            prev &&
            prev.top === next.top &&
            prev.left === next.left &&
            prev.width === next.width &&
            prev.height === next.height
          ) {
            return prev;
          }
          return next;
        });
      };

      const rafId = window.requestAnimationFrame(measure);
      if (typeof ResizeObserver === "undefined" || !link) {
        return () => window.cancelAnimationFrame(rafId);
      }

      const observer = new ResizeObserver(measure);
      observer.observe(link);
      if (navRef.current) observer.observe(navRef.current);
      return () => {
        window.cancelAnimationFrame(rafId);
        observer.disconnect();
      };
    },
    [isMobile, pathname, collapsed],
  );

  return (
    <div className={cn("flex h-full flex-col justify-between gap-6 p-4", isMobile && "pb-8")}>
      <div className="flex flex-col gap-6">
        <div
          className={cn(
            "flex items-center py-1 transition-all duration-200 motion-reduce:transition-none",
            collapsed ? "justify-center px-0" : "justify-between gap-2 px-2",
          )}
        >
          <Link
            id={`${idPrefix}-brand-link`}
            href={buildNavHref("/dashboard")}
            onClick={onNavigate}
            aria-label={collapsed ? "LedgerSplit — Dashboard" : undefined}
            className={cn(
              "group/brand flex min-w-0 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
              collapsed ? "gap-0" : "gap-2.5",
            )}
          >
            <BrandMark />
            <span
              aria-hidden={collapsed || undefined}
              className={cn(
                "truncate font-display text-headline-md text-on-surface motion-sidebar-label overflow-hidden whitespace-nowrap",
                collapsed
                  ? "pointer-events-none max-w-0 -translate-x-1 opacity-0"
                  : "max-w-44 translate-x-0 opacity-100",
              )}
            >
              LedgerSplit
            </span>
          </Link>
          {isMobile && onCloseMobile && (
            <CloseButton
              id="mobile-sidebar-close-button"
              autoFocus
              ariaLabel="Close navigation menu"
              onClick={onCloseMobile}
            />
          )}
        </div>

        <nav
          ref={navRef}
          aria-label={isMobile ? "Mobile primary" : "Primary"}
          className="relative flex flex-col gap-1"
        >
          {indicator !== null && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 rounded-full bg-primary-container shadow-sm motion-nav-pill"
              style={{
                transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
                width: `${indicator.width}px`,
                height: `${indicator.height}px`,
              }}
            />
          )}
          {NAV_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.path || pathname.startsWith(`${item.path}/`);
            const showGroupCount = item.id === "split-groups";

            return (
              <Link
                key={item.id}
                ref={isActive ? activeLinkRef : undefined}
                id={`${idPrefix}-nav-${item.id}-link`}
                data-tour={
                  !isMobile && item.id === "split-groups"
                    ? "split-groups-nav"
                    : undefined
                }
                href={buildNavHref(item.path)}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                aria-label={
                  collapsed
                    ? showGroupCount
                      ? `${item.label} (${activeGroupCount})`
                      : item.label
                    : undefined
                }
                title={collapsed ? item.label : undefined}
                className={cn(
                  "group/nav relative z-10 flex h-10 items-center rounded-full motion-transition-interactive motion-press",
                  "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
                  isMobile && "motion-drawer-item",
                  isMobile &&
                    MOBILE_DRAWER_DELAY_CLASSES[
                      Math.min(idx, MOBILE_DRAWER_DELAY_CLASSES.length - 1)
                    ],
                  collapsed
                    ? "w-10 justify-center self-center px-0"
                    : "justify-between px-3.5",
                  isActive
                    ? indicator !== null
                      ? "font-semibold text-on-primary"
                      : "bg-primary-container font-semibold text-on-primary shadow-sm"
                    : "font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface",
                )}
              >
                <span
                  className={cn(
                    "flex min-w-0 items-center",
                    collapsed ? "gap-0" : "gap-3",
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4.5 w-4.5 shrink-0 transition-transform duration-200 group-hover/nav:scale-105 motion-reduce:transition-none motion-reduce:transform-none",
                      isActive ? "text-on-primary" : "text-outline",
                    )}
                    aria-hidden={true}
                  />
                  <span
                    aria-hidden={collapsed || undefined}
                    className={cn(
                      "truncate text-sm motion-sidebar-label overflow-hidden whitespace-nowrap",
                      collapsed
                        ? "pointer-events-none max-w-0 -translate-x-1 opacity-0"
                        : "max-w-36 translate-x-0 opacity-100",
                    )}
                  >
                    {item.label}
                  </span>
                </span>
                {showGroupCount && (
                  <span
                    aria-hidden={collapsed || undefined}
                    className={cn(
                      "inline-flex items-center justify-center rounded-pill border text-label-sm font-semibold leading-none tabular-nums motion-sidebar-label overflow-hidden whitespace-nowrap",
                      collapsed
                        ? "pointer-events-none max-w-0 border-transparent px-0 py-0 opacity-0"
                        : "max-w-12 px-2 py-0.5 opacity-100",
                      isActive
                        ? "border-white/30 bg-white/20 text-on-primary"
                        : "border-outline-variant/60 bg-surface-container-low text-on-surface-variant",
                    )}
                  >
                    {activeGroupCount}
                  </span>
                )}
              </Link>
            );
          })}
          {isMobile && (
            <Link
              ref={isHelperActive ? activeLinkRef : undefined}
              id="mobile-sidebar-nav-ask-helper-link"
              href={helperHref}
              onClick={onNavigate}
              aria-current={isHelperActive ? "page" : undefined}
              className={cn(
                "group/nav relative z-10 flex h-10 items-center justify-between rounded-full px-3.5 motion-transition-interactive motion-press motion-drawer-item motion-drawer-delay-4",
                "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
                isHelperActive
                  ? indicator !== null
                    ? "font-semibold text-on-primary"
                    : "bg-primary-container font-semibold text-on-primary shadow-sm"
                  : "font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface",
              )}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Sparkles
                  className={cn(
                    "h-4.5 w-4.5 shrink-0 transition-transform duration-200 group-hover/nav:scale-105 motion-reduce:transition-none motion-reduce:transform-none",
                    isHelperActive ? "text-on-primary" : "text-primary",
                  )}
                  aria-hidden={true}
                />
                <span className="truncate text-sm">Ask Helper</span>
              </span>
            </Link>
          )}
        </nav>
      </div>

      <SidebarActiveGroupCard
        idPrefix={idPrefix}
        collapsed={collapsed}
        isMobile={isMobile}
        activeGroup={activeGroup}
        activeGroupId={activeGroupId}
        groupOptions={groupOptions}
        splitPillText={splitPillText}
        displayMembers={displayMembers}
        onSelectGroup={setActiveGroup}
        onExpandSidebar={() => setSidebarCollapsed(false)}
        onToggleCollapse={toggleSidebarCollapsed}
      />
    </div>
  );
}
