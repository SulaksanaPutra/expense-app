import { describe, expect, it } from "vitest";
import { ValidationDomainError } from "@/lib/errors";
import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
  resolveSplitBreakdown,
} from "@/lib/transform/expense-splits";
import { SPLIT_METHOD } from "@/types";

function expectValidationCode(fn: () => unknown, expectedCode: string): void {
  try {
    fn();
    expect.unreachable(`Expected ValidationDomainError(${expectedCode})`);
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationDomainError);
    if (err instanceof ValidationDomainError) {
      expect(err.details?.code).toBe(expectedCode);
    }
  }
}

describe("computeEqualSplit", () => {
  it("distributes positive and negative remainders payer-first", () => {
    expect(
      computeEqualSplit({
        amountCents: 100,
        paidBy: "u2",
        participantIds: ["u1", "u2", "u3"],
      }),
    ).toEqual([
      { user_id: "u1", share_cents: 33, percentage: 33.33 },
      { user_id: "u2", share_cents: 34, percentage: 33.34 },
      { user_id: "u3", share_cents: 33, percentage: 33.33 },
    ]);

    const neg = computeEqualSplit({
      amountCents: -100,
      paidBy: "u3",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(neg.map((r) => r.share_cents)).toEqual([-33, -33, -34]);
    expect(neg.reduce((sum, r) => sum + r.share_cents, 0)).toBe(-100);
  });

  it("falls back to participant order when payer is outside the split", () => {
    const res = computeEqualSplit({
      amountCents: 10,
      paidBy: "outsider",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(res.map((r) => r.share_cents)).toEqual([4, 3, 3]);
  });

  it("deduplicates IDs, filters empty strings, and guards non-finite amounts or non-arrays", () => {
    expect(
      computeEqualSplit({
        amountCents: 100,
        paidBy: "u1",
        participantIds: ["u1", "", "u1", "u2"],
      }),
    ).toEqual([
      { user_id: "u1", share_cents: 50, percentage: 50 },
      { user_id: "u2", share_cents: 50, percentage: 50 },
    ]);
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
        amountCents: 100,
        paidBy: "u1",
        participantIds: ["", ""],
      }),
    ).toEqual([]);
    expect(
      computeEqualSplit({
        amountCents: 100,
        paidBy: "u1",
        participantIds: null as unknown as string[],
      }),
    ).toEqual([]);
  });

  it("handles MAX_SAFE_INTEGER and normalizes -0 to +0", () => {
    const maxSplit = computeEqualSplit({
      amountCents: Number.MAX_SAFE_INTEGER,
      paidBy: "u1",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(maxSplit.map((r) => r.share_cents)).toEqual([
      3002399751580331, 3002399751580330, 3002399751580330,
    ]);

    const zeroSplit = computeEqualSplit({
      amountCents: -0,
      paidBy: "u1",
      participantIds: ["u1", "u2"],
    });
    expect(Object.is(zeroSplit[0].share_cents, 0)).toBe(true);
    expect(Object.is(zeroSplit[1].share_cents, 0)).toBe(true);
  });
});

describe("computePercentageSplit", () => {
  it("excludes 0% participants from remainder distribution even when payer is 0%", () => {
    const res = computePercentageSplit({
      amountCents: 100,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 0 },
        { userId: "u2", percentage: 33.33 },
        { userId: "u3", percentage: 33.33 },
        { userId: "u4", percentage: 33.34 },
      ],
    });
    expect(res[0]).toEqual({ user_id: "u1", share_cents: 0, percentage: 0 });
    expect(res.reduce((sum, r) => sum + r.share_cents, 0)).toBe(100);
  });

  it("supports negative adjustments when allowNegative is true and normalizes -0", () => {
    const res = computePercentageSplit({
      amountCents: -101,
      paidBy: "u2",
      allowNegative: true,
      participants: [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
        { userId: "u3", percentage: -0 },
      ],
    });
    expect(res).toEqual([
      { user_id: "u1", share_cents: -50, percentage: 50 },
      { user_id: "u2", share_cents: -51, percentage: 50 },
      { user_id: "u3", share_cents: 0, percentage: 0 },
    ]);
    expect(Object.is(res[2].percentage, 0)).toBe(true);
    expect(Object.is(res[2].share_cents, 0)).toBe(true);
  });

  it("rejects invalid amounts, duplicates, non-finite/out-of-range percentages, precision > 2dp, and sum mismatch", () => {
    expectValidationCode(
      () =>
        computePercentageSplit({
          amountCents: 0,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 100 }],
        }),
      "INVALID_AMOUNT",
    );
    expectValidationCode(
      () =>
        computePercentageSplit({
          amountCents: -100,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 100 }],
        }),
      "INVALID_AMOUNT",
    );
    expectValidationCode(
      () =>
        computePercentageSplit({
          amountCents: Number.NaN,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 100 }],
        }),
      "INVALID_AMOUNT",
    );
    expectValidationCode(
      () =>
        computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", percentage: 50 },
            { userId: "u1", percentage: 50 },
          ],
        }),
      "DUPLICATE_PARTICIPANT",
    );
    expectValidationCode(
      () =>
        computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: Number.NaN }],
        }),
      "INVALID_PERCENTAGE",
    );
    expectValidationCode(
      () =>
        computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [
            { userId: "u1", percentage: 50.004 },
            { userId: "u2", percentage: 49.996 },
          ],
        }),
      "INVALID_PERCENTAGE_PRECISION",
    );
    expectValidationCode(
      () =>
        computePercentageSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", percentage: 99.99 }],
        }),
      "PERCENTAGE_SUM_MISMATCH",
    );
  });
});

describe("computeSharesSplit", () => {
  it("computes fractional weights, excludes 0-share members from remainders, and sums to 100%", () => {
    const res = computeSharesSplit({
      amountCents: 100,
      paidBy: "u2",
      participants: [
        { userId: "u1", shares: 1.5 },
        { userId: "u2", shares: 1.5 },
        { userId: "u3", shares: 0 },
        { userId: "u4", shares: 1.5 },
      ],
    });
    expect(res[2]).toEqual({
      user_id: "u3",
      share_cents: 0,
      shares: 0,
      percentage: 0,
    });
    expect(res[1].share_cents).toBe(34);
    expect(res.reduce((sum, r) => sum + r.share_cents, 0)).toBe(100);
    expect(
      Math.round(res.reduce((sum, r) => sum + (r.percentage ?? 0), 0) * 100),
    ).toBe(10_000);
  });

  it("rejects all-zero, negative, non-finite, and over-precise shares", () => {
    expectValidationCode(
      () =>
        computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", shares: 0 }],
        }),
      "INVALID_SHARES",
    );
    expectValidationCode(
      () =>
        computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", shares: -1 }],
        }),
      "INVALID_SHARES",
    );
    expectValidationCode(
      () =>
        computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", shares: Number.POSITIVE_INFINITY }],
        }),
      "INVALID_SHARES",
    );
    expectValidationCode(
      () =>
        computeSharesSplit({
          amountCents: 100,
          paidBy: "u1",
          participants: [{ userId: "u1", shares: 1.00004 }],
        }),
      "INVALID_SHARES_PRECISION",
    );
  });
});

describe("resolveSplitBreakdown", () => {
  it("enforces percentage and share precision without silent pre-rounding", () => {
    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: 1000,
          splitMethod: SPLIT_METHOD.PERCENTAGE,
          activeMemberIds: ["u1", "u2"],
          splitBreakdown: [
            { user_id: "u1", share_cents: 500, percentage: 50.004 },
            { user_id: "u2", share_cents: 500, percentage: 49.996 },
          ],
        }),
      "INVALID_PERCENTAGE_PRECISION",
    );

    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: 1000,
          splitMethod: SPLIT_METHOD.SHARES,
          activeMemberIds: ["u1", "u2"],
          splitBreakdown: [
            { user_id: "u1", share_cents: 500, shares: 1.00004 },
            { user_id: "u2", share_cents: 500, shares: 0.99996 },
          ],
        }),
      "INVALID_SHARES_PRECISION",
    );
  });

  it("rejects NaN, Infinity, or out-of-range percentage/shares on EXACT and partial splits", () => {
    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: 1000,
          splitMethod: SPLIT_METHOD.EXACT,
          activeMemberIds: ["u1"],
          splitBreakdown: [
            { user_id: "u1", share_cents: 1000, percentage: Number.NaN },
          ],
        }),
      "INVALID_PERCENTAGE",
    );
    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: 1000,
          splitMethod: SPLIT_METHOD.EXACT,
          activeMemberIds: ["u1"],
          splitBreakdown: [
            {
              user_id: "u1",
              share_cents: 1000,
              shares: Number.POSITIVE_INFINITY,
            },
          ],
        }),
      "INVALID_SHARES",
    );
    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: 1000,
          splitMethod: SPLIT_METHOD.PERCENTAGE,
          activeMemberIds: ["u1", "u2"],
          splitBreakdown: [
            { user_id: "u1", share_cents: 500, percentage: 150 },
            { user_id: "u2", share_cents: 500 },
          ],
        }),
      "INVALID_PERCENTAGE",
    );
  });

  it("detects BigInt sum mismatches above MAX_SAFE_INTEGER and rejects empty user_id", () => {
    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: Number.MAX_SAFE_INTEGER,
          splitMethod: SPLIT_METHOD.EXACT,
          activeMemberIds: ["u1", "u2"],
          splitBreakdown: [
            { user_id: "u1", share_cents: Number.MAX_SAFE_INTEGER },
            { user_id: "u2", share_cents: 1 },
          ],
        }),
      "SPLIT_SUM_MISMATCH",
    );
    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: 100,
          splitMethod: SPLIT_METHOD.EXACT,
          activeMemberIds: ["", "u1"],
          splitBreakdown: [{ user_id: "", share_cents: 100 }],
        }),
      "INVALID_SPLIT_PARTICIPANT",
    );
  });

  it("normalizes -0 share_cents and enforces sign matching for negative adjustments", () => {
    const exact = resolveSplitBreakdown({
      amountCents: 500,
      splitMethod: SPLIT_METHOD.EXACT,
      activeMemberIds: ["u1", "u2"],
      splitBreakdown: [
        { user_id: "u1", share_cents: 500 },
        { user_id: "u2", share_cents: -0 },
      ],
    });
    expect(Object.is(exact[1].share_cents, 0)).toBe(true);

    expectValidationCode(
      () =>
        resolveSplitBreakdown({
          amountCents: -500,
          allowNegative: true,
          splitMethod: SPLIT_METHOD.EXACT,
          activeMemberIds: ["u1", "u2"],
          splitBreakdown: [
            { user_id: "u1", share_cents: -600 },
            { user_id: "u2", share_cents: 100 },
          ],
        }),
      "INVALID_SHARE",
    );
  });
});
