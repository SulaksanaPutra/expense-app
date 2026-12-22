import { describe, expect, it } from "vitest";
import { formatSplitLabel } from "@/utils/split-format";
import { getCategoryColor } from "@/app/(app)/dashboard/utils/dashboard-formatters";

describe("FE-FIX-05 canonical formatSplitLabel & design tokens", () => {
  it("formats EQUAL, PERCENTAGE, SHARES, and EXACT split labels", () => {
    expect(
      formatSplitLabel(
        "EQUAL",
        [
          { userId: "u1", shareCents: 500 },
          { userId: "u2", shareCents: 500 },
        ],
        "u1",
      ),
    ).toBe("2-Way (50/50)");

    expect(
      formatSplitLabel(
        "EQUAL",
        [
          { userId: "u1", shareCents: 334 },
          { userId: "u2", shareCents: 333 },
          { userId: "u3", shareCents: 333 },
        ],
        "u1",
      ),
    ).toBe("3-Way Equal (33.3%)");

    expect(
      formatSplitLabel(
        "PERCENTAGE",
        [
          { userId: "u1", shareCents: 600, percentage: 60 },
          { userId: "u2", shareCents: 400, percentage: 40 },
        ],
        "u1",
      ),
    ).toBe("2-Way Custom (60%)");

    expect(
      formatSplitLabel(
        "SHARES",
        [
          { userId: "u1", shareCents: 200, shares: 2 },
          { userId: "u2", shareCents: 100, shares: 1 },
        ],
        "u1",
      ),
    ).toBe("2/3 Shares");

    expect(formatSplitLabel("EXACT", [], "u1")).toBe("Itemized Custom");
  });

  it("uses CSS design tokens instead of hardcoded hex colors in getCategoryColor", () => {
    const categories = [
      "Groceries & Food",
      "Housing & Utilities",
      "Dining & Social",
      "Travel & Fuel",
      "Entertainment",
      "Supplies & Misc",
      "Unknown Category",
    ];
    for (const [idx, cat] of categories.entries()) {
      const color = getCategoryColor(cat, idx);
      expect(color).toMatch(/^var\(--color-[a-z-]+\)$/);
    }
  });
});
