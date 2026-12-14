import type { ExpenseResource, ExpenseSplitItemResource } from "@/dto/expenses";
import { DESIGN_TOKENS } from "@/utils/design-tokens";

const C = DESIGN_TOKENS.colors;

const CATEGORY_COLORS: Record<string, string> = {
  "Groceries & Food": C["category-groceries"],
  Groceries: C["category-groceries"],
  "Housing & Utilities": C["category-utilities"],
  "Rent & Housing": C["category-utilities"],
  Utilities: C["category-utilities"],
  "Dining & Social": C["category-dining"],
  "Dining Out": C["category-dining"],
  Dining: C["category-dining"],
  "Food & Drink": C["category-dining"],
  "Travel & Fuel": C["category-travel"],
  "Transit & Travel": C["category-travel"],
  Travel: C["category-travel"],
  Transport: C["category-travel"],
  Entertainment: C["category-entertainment"],
  "Supplies & Misc": C["category-supplies"],
  "Home Goods": C["category-supplies"],
  "Household Supplies": C["category-supplies"],
  General: C["category-supplies"],
};

const CATEGORY_FALLBACK_PALETTE = [
  C["category-groceries"],
  C["category-utilities"],
  C["category-dining"],
  C["category-travel"],
  C["category-entertainment"],
  C["category-supplies"],
];

export function getCategoryColor(category: string, index = 0): string {
  if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
  const lower = category.toLowerCase();
  if (lower.includes("grocer")) return C["category-groceries"];
  if (
    lower.includes("utilit") ||
    lower.includes("hous") ||
    lower.includes("rent")
  ) {
    return C["category-utilities"];
  }
  if (
    lower.includes("dining") ||
    lower.includes("food") ||
    lower.includes("drink")
  ) {
    return C["category-dining"];
  }
  if (
    lower.includes("travel") ||
    lower.includes("transit") ||
    lower.includes("fuel")
  ) {
    return C["category-travel"];
  }
  if (lower.includes("entertain")) return C["category-entertainment"];
  if (
    lower.includes("suppl") ||
    lower.includes("misc") ||
    lower.includes("general")
  ) {
    return C["category-supplies"];
  }
  return CATEGORY_FALLBACK_PALETTE[index % CATEGORY_FALLBACK_PALETTE.length];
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

export function formatDateParts(isoDate: string): {
  date: string;
  shortDate: string;
  time: string;
} {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return { date: isoDate, shortDate: isoDate, time: "" };
  }
  return {
    date: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(parsed),
    shortDate: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(parsed),
    time: new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(parsed),
  };
}
