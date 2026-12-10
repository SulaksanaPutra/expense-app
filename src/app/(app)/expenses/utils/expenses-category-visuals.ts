import type * as React from "react";
import {
  Film,
  Home,
  Package,
  Plane,
  ShoppingBag,
  Tag,
  Utensils,
  Zap,
} from "lucide-react";
import type { SelectOptionProps } from "@/components/ui/Select";
import type {
  ExpenseResource,
  ExpenseSplitItemResource,
} from "@/dto/expenses";

export const QUICK_FILTER_CATEGORIES = [
  {
    value: "Groceries",
    label: "Groceries",
    icon: ShoppingBag,
    iconColor: "text-emerald-600",
  },
  {
    value: "Utilities",
    label: "Utilities",
    icon: Zap,
    iconColor: "text-primary",
  },
  {
    value: "Dining",
    label: "Dining",
    icon: Utensils,
    iconColor: "text-amber-600",
  },
  {
    value: "Travel",
    label: "Travel",
    icon: Plane,
    iconColor: "text-violet-600",
  },
] as const;

export const OWNERSHIP_OPTIONS: SelectOptionProps[] = [
  { value: "all", label: "All Expenses" },
  { value: "paid-by-me", label: "Paid by Me" },
  { value: "split-with-me", label: "Split with Me" },
];

export const STATUS_OPTIONS: SelectOptionProps[] = [
  { value: "all", label: "All" },
  { value: "settled", label: "Settled" },
  { value: "pending", label: "Pending" },
];

export const SORT_OPTIONS: SelectOptionProps[] = [
  { value: "date-desc", label: "Date (Newest)" },
  { value: "date-asc", label: "Date (Oldest)" },
  { value: "amount-desc", label: "Amount (Highest)" },
  { value: "amount-asc", label: "Amount (Lowest)" },
  { value: "share-desc", label: "Your Share (Highest)" },
];

const MOBILE_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function getExpenseCategoryVisual(category: string): {
  Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  iconColor: string;
} {
  const lower = category.trim().toLowerCase();
  if (lower.includes("grocer") || lower.includes("food")) {
    return { Icon: ShoppingBag, iconColor: "text-emerald-600" };
  }
  if (lower.includes("rent")) {
    return { Icon: Home, iconColor: "text-teal-600" };
  }
  if (lower.includes("utilit") || lower.includes("hous")) {
    return { Icon: Zap, iconColor: "text-primary" };
  }
  if (
    lower.includes("dining") ||
    lower.includes("restaurant") ||
    lower.includes("coffee")
  ) {
    return { Icon: Utensils, iconColor: "text-amber-600" };
  }
  if (
    lower.includes("travel") ||
    lower.includes("fuel") ||
    lower.includes("trip")
  ) {
    return { Icon: Plane, iconColor: "text-violet-600" };
  }
  if (lower.includes("entertain")) {
    return { Icon: Film, iconColor: "text-pink-600" };
  }
  if (lower.includes("suppl") || lower.includes("misc")) {
    return { Icon: Package, iconColor: "text-slate-600" };
  }
  return { Icon: Tag, iconColor: "text-outline" };
}

export function getCategoryDotColor(category: string): string {
  const lower = category.trim().toLowerCase();
  if (lower.includes("grocer") || lower.includes("food")) {
    return "var(--color-success)";
  }
  if (lower.includes("utilit") || lower.includes("hous")) {
    return "var(--color-primary)";
  }
  if (
    lower.includes("dining") ||
    lower.includes("restaurant") ||
    lower.includes("coffee")
  ) {
    return "var(--color-warning)";
  }
  if (
    lower.includes("travel") ||
    lower.includes("fuel") ||
    lower.includes("trip")
  ) {
    return "var(--color-secondary)";
  }
  if (lower.includes("rent")) {
    return "var(--color-primary)";
  }
  return "var(--color-outline)";
}

export function formatShortDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export function formatMobileDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return MOBILE_DATE_FORMATTER.format(parsed);
}

export function formatSplitLabel(
  method: ExpenseResource["splitMethod"],
  splitBreakdown: readonly ExpenseSplitItemResource[],
  currentUserId: string,
): string {
  const count = splitBreakdown.length;
  if (method === "EQUAL") {
    if (count === 2) return "2-Way (50/50)";
    if (count > 0) {
      const pct = 100 / count;
      const pctStr = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
      return `${count}-Way Equal (${pctStr}%)`;
    }
    return "Equal Split";
  }
  if (method === "PERCENTAGE") {
    const userItem = splitBreakdown.find((b) => b.userId === currentUserId);
    if (userItem?.percentage !== undefined) {
      return `${count}-Way Custom (${userItem.percentage}%)`;
    }
    return `${count}-Way Percentage`;
  }
  if (method === "SHARES") {
    const totalShares = splitBreakdown.reduce(
      (sum, item) => sum + (item.shares ?? 0),
      0,
    );
    const userShares = splitBreakdown.find(
      (b) => b.userId === currentUserId,
    )?.shares;
    if (totalShares > 0 && userShares !== undefined) {
      return `${userShares}/${totalShares} Shares`;
    }
    return `${count}-Way Shares`;
  }
  return "Itemized Custom";
}
