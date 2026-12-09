"use client";

import * as React from "react";
import Link from "next/link";
import {
  LayoutGrid,
  Plus,
  ReceiptText,
  Settings,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";
import { useActiveGroup } from "./ActiveGroupContext";

interface MobileNavItem {
  id: "dashboard" | "expenses" | "split-groups" | "settings";
  label: string;
  path: string;
  icon: React.ComponentType<{
    className?: string;
    strokeWidth?: number;
    "aria-hidden"?: boolean;
  }>;
}

const LEFT_NAV_ITEMS: MobileNavItem[] = [
  {
    id: "dashboard",
    label: "Home",
    path: "/dashboard",
    icon: LayoutGrid,
  },
  {
    id: "expenses",
    label: "Expenses",
    path: "/expenses",
    icon: ReceiptText,
  },
];

const RIGHT_NAV_ITEMS: MobileNavItem[] = [
  {
    id: "split-groups",
    label: "Groups",
    path: "/split-groups",
    icon: Users,
  },
  {
    id: "settings",
    label: "Settings",
    path: "/settings",
    icon: Settings,
  },
];

export function MobileBottomNav() {
  const { pathname, buildNavHref, openAddExpense } = useActiveGroup();

  const renderNavLink = (item: MobileNavItem) => {
    const Icon = item.icon;
    const isActive =
      pathname === item.path || pathname.startsWith(`${item.path}/`);

    return (
      <Link
        key={item.id}
        id={`mobile-bottom-nav-${item.id}-link`}
        href={buildNavHref(item.path)}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-sm py-1 motion-transition-interactive",
          "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
          isActive
            ? "font-semibold text-primary"
            : "font-medium text-outline hover:text-on-surface",
        )}
      >
        <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden={true} />
        <span className="truncate text-label-sm leading-none">{item.label}</span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Mobile primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-hairline bg-surface-container-lowest px-2 lg:hidden"
    >
      {LEFT_NAV_ITEMS.map(renderNavLink)}

      <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-1">
        <Button
          id="mobile-bottom-nav-add-expense-button"
          type="button"
          variant="primary"
          size="lg"
          aria-label="Add Expense"
          onClick={openAddExpense}
          className="-mt-5 flex h-11 w-11 items-center justify-center rounded-pill bg-primary-container !px-0 text-on-primary shadow-sm ring-4 ring-surface-container-lowest"
        >
          <Plus className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden="true" />
        </Button>
        <span className="mt-0.5 text-label-sm font-semibold leading-none text-primary">
          Add
        </span>
      </div>

      {RIGHT_NAV_ITEMS.map(renderNavLink)}
    </nav>
  );
}
