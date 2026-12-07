import { describe, expect, it } from "vitest";
import {
  EXPENSE_CATEGORIES,
  computeEqualSplit,
  computeExactSplit,
  computePercentageSplit,
  computeSharesSplit,
  convertForeignAmountToBaseMinorUnits,
  validateSplitBreakdown,
} from "@/lib/expenses/split-engine";
import type { ExpenseSplitMethod, SplitBreakdownItem } from "@/types/database";

describe("EXPENSE_CATEGORIES", () => {
  it("exports the exact 7 canonical expense categories in order", () => {
    expect(EXPENSE_CATEGORIES).toEqual([
      "Groceries",
      "Housing & Utilities",
      "Dining & Social",
      "Travel & Fuel",
      "Supplies & Misc",
      "Entertainment",
      "General",
    ]);
    expect(EXPENSE_CATEGORIES).toHaveLength(7);
  });
});

describe("computeEqualSplit", () => {
  it("assigns 100% and full amount to a single participant", () => {
    const result = computeEqualSplit({
      amountCents: 2599,
      paidBy: "u1",
      participantIds: ["u1"],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 2599, percentage: 100 },
    ]);
  });

  it("splits evenly across 2 participants and assigns odd cent to payer", () => {
    const even = computeEqualSplit({
      amountCents: 1000,
      paidBy: "u1",
      participantIds: ["u1", "u2"],
    });
    expect(even).toEqual([
      { user_id: "u1", share_cents: 500, percentage: 50 },
      { user_id: "u2", share_cents: 500, percentage: 50 },
    ]);

    const oddPayerSecond = computeEqualSplit({
      amountCents: 101,
      paidBy: "u2",
      participantIds: ["u1", "u2"],
    });
    expect(oddPayerSecond).toEqual([
      { user_id: "u1", share_cents: 50, percentage: 50 },
      { user_id: "u2", share_cents: 51, percentage: 50 },
    ]);
  });

  it("splits 3 ways with payer-first penny and bps remainder distribution", () => {
    const payerFirst = computeEqualSplit({
      amountCents: 10000,
      paidBy: "u1",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(payerFirst).toEqual([
      { user_id: "u1", share_cents: 3334, percentage: 33.34 },
      { user_id: "u2", share_cents: 3333, percentage: 33.33 },
      { user_id: "u3", share_cents: 3333, percentage: 33.33 },
    ]);

    const payerMiddle = computeEqualSplit({
      amountCents: 10000,
      paidBy: "u2",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(payerMiddle).toEqual([
      { user_id: "u1", share_cents: 3333, percentage: 33.33 },
      { user_id: "u2", share_cents: 3334, percentage: 33.34 },
      { user_id: "u3", share_cents: 3333, percentage: 33.33 },
    ]);
  });

  it("distributes remainders sequentially from index 0 when payer is not a participant", () => {
    const result = computeEqualSplit({
      amountCents: 10000,
      paidBy: "u-outside",
      participantIds: ["u1", "u2", "u3"],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 3334, percentage: 33.34 },
      { user_id: "u2", share_cents: 3333, percentage: 33.33 },
      { user_id: "u3", share_cents: 3333, percentage: 33.33 },
    ]);
  });

  it("distributes multi-cent remainders across 4+ participants starting with payer then ascending indices", () => {
    const result = computeEqualSplit({
      amountCents: 103,
      paidBy: "u3",
      participantIds: ["u1", "u2", "u3", "u4"],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 26, percentage: 25 },
      { user_id: "u2", share_cents: 26, percentage: 25 },
      { user_id: "u3", share_cents: 26, percentage: 25 },
      { user_id: "u4", share_cents: 25, percentage: 25 },
    ]);
    expect(result.reduce((sum, item) => sum + item.share_cents, 0)).toBe(103);

    const sixWay = computeEqualSplit({
      amountCents: 100,
      paidBy: "u3",
      participantIds: ["u1", "u2", "u3", "u4", "u5", "u6"],
    });
    expect(sixWay).toEqual([
      { user_id: "u1", share_cents: 17, percentage: 16.67 },
      { user_id: "u2", share_cents: 17, percentage: 16.67 },
      { user_id: "u3", share_cents: 17, percentage: 16.67 },
      { user_id: "u4", share_cents: 17, percentage: 16.67 },
      { user_id: "u5", share_cents: 16, percentage: 16.66 },
      { user_id: "u6", share_cents: 16, percentage: 16.66 },
    ]);
  });

  it("supports zero and negative amounts with exact cent conservation", () => {
    const zeroResult = computeEqualSplit({
      amountCents: 0,
      paidBy: "u2",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(zeroResult).toEqual([
      { user_id: "u1", share_cents: 0, percentage: 33.33 },
      { user_id: "u2", share_cents: 0, percentage: 33.34 },
      { user_id: "u3", share_cents: 0, percentage: 33.33 },
    ]);

    const negativeResult = computeEqualSplit({
      amountCents: -100,
      paidBy: "u2",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(negativeResult).toEqual([
      { user_id: "u1", share_cents: -33, percentage: 33.33 },
      { user_id: "u2", share_cents: -34, percentage: 33.34 },
      { user_id: "u3", share_cents: -33, percentage: 33.33 },
    ]);
    expect(negativeResult.reduce((sum, item) => sum + item.share_cents, 0)).toBe(-100);
  });

  it("deduplicates participant IDs, filters empty strings, and truncates fractional amounts", () => {
    const result = computeEqualSplit({
      amountCents: 100.9,
      paidBy: "u2",
      participantIds: ["", "u1", "u2", "u1", ""],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 50, percentage: 50 },
      { user_id: "u2", share_cents: 50, percentage: 50 },
    ]);
  });

  it("returns an empty array for non-safe-integer amounts or zero valid participants", () => {
    expect(
      computeEqualSplit({
        amountCents: Number.NaN,
        paidBy: "u1",
        participantIds: ["u1"],
      }),
    ).toEqual([]);
    expect(
      computeEqualSplit({
        amountCents: Number.POSITIVE_INFINITY,
        paidBy: "u1",
        participantIds: ["u1"],
      }),
    ).toEqual([]);
    expect(
      computeEqualSplit({
        amountCents: Number.MAX_SAFE_INTEGER + 1,
        paidBy: "u1",
        participantIds: ["u1"],
      }),
    ).toEqual([]);
    expect(
      computeEqualSplit({
        amountCents: 100,
        paidBy: "u1",
        participantIds: [],
      }),
    ).toEqual([]);
    expect(
      computeEqualSplit({
        amountCents: 100,
        paidBy: "u1",
        participantIds: ["", ""],
      }),
    ).toEqual([]);
  });
});

describe("computePercentageSplit", () => {
  it("computes exact percentage allocations with payer-first rounding", () => {
    const result = computePercentageSplit({
      amountCents: 101,
      paidBy: "u2",
      participants: [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
      ],
    });

    expect(result).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 50, percentage: 50 },
        { user_id: "u2", share_cents: 51, percentage: 50 },
      ],
    });
  });

  it("supports 2-decimal percentages including floating-point edge values like 19.99% + 80.01%", () => {
    const result = computePercentageSplit({
      amountCents: 10000,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 19.99 },
        { userId: "u2", percentage: 80.01 },
      ],
    });

    expect(result).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 1999, percentage: 19.99 },
        { user_id: "u2", share_cents: 8001, percentage: 80.01 },
      ],
    });
  });

  it("excludes 0% participants (even the payer) from receiving residual cents", () => {
    const result = computePercentageSplit({
      amountCents: 101,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 0 },
        { userId: "u2", percentage: 50 },
        { userId: "u3", percentage: 50 },
      ],
    });

    expect(result).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 0, percentage: 0 },
        { user_id: "u2", share_cents: 51, percentage: 50 },
        { user_id: "u3", share_cents: 50, percentage: 50 },
      ],
    });
  });

  it("supports 100% on a single participant and negative amounts when allowNegative is true", () => {
    const single = computePercentageSplit({
      amountCents: 1,
      paidBy: "u1",
      participants: [{ userId: "u1", percentage: 100 }],
    });
    expect(single).toEqual({
      ok: true,
      breakdown: [{ user_id: "u1", share_cents: 1, percentage: 100 }],
    });

    const negative = computePercentageSplit({
      amountCents: -101,
      paidBy: "u2",
      allowNegative: true,
      participants: [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
      ],
    });
    expect(negative).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: -50, percentage: 50 },
        { user_id: "u2", share_cents: -51, percentage: 50 },
      ],
    });
  });

  it("rejects zero, negative (without allowNegative), and non-safe-integer amounts", () => {
    expect(
      computePercentageSplit({
        amountCents: 0,
        paidBy: "u1",
        participants: [{ userId: "u1", percentage: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a positive integer in minor units.",
    });

    expect(
      computePercentageSplit({
        amountCents: 0,
        paidBy: "u1",
        allowNegative: true,
        participants: [{ userId: "u1", percentage: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a non-zero integer in minor units.",
    });

    expect(
      computePercentageSplit({
        amountCents: -500,
        paidBy: "u1",
        participants: [{ userId: "u1", percentage: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a positive integer in minor units.",
    });

    expect(
      computePercentageSplit({
        amountCents: Number.NaN,
        paidBy: "u1",
        participants: [{ userId: "u1", percentage: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a positive integer in minor units.",
    });
  });

  it("rejects empty, invalid, and duplicate participants", () => {
    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [],
      }),
    ).toEqual({
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Select at least one participant for the split.",
    });

    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [{ userId: "", percentage: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PARTICIPANT",
      message: "Invalid participant in split breakdown.",
    });

    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", percentage: 50 },
          { userId: "u1", percentage: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "DUPLICATE_PARTICIPANT",
      message: "Duplicate participant in split breakdown.",
    });
  });

  it("rejects negative, >100, non-finite, >2-decimal, and non-100%-sum percentages", () => {
    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", percentage: -0.01 },
          { userId: "u2", percentage: 100.01 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PERCENTAGE",
      message: "Percentages must be numbers between 0 and 100.",
    });

    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [{ userId: "u1", percentage: 100.01 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PERCENTAGE",
      message: "Percentages must be numbers between 0 and 100.",
    });

    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [{ userId: "u1", percentage: Number.POSITIVE_INFINITY }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PERCENTAGE",
      message: "Percentages must be numbers between 0 and 100.",
    });

    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", percentage: 33.333 },
          { userId: "u2", percentage: 66.667 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PERCENTAGE_PRECISION",
      message: "Percentages support up to 2 decimal places.",
    });

    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", percentage: 50 },
          { userId: "u2", percentage: 49.99 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "PERCENTAGE_SUM_MISMATCH",
      message: "Split percentages must sum to 100.00% (currently 99.99%).",
    });

    expect(
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", percentage: 50 },
          { userId: "u2", percentage: 50.01 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "PERCENTAGE_SUM_MISMATCH",
      message: "Split percentages must sum to 100.00% (currently 100.01%).",
    });
  });
});

describe("computeSharesSplit", () => {
  it("computes equal weights (1:1:1) with payer-first penny and bps rounding", () => {
    const result = computeSharesSplit({
      amountCents: 1000,
      paidBy: "u2",
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
      ],
    });

    expect(result).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 333, shares: 1, percentage: 33.33 },
        { user_id: "u2", share_cents: 334, shares: 1, percentage: 33.34 },
        { user_id: "u3", share_cents: 333, shares: 1, percentage: 33.33 },
      ],
    });
  });

  it("computes unequal weights (1:2:3 and 2:3:5) with exact cent and percentage conservation", () => {
    const oneTwoThree = computeSharesSplit({
      amountCents: 1000,
      paidBy: "u1",
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 2 },
        { userId: "u3", shares: 3 },
      ],
    });

    expect(oneTwoThree).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 167, shares: 1, percentage: 16.67 },
        { user_id: "u2", share_cents: 333, shares: 2, percentage: 33.33 },
        { user_id: "u3", share_cents: 500, shares: 3, percentage: 50 },
      ],
    });

    const twoThreeFive = computeSharesSplit({
      amountCents: 1000,
      paidBy: "u3",
      participants: [
        { userId: "u1", shares: 2 },
        { userId: "u2", shares: 3 },
        { userId: "u3", shares: 5 },
      ],
    });

    expect(twoThreeFive).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 200, shares: 2, percentage: 20 },
        { user_id: "u2", share_cents: 300, shares: 3, percentage: 30 },
        { user_id: "u3", share_cents: 500, shares: 5, percentage: 50 },
      ],
    });
  });

  it("supports up to 4 decimal share weights and excludes 0-share payer from remainders", () => {
    const zeroSharePayer = computeSharesSplit({
      amountCents: 101,
      paidBy: "u1",
      participants: [
        { userId: "u1", shares: 0 },
        { userId: "u2", shares: 1.25 },
        { userId: "u3", shares: 1.25 },
      ],
    });

    expect(zeroSharePayer).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 0, shares: 0, percentage: 0 },
        { user_id: "u2", share_cents: 51, shares: 1.25, percentage: 50 },
        { user_id: "u3", share_cents: 50, shares: 1.25, percentage: 50 },
      ],
    });

    const fourDecimals = computeSharesSplit({
      amountCents: 1000,
      paidBy: "u1",
      participants: [
        { userId: "u1", shares: 0.1234 },
        { userId: "u2", shares: 0.8766 },
      ],
    });

    expect(fourDecimals).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 124, shares: 0.1234, percentage: 12.34 },
        { user_id: "u2", share_cents: 876, shares: 0.8766, percentage: 87.66 },
      ],
    });
  });

  it("supports negative adjustments when allowNegative is true", () => {
    const result = computeSharesSplit({
      amountCents: -100,
      paidBy: "u2",
      allowNegative: true,
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 2 },
      ],
    });

    expect(result).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: -33, shares: 1, percentage: 33.33 },
        { user_id: "u2", share_cents: -67, shares: 2, percentage: 66.67 },
      ],
    });
  });

  it("rejects invalid amounts, empty/invalid/duplicate participants, and invalid share weights", () => {
    expect(
      computeSharesSplit({
        amountCents: 0,
        paidBy: "u1",
        participants: [{ userId: "u1", shares: 1 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a positive integer in minor units.",
    });

    expect(
      computeSharesSplit({
        amountCents: -100,
        paidBy: "u1",
        participants: [{ userId: "u1", shares: 1 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a positive integer in minor units.",
    });

    expect(
      computeSharesSplit({
        amountCents: 0,
        paidBy: "u1",
        allowNegative: true,
        participants: [{ userId: "u1", shares: 1 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a non-zero integer in minor units.",
    });

    expect(
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [],
      }),
    ).toEqual({
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Select at least one participant for the split.",
    });

    expect(
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [{ userId: "", shares: 1 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PARTICIPANT",
      message: "Invalid participant in split breakdown.",
    });

    expect(
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", shares: 1 },
          { userId: "u1", shares: 2 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "DUPLICATE_PARTICIPANT",
      message: "Duplicate participant in split breakdown.",
    });

    expect(
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", shares: -0.1 },
          { userId: "u2", shares: 1 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARES",
      message: "Share weights must be non-negative numbers.",
    });

    expect(
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [{ userId: "u1", shares: Number.NaN }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARES",
      message: "Share weights must be non-negative numbers.",
    });

    expect(
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [{ userId: "u1", shares: 1.12345 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARES_PRECISION",
      message: "Share weights support up to 4 decimal places.",
    });

    expect(
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", shares: 0 },
          { userId: "u2", shares: 0 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARES",
      message: "Total shares must be greater than zero.",
    });
  });
});

describe("computeExactSplit", () => {
  it("accepts exact splits summing to amountCents including 0-cent participants", () => {
    const result = computeExactSplit({
      amountCents: 1000,
      participants: [
        { userId: "u1", shareCents: 750 },
        { userId: "u2", shareCents: 0 },
        { userId: "u3", shareCents: 250 },
      ],
    });

    expect(result).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 750 },
        { user_id: "u2", share_cents: 0 },
        { user_id: "u3", share_cents: 250 },
      ],
    });
  });

  it("supports negative adjustments with zero or negative shares when allowNegative is true", () => {
    const result = computeExactSplit({
      amountCents: -500,
      allowNegative: true,
      participants: [
        { userId: "u1", shareCents: -500 },
        { userId: "u2", shareCents: 0 },
      ],
    });

    expect(result).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: -500 },
        { user_id: "u2", share_cents: 0 },
      ],
    });
  });

  it("rejects invalid amounts, empty/invalid/duplicate participants, invalid shares, and sum mismatches", () => {
    expect(
      computeExactSplit({
        amountCents: 0,
        participants: [{ userId: "u1", shareCents: 0 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a positive integer in minor units.",
    });

    expect(
      computeExactSplit({
        amountCents: -100,
        participants: [{ userId: "u1", shareCents: -100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a positive integer in minor units.",
    });

    expect(
      computeExactSplit({
        amountCents: 0,
        allowNegative: true,
        participants: [{ userId: "u1", shareCents: 0 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount must be a non-zero integer in minor units.",
    });

    expect(
      computeExactSplit({
        amountCents: 100,
        participants: [],
      }),
    ).toEqual({
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Select at least one participant for the split.",
    });

    expect(
      computeExactSplit({
        amountCents: 100,
        participants: [{ userId: "", shareCents: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PARTICIPANT",
      message: "Invalid participant in split breakdown.",
    });

    expect(
      computeExactSplit({
        amountCents: 100,
        participants: [
          { userId: "u1", shareCents: 50 },
          { userId: "u1", shareCents: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "DUPLICATE_PARTICIPANT",
      message: "Duplicate participant in split breakdown.",
    });

    expect(
      computeExactSplit({
        amountCents: 100,
        participants: [
          { userId: "u1", shareCents: 50.5 },
          { userId: "u2", shareCents: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARE",
      message: "Exact split amounts must be non-negative integer minor units.",
    });

    expect(
      computeExactSplit({
        amountCents: 100,
        participants: [
          { userId: "u1", shareCents: -1 },
          { userId: "u2", shareCents: 101 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARE",
      message: "Exact split amounts must be non-negative integer minor units.",
    });

    expect(
      computeExactSplit({
        amountCents: -100,
        allowNegative: true,
        participants: [
          { userId: "u1", shareCents: 1 },
          { userId: "u2", shareCents: -101 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARE",
      message:
        "Exact split amounts for negative adjustments must be zero or negative integer minor units.",
    });

    expect(
      computeExactSplit({
        amountCents: 100,
        participants: [
          { userId: "u1", shareCents: 60 },
          { userId: "u2", shareCents: 39 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_SUM_MISMATCH",
      message: "Split breakdown (99) must equal amount_cents (100).",
    });
  });
});

describe("validateSplitBreakdown", () => {
  const activeMembers = ["u1", "u2", "u3"];

  it("validates EQUAL and EXACT splits and normalizes optional percentage/shares precision", () => {
    const equalResult = validateSplitBreakdown({
      amountCents: 100,
      splitMethod: "EQUAL",
      activeMemberIds: activeMembers,
      splitBreakdown: [
        { user_id: "u1", share_cents: 50, percentage: 50.004 },
        { user_id: "u2", share_cents: 50, percentage: 49.996 },
      ],
    });
    expect(equalResult).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 50, percentage: 50 },
        { user_id: "u2", share_cents: 50, percentage: 50 },
      ],
    });

    const exactResult = validateSplitBreakdown({
      amountCents: 500,
      splitMethod: "EXACT",
      activeMemberIds: activeMembers,
      splitBreakdown: [
        { user_id: "u1", share_cents: 500, shares: 1.23456 },
        { user_id: "u2", share_cents: 0, shares: 0 },
      ],
    });
    expect(exactResult).toEqual({
      ok: true,
      breakdown: [
        { user_id: "u1", share_cents: 500, shares: 1.2346 },
        { user_id: "u2", share_cents: 0, shares: 0 },
      ],
    });
  });

  it("rejects invalid amount, split method, and empty breakdown", () => {
    expect(
      validateSplitBreakdown({
        amountCents: 0,
        splitMethod: "EQUAL",
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u1", share_cents: 0 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount_cents must be a positive integer.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: -100,
        splitMethod: "EQUAL",
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u1", share_cents: -100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount_cents must be a positive integer.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 0,
        splitMethod: "EQUAL",
        allowNegative: true,
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u1", share_cents: 0 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Expense amount_cents must be a non-zero integer.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "CUSTOM" as ExpenseSplitMethod,
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u1", share_cents: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SPLIT_METHOD",
      message: "Split method must be EQUAL, PERCENTAGE, EXACT, or SHARES.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "EQUAL",
        activeMemberIds: activeMembers,
        splitBreakdown: [],
      }),
    ).toEqual({
      ok: false,
      code: "NO_PARTICIPANTS",
      message: "Split breakdown must include at least one active group member.",
    });
  });

  it("rejects empty user_id, former/non-group members, duplicate users, and invalid share_cents", () => {
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "EXACT",
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "", share_cents: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SPLIT_PARTICIPANT",
      message: "Each split entry must reference a valid user_id.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "EXACT",
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u-former", share_cents: 100 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SPLIT_PARTICIPANT",
      message:
        "Former or non-group members cannot be included in new expense splits.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "EXACT",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 50 },
          { user_id: "u1", share_cents: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "DUPLICATE_PARTICIPANT",
      message: "Duplicate user_id in split breakdown.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "EXACT",
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u1", share_cents: 100.5 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARE",
      message: "Each share_cents value must be a safe integer.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "EXACT",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: -10 },
          { user_id: "u2", share_cents: 110 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARE",
      message: "Share amounts cannot be negative for standard expenses.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: -100,
        splitMethod: "EXACT",
        allowNegative: true,
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 10 },
          { user_id: "u2", share_cents: -110 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARE",
      message: "Share amounts cannot be positive for negative adjustments.",
    });

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "EXACT",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 60 },
          { user_id: "u2", share_cents: 30 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_SUM_MISMATCH",
      message: "Split breakdown (90) must equal amount_cents (100).",
    });
  });

  it("validates PERCENTAGE breakdowns with and without paidBy across positive and negative amounts", () => {
    // Missing percentage on one item when another has it
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "PERCENTAGE",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 50, percentage: 50 },
          { user_id: "u2", share_cents: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PERCENTAGE",
      message: "Each split entry must include a percentage.",
    });

    // Invalid percentage range
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "PERCENTAGE",
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u1", share_cents: 100, percentage: 101 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_PERCENTAGE",
      message: "Split percentages must be between 0 and 100.",
    });

    // Percentage sum != 100%
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "PERCENTAGE",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 50, percentage: 50 },
          { user_id: "u2", share_cents: 50, percentage: 49 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "PERCENTAGE_SUM_MISMATCH",
      message: "Percentage split must sum to 100.00% (currently 99.00%).",
    });

    // With paidBy: exact match succeeds, wrong cent recipient fails
    expect(
      validateSplitBreakdown({
        amountCents: 101,
        splitMethod: "PERCENTAGE",
        paidBy: "u2",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 50, percentage: 50 },
          { user_id: "u2", share_cents: 51, percentage: 50 },
        ],
      }).ok,
    ).toBe(true);

    expect(
      validateSplitBreakdown({
        amountCents: 101,
        splitMethod: "PERCENTAGE",
        paidBy: "u2",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 51, percentage: 50 },
          { user_id: "u2", share_cents: 50, percentage: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_MISMATCH",
      message:
        "Split share_cents must match the deterministic percentage allocation.",
    });

    // Without paidBy: 0% must have 0 cents; non-zero accepts floor or floor+1 (positive)
    expect(
      validateSplitBreakdown({
        amountCents: 101,
        splitMethod: "PERCENTAGE",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 51, percentage: 50 },
          { user_id: "u2", share_cents: 50, percentage: 50 },
          { user_id: "u3", share_cents: 0, percentage: 0 },
        ],
      }).ok,
    ).toBe(true);

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "PERCENTAGE",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 99, percentage: 100 },
          { user_id: "u2", share_cents: 1, percentage: 0 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_MISMATCH",
      message:
        "Split share_cents must match the deterministic percentage allocation.",
    });

    // Without paidBy, negative adjustment: floor or floor-1 accepted, floor+1 rejected
    expect(
      validateSplitBreakdown({
        amountCents: -101,
        splitMethod: "PERCENTAGE",
        allowNegative: true,
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: -51, percentage: 50 },
          { user_id: "u2", share_cents: -50, percentage: 50 },
        ],
      }).ok,
    ).toBe(true);

    expect(
      validateSplitBreakdown({
        amountCents: -101,
        splitMethod: "PERCENTAGE",
        allowNegative: true,
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: -52, percentage: 50 },
          { user_id: "u2", share_cents: -49, percentage: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_MISMATCH",
      message:
        "Split share_cents must match the deterministic percentage allocation.",
    });
  });

  it("validates SHARES breakdowns with and without paidBy across positive and negative amounts", () => {
    // Missing shares on one item when another has it
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "SHARES",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 50, shares: 1 },
          { user_id: "u2", share_cents: 50 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARES",
      message: "Each split entry must include a shares weight.",
    });

    // Negative shares weight
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "SHARES",
        activeMemberIds: activeMembers,
        splitBreakdown: [{ user_id: "u1", share_cents: 100, shares: -1 }],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARES",
      message: "Split shares must be non-negative numbers.",
    });

    // Total shares <= 0
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "SHARES",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 50, shares: 0 },
          { user_id: "u2", share_cents: 50, shares: 0 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "INVALID_SHARES",
      message: "Total shares must be greater than zero.",
    });

    // With paidBy: exact match succeeds, wrong cent recipient fails
    expect(
      validateSplitBreakdown({
        amountCents: 101,
        splitMethod: "SHARES",
        paidBy: "u2",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 50, shares: 1 },
          { user_id: "u2", share_cents: 51, shares: 1 },
        ],
      }).ok,
    ).toBe(true);

    expect(
      validateSplitBreakdown({
        amountCents: 101,
        splitMethod: "SHARES",
        paidBy: "u2",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 51, shares: 1 },
          { user_id: "u2", share_cents: 50, shares: 1 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_MISMATCH",
      message:
        "Split share_cents must match the deterministic shares allocation.",
    });

    // Without paidBy: 0 shares must have 0 cents; positive accepts floor or floor+1
    expect(
      validateSplitBreakdown({
        amountCents: 101,
        splitMethod: "SHARES",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 51, shares: 1 },
          { user_id: "u2", share_cents: 50, shares: 1 },
          { user_id: "u3", share_cents: 0, shares: 0 },
        ],
      }).ok,
    ).toBe(true);

    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "SHARES",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 99, shares: 1 },
          { user_id: "u2", share_cents: 1, shares: 0 },
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_MISMATCH",
      message:
        "Split share_cents must match the deterministic shares allocation.",
    });

    // Without paidBy, negative adjustment
    expect(
      validateSplitBreakdown({
        amountCents: -101,
        splitMethod: "SHARES",
        allowNegative: true,
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: -51, shares: 1 },
          { user_id: "u2", share_cents: -50, shares: 1 },
        ],
      }).ok,
    ).toBe(true);

    expect(
      validateSplitBreakdown({
        amountCents: -101,
        splitMethod: "SHARES",
        allowNegative: true,
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: -52, shares: 1 },
          { user_id: "u2", share_cents: -49, percentage: 50, shares: 1 } as SplitBreakdownItem,
        ],
      }),
    ).toEqual({
      ok: false,
      code: "SPLIT_MISMATCH",
      message:
        "Split share_cents must match the deterministic shares allocation.",
    });

    // When shares field is omitted entirely on SHARES method, sum validation still passes
    expect(
      validateSplitBreakdown({
        amountCents: 100,
        splitMethod: "SHARES",
        activeMemberIds: activeMembers,
        splitBreakdown: [
          { user_id: "u1", share_cents: 60 },
          { user_id: "u2", share_cents: 40 },
        ],
      }).ok,
    ).toBe(true);
  });
});

describe("convertForeignAmountToBaseMinorUnits", () => {
  it("returns originalAmountCents unchanged when normalized currencies match", () => {
    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 1234,
        originalCurrency: " usd ",
        exchangeRate: 1.5,
        baseCurrency: "USD",
      }),
    ).toBe(1234);
  });

  it("converts between 2-decimal currencies using 1e6 scaling and half-up rounding", () => {
    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 1000,
        originalCurrency: "EUR",
        exchangeRate: 1.1,
        baseCurrency: "USD",
      }),
    ).toBe(1100);

    // 100 cents * 1.005 = 100.5 -> rounds half-up to 101
    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 100,
        originalCurrency: "EUR",
        exchangeRate: 1.005,
        baseCurrency: "USD",
      }),
    ).toBe(101);
  });

  it("adjusts for minor-digit differences (JPY 0-decimal <-> USD 2-decimal)", () => {
    // 1000 JPY * 0.0067 USD/JPY = $6.70 = 670 cents
    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 1000,
        originalCurrency: "JPY",
        exchangeRate: 0.0067,
        baseCurrency: "USD",
      }),
    ).toBe(670);

    // 1000 cents ($10.00) * 150 JPY/USD = 1500 JPY
    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 1000,
        originalCurrency: "USD",
        exchangeRate: 150,
        baseCurrency: "JPY",
      }),
    ).toBe(1500);
  });

  it("returns null for invalid amounts, rates, currency codes, or sub-unit underflow to 0", () => {
    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 0,
        originalCurrency: "EUR",
        exchangeRate: 1.1,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: -100,
        originalCurrency: "EUR",
        exchangeRate: 1.1,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 10.5,
        originalCurrency: "EUR",
        exchangeRate: 1.1,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 100,
        originalCurrency: "EUR",
        exchangeRate: 0,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 100,
        originalCurrency: "EUR",
        exchangeRate: -1.1,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 100,
        originalCurrency: "EUR",
        exchangeRate: Number.NaN,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 100,
        originalCurrency: "EUR",
        exchangeRate: 1e-9,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 100,
        originalCurrency: "US",
        exchangeRate: 1.1,
        baseCurrency: "USD",
      }),
    ).toBeNull();

    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 100,
        originalCurrency: "EUR",
        exchangeRate: 1.1,
        baseCurrency: "USDD",
      }),
    ).toBeNull();

    // 1 cent USD -> JPY at rate 0.0001 -> 0.000001 JPY -> rounds to 0 -> null
    expect(
      convertForeignAmountToBaseMinorUnits({
        originalAmountCents: 1,
        originalCurrency: "USD",
        exchangeRate: 0.0001,
        baseCurrency: "JPY",
      }),
    ).toBeNull();
  });
});
