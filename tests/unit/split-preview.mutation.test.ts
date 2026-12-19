import { describe, expect, it } from "vitest";
import { computeSplitPreview } from "@/utils/split-preview";

describe("computeSplitPreview (mutation)", () => {
  it("normalizes non-finite and fractional amounts and returns exact empty previews for no valid participants", () => {
    const emptyEqual = computeSplitPreview({
      method: "EQUAL",
      amountCents: Number.NaN,
      participants: [{ userId: "" }],
    });
    expect(emptyEqual).toEqual({
      method: "EQUAL",
      totalCents: 0,
      allocatedCents: 0,
      remainingCents: 0,
      totalPercentage: 0,
      totalShares: 0,
      isBalanced: false,
      lines: [],
    });

    const emptyPct = computeSplitPreview({
      method: "PERCENTAGE",
      amountCents: 500.9,
      participants: [null as unknown as { userId: string }, { userId: "" }],
    });
    expect(emptyPct).toEqual({
      method: "PERCENTAGE",
      totalCents: 500,
      allocatedCents: 0,
      remainingCents: 500,
      totalPercentage: 0,
      totalShares: 0,
      isBalanced: false,
      lines: [],
    });

    const emptyShares = computeSplitPreview({
      method: "SHARES",
      amountCents: 300,
      participants: [],
    });
    expect(emptyShares).toEqual({
      method: "SHARES",
      totalCents: 300,
      allocatedCents: 0,
      remainingCents: 300,
      totalPercentage: 0,
      totalShares: 0,
      isBalanced: false,
      lines: [],
    });

    const emptyExact = computeSplitPreview({
      method: "EXACT",
      amountCents: 400,
      participants: [],
    });
    expect(emptyExact).toEqual({
      method: "EXACT",
      totalCents: 400,
      allocatedCents: 0,
      remainingCents: 400,
      totalPercentage: 0,
      totalShares: 0,
      isBalanced: false,
      lines: [],
    });
  });

  it("handles EQUAL splits with multi-cent remainders, payerIndex 0, no payer, and negative remainders", () => {
    const multiRem = computeSplitPreview({
      method: "EQUAL",
      amountCents: 101,
      paidBy: "u2",
      participants: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
    });
    expect(multiRem.lines).toEqual([
      { userId: "u1", shareCents: 34, percentage: 33.33 },
      { userId: "u2", shareCents: 34, percentage: 33.34 },
      { userId: "u3", shareCents: 33, percentage: 33.33 },
    ]);

    const payerZero = computeSplitPreview({
      method: "EQUAL",
      amountCents: 101,
      paidBy: "u1",
      participants: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
    });
    expect(payerZero.lines).toEqual([
      { userId: "u1", shareCents: 34, percentage: 33.34 },
      { userId: "u2", shareCents: 34, percentage: 33.33 },
      { userId: "u3", shareCents: 33, percentage: 33.33 },
    ]);

    const bpsMultiRem = computeSplitPreview({
      method: "EQUAL",
      amountCents: 700,
      paidBy: "u2",
      participants: Array.from({ length: 7 }, (_, i) => ({ userId: `u${i}` })),
    });
    expect(bpsMultiRem.lines[2]?.percentage).toBe(14.29);
    expect(bpsMultiRem.lines[0]?.percentage).toBe(14.29);
    expect(bpsMultiRem.lines[1]?.percentage).toBe(14.29);
    expect(bpsMultiRem.lines[3]?.percentage).toBe(14.29);
    expect(bpsMultiRem.lines[4]?.percentage).toBe(14.28);

    const noPayer = computeSplitPreview({
      method: "EQUAL",
      amountCents: 100,
      participants: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
    });
    expect(noPayer.lines).toEqual([
      { userId: "u1", shareCents: 34, percentage: 33.34 },
      { userId: "u2", shareCents: 33, percentage: 33.33 },
      { userId: "u3", shareCents: 33, percentage: 33.33 },
    ]);

    const neg = computeSplitPreview({
      method: "EQUAL",
      amountCents: -10,
      paidBy: "u2",
      participants: [
        { userId: "" },
        { userId: "u1" },
        { userId: "u2" },
        { userId: "u1" },
        { userId: "u3" },
      ],
    });
    expect(neg.isBalanced).toBe(false);
    expect(neg.allocatedCents).toBe(-10);
    expect(neg.lines).toEqual([
      { userId: "u1", shareCents: -3, percentage: 33.33 },
      { userId: "u2", shareCents: -4, percentage: 33.34 },
      { userId: "u3", shareCents: -3, percentage: 33.33 },
    ]);
  });

  it("handles PERCENTAGE splits with multi-cent remainder, no payer, zero/negative pcts, and zero total", () => {
    const multiRem = computeSplitPreview({
      method: "PERCENTAGE",
      amountCents: 102,
      paidBy: "u2",
      participants: [
        { userId: "u1", percentage: 33.33 },
        { userId: "u2", percentage: 33.33 },
        { userId: "u3", percentage: 33.34 },
      ],
    });
    expect(multiRem.isBalanced).toBe(true);
    expect(multiRem.allocatedCents).toBe(102);
    expect(multiRem.lines).toEqual([
      { userId: "u1", shareCents: 34, percentage: 33.33 },
      { userId: "u2", shareCents: 34, percentage: 33.33 },
      { userId: "u3", shareCents: 34, percentage: 33.34 },
    ]);

    const noPayer = computeSplitPreview({
      method: "PERCENTAGE",
      amountCents: 101,
      participants: [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
      ],
    });
    expect(noPayer.lines).toEqual([
      { userId: "u1", shareCents: 51, percentage: 50 },
      { userId: "u2", shareCents: 50, percentage: 50 },
    ]);

    const res = computeSplitPreview({
      method: "PERCENTAGE",
      amountCents: 100,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 0 },
        { userId: "u2", percentage: 33.33 },
        { userId: "u3", percentage: 33.33 },
        { userId: "u4", percentage: 33.34 },
        { userId: "u2", percentage: 99 },
      ],
    });
    expect(res.isBalanced).toBe(true);
    expect(res.lines[0]).toEqual({ userId: "u1", shareCents: 0, percentage: 0 });
    expect(res.lines[1]?.shareCents).toBe(34);
    expect(res.lines[2]?.shareCents).toBe(33);
    expect(res.lines[3]?.shareCents).toBe(33);

    const negPct = computeSplitPreview({
      method: "PERCENTAGE",
      amountCents: -101,
      paidBy: "u2",
      participants: [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
        { userId: "u3", percentage: -10 },
        { userId: "u4", percentage: Number.NaN },
      ],
    });
    expect(negPct.isBalanced).toBe(false);
    expect(negPct.allocatedCents).toBe(-101);
    expect(negPct.lines[0]?.shareCents).toBe(-50);
    expect(negPct.lines[1]?.shareCents).toBe(-51);
    expect(negPct.lines[2]?.percentage).toBe(0);
    expect(negPct.lines[3]?.percentage).toBe(0);

    const zeroAmt = computeSplitPreview({
      method: "PERCENTAGE",
      amountCents: 0,
      participants: [{ userId: "u1", percentage: 100 }],
    });
    expect(zeroAmt.isBalanced).toBe(false);
    expect(zeroAmt.allocatedCents).toBe(0);
  });

  it("handles SHARES splits with zero-weight exclusion, multi-cent remainders, no payer, and zero total", () => {
    const allZero = computeSplitPreview({
      method: "SHARES",
      amountCents: 500,
      participants: [
        { userId: "u1", shares: 0 },
        { userId: "u2", shares: -2 },
        { userId: "u3", shares: Number.NaN },
      ],
    });
    expect(allZero).toEqual({
      method: "SHARES",
      totalCents: 500,
      allocatedCents: 0,
      remainingCents: 500,
      totalPercentage: 0,
      totalShares: 0,
      isBalanced: false,
      lines: [
        { userId: "u1", shareCents: 0, percentage: 0 },
        { userId: "u2", shareCents: 0, percentage: 0 },
        { userId: "u3", shareCents: 0, percentage: 0 },
      ],
    });

    const tinyScaledZero = computeSplitPreview({
      method: "SHARES",
      amountCents: 500,
      participants: [{ userId: "u1", shares: 0.00001 }],
    });
    expect(tinyScaledZero.isBalanced).toBe(false);
    expect(tinyScaledZero.allocatedCents).toBe(0);

    const zeroWeightPayer = computeSplitPreview({
      method: "SHARES",
      amountCents: 101,
      paidBy: "u1",
      participants: [
        { userId: "u1", shares: 0 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
        { userId: "u4", shares: 1 },
      ],
    });
    expect(zeroWeightPayer.isBalanced).toBe(true);
    expect(zeroWeightPayer.lines).toEqual([
      { userId: "u1", shareCents: 0, percentage: 0 },
      { userId: "u2", shareCents: 34, percentage: 33.33 },
      { userId: "u3", shareCents: 34, percentage: 33.33 },
      { userId: "u4", shareCents: 33, percentage: 33.33 },
    ]);

    const noPayerShares = computeSplitPreview({
      method: "SHARES",
      amountCents: 100,
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
      ],
    });
    expect(noPayerShares.lines[0]?.shareCents).toBe(34);
    expect(noPayerShares.lines[1]?.shareCents).toBe(33);
    expect(noPayerShares.lines[2]?.shareCents).toBe(33);

    const zeroTotalShares = computeSplitPreview({
      method: "SHARES",
      amountCents: 0,
      participants: [{ userId: "u1", shares: 1 }],
    });
    expect(zeroTotalShares.isBalanced).toBe(false);

    const negShares = computeSplitPreview({
      method: "SHARES",
      amountCents: -10,
      paidBy: "u2",
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
        { userId: "u4", shares: 0 },
      ],
    });
    expect(negShares.isBalanced).toBe(false);
    expect(negShares.allocatedCents).toBe(-10);
    expect(negShares.lines).toEqual([
      { userId: "u1", shareCents: -3, percentage: 33.33 },
      { userId: "u2", shareCents: -4, percentage: 33.33 },
      { userId: "u3", shareCents: -3, percentage: 33.33 },
      { userId: "u4", shareCents: 0, percentage: 0 },
    ]);
  });

  it("handles EXACT splits with truncation, non-finite inputs, zero total, balanced, and unbalanced states", () => {
    const balanced = computeSplitPreview({
      method: "EXACT",
      amountCents: 1000,
      participants: [
        { userId: "u1", exactCents: 600.9 },
        { userId: "u2", exactCents: 400 },
        { userId: "u3", exactCents: Number.NaN },
      ],
    });
    expect(balanced.isBalanced).toBe(true);
    expect(balanced.allocatedCents).toBe(1000);
    expect(balanced.remainingCents).toBe(0);
    expect(balanced.totalPercentage).toBe(100);
    expect(balanced.totalShares).toBe(0);
    expect(balanced.lines).toEqual([
      { userId: "u1", shareCents: 600, percentage: 60 },
      { userId: "u2", shareCents: 400, percentage: 40 },
      { userId: "u3", shareCents: 0, percentage: 0 },
    ]);

    const zeroTotal = computeSplitPreview({
      method: "EXACT",
      amountCents: 0,
      participants: [{ userId: "u1", exactCents: 0 }],
    });
    expect(zeroTotal.isBalanced).toBe(false);
    expect(zeroTotal.lines[0]?.percentage).toBe(0);

    const unbalanced = computeSplitPreview({
      method: "EXACT",
      amountCents: 1000,
      participants: [{ userId: "u1", exactCents: 700 }],
    });
    expect(unbalanced.isBalanced).toBe(false);
    expect(unbalanced.remainingCents).toBe(300);
  });
});
