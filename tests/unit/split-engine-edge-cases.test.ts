import { describe, expect, it } from "vitest";
import { ValidationDomainError } from "@/lib/errors";
import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
} from "@/lib/transform/expense-splits";

describe("expense-splits edge cases", () => {
  it("conserves negative adjustment sums payer-first across equal, percentage, and shares splits", () => {
    const equal = computeEqualSplit({
      amountCents: -100,
      paidBy: "u2",
      participantIds: ["u1", "u2", "u3"],
    });
    expect(equal.reduce((sum, item) => sum + item.share_cents, 0)).toBe(-100);
    expect(equal.find((item) => item.user_id === "u2")?.share_cents).toBe(-34);
    expect(equal.find((item) => item.user_id === "u1")?.share_cents).toBe(-33);
    expect(equal.find((item) => item.user_id === "u3")?.share_cents).toBe(-33);

    const pct = computePercentageSplit({
      amountCents: -100,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 33.34 },
        { userId: "u2", percentage: 33.33 },
        { userId: "u3", percentage: 33.33 },
      ],
      allowNegative: true,
    });
    expect(pct.reduce((sum, item) => sum + item.share_cents, 0)).toBe(-100);
    expect(pct.every((item) => item.share_cents <= 0)).toBe(true);

    const shares = computeSharesSplit({
      amountCents: -100,
      paidBy: "u3",
      participants: [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
      ],
      allowNegative: true,
    });
    expect(shares.reduce((sum, item) => sum + item.share_cents, 0)).toBe(-100);
    expect(shares.find((item) => item.user_id === "u3")?.share_cents).toBe(-34);
  });

  it("never allocates remainder pennies to a 0% participant in percentage splits", () => {
    const result = computePercentageSplit({
      amountCents: 100,
      paidBy: "u1",
      participants: [
        { userId: "u1", percentage: 0 },
        { userId: "u2", percentage: 33.34 },
        { userId: "u3", percentage: 33.33 },
        { userId: "u4", percentage: 33.33 },
      ],
    });
    expect(result.find((item) => item.user_id === "u1")?.share_cents).toBe(0);
    expect(result.reduce((sum, item) => sum + item.share_cents, 0)).toBe(100);
  });

  it("rejects invalid amounts, duplicate participants, precision overflow, and all-zero shares", () => {
    expect(() =>
      computePercentageSplit({
        amountCents: 0,
        paidBy: "u1",
        participants: [{ userId: "u1", percentage: 100 }],
      }),
    ).toThrow(ValidationDomainError);

    expect(() =>
      computePercentageSplit({
        amountCents: -50,
        paidBy: "u1",
        participants: [{ userId: "u1", percentage: 100 }],
      }),
    ).toThrow(ValidationDomainError);

    expect(() =>
      computePercentageSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", percentage: 33.333 },
          { userId: "u2", percentage: 66.667 },
        ],
      }),
    ).toThrow(ValidationDomainError);

    expect(() =>
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", shares: 0 },
          { userId: "u2", shares: 0 },
        ],
      }),
    ).toThrow(ValidationDomainError);

    expect(() =>
      computeSharesSplit({
        amountCents: 100,
        paidBy: "u1",
        participants: [
          { userId: "u1", shares: 1 },
          { userId: "u1", shares: 2 },
        ],
      }),
    ).toThrow(ValidationDomainError);
  });
});
