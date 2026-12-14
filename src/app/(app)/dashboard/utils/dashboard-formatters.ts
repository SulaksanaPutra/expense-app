import { formatMonthDayDate, formatShortDate } from "@/utils/date";
import { formatSplitLabel } from "@/utils/split-label";
export { formatSplitLabel };

const CATEGORY_COLORS: Record<string, string> = {
  "Groceries & Food": "#0066cc",
  Groceries: "#0066cc",
  "Housing & Utilities": "#22c55e",
  "Rent & Housing": "#22c55e",
  Utilities: "#22c55e",
  "Dining & Social": "#f59e0b",
  "Dining Out": "#f59e0b",
  Dining: "#f59e0b",
  "Food & Drink": "#f59e0b",
  "Travel & Fuel": "#8b5cf6",
  "Transit & Travel": "#8b5cf6",
  Travel: "#8b5cf6",
  Transport: "#8b5cf6",
  Entertainment: "#ec4899",
  "Supplies & Misc": "#64748b",
  "Home Goods": "#64748b",
  "Household Supplies": "#64748b",
  General: "#64748b",
};

const CATEGORY_FALLBACK_PALETTE = [
  "#0066cc",
  "#22c55e",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#64748b",
];

export function getCategoryColor(category: string, index = 0): string {
  if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
  const lower = category.toLowerCase();
  if (lower.includes("grocer")) return "#0066cc";
  if (
    lower.includes("utilit") ||
    lower.includes("hous") ||
    lower.includes("rent")
  ) {
    return "#22c55e";
  }
  if (
    lower.includes("dining") ||
    lower.includes("food") ||
    lower.includes("drink")
  ) {
    return "#f59e0b";
  }
  if (
    lower.includes("travel") ||
    lower.includes("transit") ||
    lower.includes("fuel")
  ) {
    return "#8b5cf6";
  }
  if (lower.includes("entertain")) return "#ec4899";
  if (
    lower.includes("suppl") ||
    lower.includes("misc") ||
    lower.includes("general")
  ) {
    return "#64748b";
  }
  return CATEGORY_FALLBACK_PALETTE[index % CATEGORY_FALLBACK_PALETTE.length];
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
    date: formatShortDate(isoDate, isoDate),
    shortDate: formatMonthDayDate(isoDate, isoDate),
    time: new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(parsed),
  };
}
