import { formatShortMonthDay, formatUtcDate } from "@/utils/date";

const CATEGORY_COLORS: Record<string, string> = {
  "Groceries & Food": "var(--color-primary)",
  Groceries: "var(--color-primary)",
  "Housing & Utilities": "var(--color-success)",
  "Rent & Housing": "var(--color-success)",
  Utilities: "var(--color-success)",
  "Dining & Social": "var(--color-warning)",
  "Dining Out": "var(--color-warning)",
  Dining: "var(--color-warning)",
  "Food & Drink": "var(--color-warning)",
  "Travel & Fuel": "var(--color-secondary)",
  "Transit & Travel": "var(--color-secondary)",
  Travel: "var(--color-secondary)",
  Transport: "var(--color-secondary)",
  Entertainment: "var(--color-tertiary)",
  "Supplies & Misc": "var(--color-outline)",
  "Home Goods": "var(--color-outline)",
  "Household Supplies": "var(--color-outline)",
  General: "var(--color-outline)",
};

const CATEGORY_FALLBACK_PALETTE = [
  "var(--color-primary)",
  "var(--color-success)",
  "var(--color-warning)",
  "var(--color-secondary)",
  "var(--color-tertiary)",
  "var(--color-outline)",
];

export function getCategoryColor(category: string, index = 0): string {
  if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
  const lower = category.toLowerCase();
  if (lower.includes("grocer")) return "var(--color-primary)";
  if (
    lower.includes("utilit") ||
    lower.includes("hous") ||
    lower.includes("rent")
  ) {
    return "var(--color-success)";
  }
  if (
    lower.includes("dining") ||
    lower.includes("food") ||
    lower.includes("drink")
  ) {
    return "var(--color-warning)";
  }
  if (
    lower.includes("travel") ||
    lower.includes("transit") ||
    lower.includes("fuel")
  ) {
    return "var(--color-secondary)";
  }
  if (lower.includes("entertain")) return "var(--color-tertiary)";
  if (
    lower.includes("suppl") ||
    lower.includes("misc") ||
    lower.includes("general")
  ) {
    return "var(--color-outline)";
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
    date: formatUtcDate(parsed, {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    shortDate: formatShortMonthDay(parsed),
    time: formatUtcDate(parsed, { hour: "numeric", minute: "2-digit" }),
  };
}
