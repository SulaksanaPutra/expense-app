import { describe, expect, it } from "vitest";
import { ValidationDomainError } from "@/lib/errors";
import { expensesService } from "@/services/expenses.service";
import { EXPENSE_CATEGORY, type ExpenseSplitMethod, type SplitBreakdownItem } from "@/types";

function expectValidationCode(fn: () => unknown, code: string) {
  try {
    fn();
    expect.unreachable(`Expected ValidationDomainError(${code})`);
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationDomainError);
    expect((err as ValidationDomainError).code).toBe("VALIDATION_ERROR");
    expect((err as ValidationDomainError).details?.code).toBe(code);
  }
}

describe("EXPENSE_CATEGORY", () => {
  it("exports the exact 7 canonical expense categories in order", () => {
    expect(Object.values(EXPENSE_CATEGORY)).toEqual([
      "Groceries",
      "Housing & Utilities",
      "Dining & Social",
      "Travel & Fuel",
      "Supplies & Misc",
      "Entertainment",
      "General",
    ]);
    expect(Object.values(EXPENSE_CATEGORY)).toHaveLength(7);
  });
});

describe("expensesService.computeEqualSplit", () => {
  it("assigns 100% and full amount to a single participant", () => {
    const result = expensesService.computeEqualSplit({
      amountCents: 2599,
      paidBy: "u1",
      participantIds: ["u1"],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 2599, percentage: 100 },
    ]);
  });

  it("splits evenly across 2 participants and assigns odd cent to payer", () => {
    const even = expensesService.computeEqualSplit({
      amountCents: 1000,
      paidBy: "u1",
      participantIds: ["u1", "u2"],
    });
    expect(even).toEqual([
      { user_id: "u1", share_cents: 500, percentage: 50 },
      { user_id: "u2", share_cents: 500, percentage: 50 },
    ]);

    const oddPayerSecond = expensesService.computeEqualSplit({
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
    const payerFirst = expensesService.computeEqualSplit({
      amountCents: 10000,
      paidBy: "u1",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(payerFirst).toEqual([
      { user_id: "u1", share_cents: 3334, percentage: 33.34 },
      { user_id: "u2", share_cents: 3333, percentage: 33.33 },
      { user_id: "u3", share_cents: 3333, percentage: 33.33 },
    ]);

    const payerMiddle = expensesService.computeEqualSplit({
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
    const result = expensesService.computeEqualSplit({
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
    const result = expensesService.computeEqualSplit({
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

    const sixWay = expensesService.computeEqualSplit({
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
    const zeroResult = expensesService.computeEqualSplit({
      amountCents: 0,
      paidBy: "u2",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(zeroResult).toEqual([
      { user_id: "u1", share_cents: 0, percentage: 33.33 },
      { user_id: "u2", share_cents: 0, percentage: 33.34 },
      { user_id: "u3", share_cents: 0, percentage: 33.33 },
    ]);

    const negativeResult = expensesService.computeEqualSplit({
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
    const result = expensesService.computeEqualSplit({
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
      expensesService.computeEqualSplit({
        amountCents: Number.NaN,
        paidBy: "u1",
        participantIds: ["u1"],
      }),
    ).toEqual([]);
    expect(
      expensesService.computeEqualSplit({
        amountCents: Number.POSITIVE_INFINITY,
        paidBy: "u1",
        participantIds: ["u1"],
      }),
    ).toEqual([]);
    expect(
      expensesService.computeEqualSplit({
        amountCents: Number.MAX_SAFE_INTEGER + 1,
        paidBy: "u1",
        participantIds: ["u1"],
      }),
    ).toEqual([]);
    expect(
      expensesService.computeEqualSplit({
        amountCents: 100,
        paidBy: "u1",
        participantIds: [],
      }),
    ).toEqual([]);
    expect(
      expensesService.computeEqualSplit({
        amountCents: 100,
        paidBy: "u1",
        participantIds: ["", ""],
      }),
    ).toEqual([]);
  });
});

describe("expensesService.computePercentageSplit", () => {
  it("computes exact percentage allocations with payer-first rounding", () => {
    const result = expensesService.computePercentageSplit({
      amountCents: 101,
      paidBy: "u2",
      participants: [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
      ],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 50, percentage: 50 },
      { user_id: "u2", share_cents: 51, percentage: 50 },
    ]);
  });

  it("supports 2-decimal percentages including floating-point edge values like 19.99% + 80.01%", () => {
    const result = expensesService.computePercentageSplit({
      amountCents: 10000,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 19.99 },
        { userId: "u2", percentage: 80.01 },
      ],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 1999, percentage: 19.99 },
      { user_id: "u2", share_cents: 8001, percentage: 80.01 },
    ]);
  });

  it("excludes 0% participants (even the payer) from receiving residual cents", () => {
    const result = expensesService.computePercentageSplit({
      amountCents: 101,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 0 },
        { userId: "u2", percentage: 50 },
        { userId: "u3", percentage: 50 },
      ],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 0, percentage: 0 },
      { user_id: "u2", share_cents: 51, percentage: 50 },
      { user_id: "u3", share_cents: 50, percentage: 50 },
    ]);
  });

  it("supports 100% on a single participant and negative amounts when allowNegative is true", () => {
    const single = expensesService.computePercentageSplit({
      amountCents: 1,
      paidBy: "u1",
      participants: [{ userId: "u1", percentage: 100 }],
    });
    expect(single).toEqual([{ user_id: "u1", share_cents: 1, percentage: 100 }]);

    const negative = expensesService.computePercentageSplit({
      amountCents: -101,
      paidBy: "u2",
      allowNegative: true,
      participants: [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
      ],
    });
    expect(negative).toEqual([
      { user_id: "u1", share_cents: -50, percentage: 50 },
      { user_id: "u2", share_cents: -51, percentage: 50 },
    ]);
  });

  it("rejects zero, negative (without allowNegative), and non-safe-integer amounts", () => {
    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 0,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 100 }],
        }),
      "INVALID_AMOUNT",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 0,
          paidBy: "u1",
          allowNegative: true,
          participants: [{ userId: "u1", percentage: 100 }],
        }),
      "INVALID_AMOUNT",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: -500,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 100 }],
        }),
      "INVALID_AMOUNT",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: Number.NaN,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 100 }],
        }),
      "INVALID_AMOUNT",
    );
  });

  it("rejects empty, invalid, and duplicate participants", () => {
    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [],
        }),
      "NO_PARTICIPANTS",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "", percentage: 100 }],
        }),
      "INVALID_PARTICIPANT",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", percentage: 50 },
            { userId: "u1", percentage: 50 },
          ],
        }),
      "DUPLICATE_PARTICIPANT",
    );
  });

  it("rejects negative, >100, non-finite, >2-decimal, and non-100%-sum percentages", () => {
    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", percentage: -0.01 },
            { userId: "u2", percentage: 100.01 },
          ],
        }),
      "INVALID_PERCENTAGE",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 100.01 }],
        }),
      "INVALID_PERCENTAGE",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: Number.POSITIVE_INFINITY }],
        }),
      "INVALID_PERCENTAGE",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", percentage: 33.333 },
            { userId: "u2", percentage: 66.667 },
          ],
        }),
      "INVALID_PERCENTAGE_PRECISION",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", percentage: 50 },
            { userId: "u2", percentage: 49.99 },
          ],
        }),
      "PERCENTAGE_SUM_MISMATCH",
    );

    expectValidationCode(
      () =>
        expensesService.computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", percentage: 50 },
            { userId: "u2", percentage: 50.01 },
          ],
        }),
      "PERCENTAGE_SUM_MISMATCH",
    );
  });
});

describe("expensesService.computeSharesSplit", () => {
  it("computes equal weights (1:1:1) with payer-first penny and bps rounding", () => {
    const result = expensesService.computeSharesSplit({
      amountCents: 1000,
      paidBy: "u2",
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
      ],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 333, shares: 1, percentage: 33.33 },
      { user_id: "u2", share_cents: 334, shares: 1, percentage: 33.34 },
      { user_id: "u3", share_cents: 333, shares: 1, percentage: 33.33 },
    ]);
  });

  it("computes unequal weights (1:2:3 and 2:3:5) with exact cent and percentage conservation", () => {
    const oneTwoThree = expensesService.computeSharesSplit({
      amountCents: 1000,
      paidBy: "u1",
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 2 },
        { userId: "u3", shares: 3 },
      ],
    });

    expect(oneTwoThree).toEqual([
      { user_id: "u1", share_cents: 167, shares: 1, percentage: 16.67 },
      { user_id: "u2", share_cents: 333, shares: 2, percentage: 33.33 },
      { user_id: "u3", share_cents: 500, shares: 3, percentage: 50 },
    ]);

    const twoThreeFive = expensesService.computeSharesSplit({
      amountCents: 1000,
      paidBy: "u3",
      participants: [
        { userId: "u1", shares: 2 },
        { userId: "u2", shares: 3 },
        { userId: "u3", shares: 5 },
      ],
    });

    expect(twoThreeFive).toEqual([
      { user_id: "u1", share_cents: 200, shares: 2, percentage: 20 },
      { user_id: "u2", share_cents: 300, shares: 3, percentage: 30 },
      { user_id: "u3", share_cents: 500, shares: 5, percentage: 50 },
    ]);
  });

  it("supports up to 4 decimal share weights and excludes 0-share payer from remainders", () => {
    const zeroSharePayer = expensesService.computeSharesSplit({
      amountCents: 101,
      paidBy: "u1",
      participants: [
        { userId: "u1", shares: 0 },
        { userId: "u2", shares: 1.25 },
        { userId: "u3", shares: 1.25 },
      ],
    });

    expect(zeroSharePayer).toEqual([
      { user_id: "u1", share_cents: 0, shares: 0, percentage: 0 },
      { user_id: "u2", share_cents: 51, shares: 1.25, percentage: 50 },
      { user_id: "u3", share_cents: 50, shares: 1.25, percentage: 50 },
    ]);

    const fourDecimals = expensesService.computeSharesSplit({
      amountCents: 1000,
      paidBy: "u1",
      participants: [
        { userId: "u1", shares: 0.1234 },
        { userId: "u2", shares: 0.8766 },
      ],
    });

    expect(fourDecimals).toEqual([
      { user_id: "u1", share_cents: 124, shares: 0.1234, percentage: 12.34 },
      { user_id: "u2", share_cents: 876, shares: 0.8766, percentage: 87.66 },
    ]);
  });

  it("supports negative adjustments when allowNegative is true", () => {
    const result = expensesService.computeSharesSplit({
      amountCents: -100,
      paidBy: "u2",
      allowNegative: true,
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 2 },
      ],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: -33, shares: 1, percentage: 33.33 },
      { user_id: "u2", share_cents: -67, shares: 2, percentage: 66.67 },
    ]);
  });

  it("rejects invalid amounts, empty/invalid/duplicate participants, and invalid share weights", () => {
    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: 0,
          paidBy: "u1",
          participants: [{ userId: "u1", shares: 1 }],
        }),
      "INVALID_AMOUNT",
    );

    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: -100,
          paidBy: "u1",
          participants: [{ userId: "u1", shares: 1 }],
        }),
      "INVALID_AMOUNT",
    );

    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [],
        }),
      "NO_PARTICIPANTS",
    );

    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "", shares: 1 }],
        }),
      "INVALID_PARTICIPANT",
    );

    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", shares: 1 },
            { userId: "u1", shares: 2 },
          ],
        }),
      "DUPLICATE_PARTICIPANT",
    );

    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", shares: -0.1 },
            { userId: "u2", shares: 1 },
          ],
        }),
      "INVALID_SHARES",
    );

    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", shares: 1.12345 }],
        }),
      "INVALID_SHARES_PRECISION",
    );

    expectValidationCode(
      () =>
        expensesService.computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", shares: 0 },
            { userId: "u2", shares: 0 },
          ],
        }),
      "INVALID_SHARES",
    );
  });
});

describe("expensesService.computeExactSplit", () => {
  it("accepts exact splits summing to amountCents including 0-cent participants", () => {
    const result = expensesService.computeExactSplit({
      amountCents: 1000,
      participants: [
        { userId: "u1", shareCents: 750 },
        { userId: "u2", shareCents: 0 },
        { userId: "u3", shareCents: 250 },
      ],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: 750 },
      { user_id: "u2", share_cents: 0 },
      { user_id: "u3", share_cents: 250 },
    ]);
  });

  it("supports negative adjustments with zero or negative shares when allowNegative is true", () => {
    const result = expensesService.computeExactSplit({
      amountCents: -500,
      allowNegative: true,
      participants: [
        { userId: "u1", shareCents: -500 },
        { userId: "u2", shareCents: 0 },
      ],
    });

    expect(result).toEqual([
      { user_id: "u1", share_cents: -500 },
      { user_id: "u2", share_cents: 0 },
    ]);
  });

  it("rejects invalid amounts, empty/invalid/duplicate participants, invalid shares, and sum mismatches", () => {
    expectValidationCode(
      () =>
        expensesService.computeExactSplit({
          amountCents: 0,
          participants: [{ userId: "u1", shareCents: 0 }],
        }),
      "INVALID_AMOUNT",
    );

    expectValidationCode(
      () =>
        expensesService.computeExactSplit({
          amountCents: 100,
          participants: [],
        }),
      "NO_PARTICIPANTS",
    );

    expectValidationCode(
      () =>
        expensesService.computeExactSplit({
          amountCents: 100,
          participants: [{ userId: "", shareCents: 100 }],
        }),
      "INVALID_PARTICIPANT",
    );

    expectValidationCode(
      () =>
        expensesService.computeExactSplit({
          amountCents: 100,
          participants: [
            { userId: "u1", shareCents: 50 },
            { userId: "u1", shareCents: 50 },
          ],
        }),
      "DUPLICATE_PARTICIPANT",
    );

    expectValidationCode(
      () =>
        expensesService.computeExactSplit({
          amountCents: 100,
          participants: [
            { userId: "u1", shareCents: 50.5 },
            { userId: "u2", shareCents: 50 },
          ],
        }),
      "INVALID_SHARE",
    );

    expectValidationCode(
      () =>
        expensesService.computeExactSplit({
          amountCents: 100,
          participants: [
            { userId: "u1", shareCents: 60 },
            { userId: "u2", shareCents: 39 },
          ],
        }),
      "SPLIT_SUM_MISMATCH",
    );
  });
});

describe("expensesService.resolveSplitBreakdown", () => {
  const activeMembers = ["u1", "u2", "u3"];

  it("validates EQUAL and EXACT splits and normalizes optional percentage/shares precision", () => {
    const equalResult = expensesService.resolveSplitBreakdown({
      amountCents: 100,
      splitMethod: "EQUAL",
      activeMemberIds: activeMembers,
      splitBreakdown: [
        { user_id: "u1", share_cents: 50, percentage: 50.004 },
        { user_id: "u2", share_cents: 50, percentage: 49.996 },
      ],
    });
    expect(equalResult).toEqual([
      { user_id: "u1", share_cents: 50, percentage: 50 },
      { user_id: "u2", share_cents: 50, percentage: 50 },
    ]);

    const exactResult = expensesService.resolveSplitBreakdown({
      amountCents: 500,
      splitMethod: "EXACT",
      activeMemberIds: activeMembers,
      splitBreakdown: [
        { user_id: "u1", share_cents: 500, shares: 1.23456 },
        { user_id: "u2", share_cents: 0, shares: 0 },
      ],
    });
    expect(exactResult).toEqual([
      { user_id: "u1", share_cents: 500, shares: 1.2346 },
      { user_id: "u2", share_cents: 0, shares: 0 },
    ]);
  });

  it("rejects invalid amount, split method, empty breakdown, and non-members", () => {
    expectValidationCode(
      () =>
        expensesService.resolveSplitBreakdown({
          amountCents: 0,
          splitMethod: "EQUAL",
          activeMemberIds: activeMembers,
          splitBreakdown: [{ user_id: "u1", share_cents: 0 }],
        }),
      "INVALID_AMOUNT",
    );

    expectValidationCode(
      () =>
        expensesService.resolveSplitBreakdown({
          amountCents: 100,
          splitMethod: "CUSTOM" as ExpenseSplitMethod,
          activeMemberIds: activeMembers,
          splitBreakdown: [{ user_id: "u1", share_cents: 100 }],
        }),
      "INVALID_SPLIT_METHOD",
    );

    expectValidationCode(
      () =>
        expensesService.resolveSplitBreakdown({
          amountCents: 100,
          splitMethod: "EQUAL",
          activeMemberIds: activeMembers,
          splitBreakdown: [],
        }),
      "NO_PARTICIPANTS",
    );

    expectValidationCode(
      () =>
        expensesService.resolveSplitBreakdown({
          amountCents: 100,
          splitMethod: "EXACT",
          activeMemberIds: activeMembers,
          splitBreakdown: [{ user_id: "u-former", share_cents: 100 }],
        }),
      "INVALID_SPLIT_PARTICIPANT",
    );
  });

  it("recomputes deterministic PERCENTAGE and SHARES allocations when metadata is present", () => {
    const pctRes = expensesService.resolveSplitBreakdown({
      amountCents: 101,
      splitMethod: "PERCENTAGE",
      paidBy: "u2",
      activeMemberIds: activeMembers,
      splitBreakdown: [
        { user_id: "u1", share_cents: 50, percentage: 50 },
        { user_id: "u2", share_cents: 51, percentage: 50 },
      ],
    });
    expect(pctRes).toEqual([
      { user_id: "u1", share_cents: 50, percentage: 50 },
      { user_id: "u2", share_cents: 51, percentage: 50 },
    ]);

    const sharesRes = expensesService.resolveSplitBreakdown({
      amountCents: 101,
      splitMethod: "SHARES",
      paidBy: "u2",
      activeMemberIds: activeMembers,
      splitBreakdown: [
        { user_id: "u1", share_cents: 50, shares: 1 },
        { user_id: "u2", share_cents: 51, shares: 1 },
      ],
    });
    expect(sharesRes).toEqual([
      { user_id: "u1", share_cents: 50, shares: 1, percentage: 50 },
      { user_id: "u2", share_cents: 51, shares: 1, percentage: 50 },
    ]);

    const fallbackShares = expensesService.resolveSplitBreakdown({
      amountCents: 100,
      splitMethod: "SHARES",
      activeMemberIds: activeMembers,
      splitBreakdown: [
        { user_id: "u1", share_cents: 60 },
        { user_id: "u2", share_cents: 40 },
      ] as SplitBreakdownItem[],
    });
    expect(fallbackShares).toEqual([
      { user_id: "u1", share_cents: 60 },
      { user_id: "u2", share_cents: 40 },
    ]);
  });
});
