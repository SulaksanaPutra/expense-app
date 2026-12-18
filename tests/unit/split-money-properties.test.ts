import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
  resolveSplitBreakdown,
} from "@/lib/transform/expense-splits";
import {
  SUPPORTED_CURRENCIES,
  convertMinorUnitsToCurrency,
  formatMinorUnitsDecimal,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";

/**
 * Deterministic Mulberry32 seeded PRNG for reproducible spec-conditioned
 * property-based testing (zero flakiness across CI runs).
 */
function createSeededRng(seed: number) {
  let state = seed >>> 0;
  return {
    next(): number {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min: number, max: number): number {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    pick<T>(items: readonly T[]): T {
      return items[this.int(0, items.length - 1)];
    },
  };
}

describe("Spec-Conditioned Property-Based Tests (docs/domain-model.md)", () => {
  it("EQUAL split preserves exact integer conservation and payer-first remainder across 250 random cases", () => {
    const rng = createSeededRng(20261206);

    for (let trial = 0; trial < 250; trial += 1) {
      const count = rng.int(1, 12);
      const amountCents = rng.int(1, 500_000);
      const participantIds = Array.from({ length: count }, (_, i) => `u-${i}`);
      const payerIncluded = trial % 5 !== 0;
      const paidBy = payerIncluded ? rng.pick(participantIds) : "u-external";

      const breakdown = computeEqualSplit({
        amountCents,
        paidBy,
        participantIds,
      });

      expect(breakdown).toHaveLength(count);

      let sum = 0;
      for (const item of breakdown) {
        expect(Number.isSafeInteger(item.share_cents)).toBe(true);
        expect(item.share_cents).toBeGreaterThanOrEqual(0);
        sum += item.share_cents;
      }
      expect(sum).toBe(amountCents);

      const baseShare = Math.floor(amountCents / count);
      const remainder = amountCents - baseShare * count;
      if (payerIncluded && remainder > 0) {
        const payerEntry = breakdown.find((b) => b.user_id === paidBy);
        expect(payerEntry?.share_cents).toBe(baseShare + 1);
      }

      const resolved = resolveSplitBreakdown({
        amountCents,
        splitMethod: "EQUAL",
        splitBreakdown: breakdown,
        activeMemberIds: participantIds,
        paidBy,
      });
      expect(resolved).toHaveLength(count);
    }
  });

  it("PERCENTAGE split preserves exact integer conservation and payer-first remainder across 250 random cases", () => {
    const rng = createSeededRng(20261207);

    for (let trial = 0; trial < 250; trial += 1) {
      const count = rng.int(1, 12);
      const amountCents = rng.int(1, 500_000);
      const participantIds = Array.from({ length: count }, (_, i) => `u-${i}`);
      const paidBy = rng.pick(participantIds);

      let remainingBps = 10_000;
      const bpsList: number[] = [];
      for (let i = 0; i < count - 1; i += 1) {
        const maxForSlot = Math.max(0, remainingBps - (count - 1 - i));
        const val = maxForSlot > 0 ? rng.int(1, maxForSlot) : 0;
        bpsList.push(val);
        remainingBps -= val;
      }
      bpsList.push(remainingBps);

      const participants = participantIds.map((userId, idx) => ({
        userId,
        percentage: bpsList[idx] / 100,
      }));

      const breakdown = computePercentageSplit({
        amountCents,
        paidBy,
        participants,
      });

      const sum = breakdown.reduce((acc, item) => acc + item.share_cents, 0);
      expect(sum).toBe(amountCents);

      for (const item of breakdown) {
        expect(Number.isSafeInteger(item.share_cents)).toBe(true);
        expect(item.share_cents).toBeGreaterThanOrEqual(0);
      }

      const payerIdx = participantIds.indexOf(paidBy);
      const payerBps = bpsList[payerIdx];
      const floorAllocated = bpsList.reduce(
        (acc, bps) => acc + Math.floor((amountCents * bps) / 10_000),
        0,
      );
      const remainder = amountCents - floorAllocated;
      if (payerBps > 0 && remainder > 0) {
        const expectedFloor = Math.floor((amountCents * payerBps) / 10_000);
        const payerShare = breakdown[payerIdx].share_cents;
        expect(payerShare).toBeGreaterThanOrEqual(expectedFloor + 1);
      }

      const resolved = resolveSplitBreakdown({
        amountCents,
        splitMethod: "PERCENTAGE",
        splitBreakdown: breakdown,
        activeMemberIds: participantIds,
        paidBy,
      });
      expect(resolved).toHaveLength(count);
    }
  });

  it("EXACT split preserves exact integer conservation across 250 random cases", () => {
    const rng = createSeededRng(20261208);

    for (let trial = 0; trial < 250; trial += 1) {
      const count = rng.int(1, 12);
      const amountCents = rng.int(1, 500_000);
      const participantIds = Array.from({ length: count }, (_, i) => `u-${i}`);

      let remaining = amountCents;
      const participants = participantIds.map((userId, idx) => {
        if (idx === count - 1) {
          return { userId, shareCents: remaining };
        }
        const share = rng.int(0, remaining);
        remaining -= share;
        return { userId, shareCents: share };
      });

      const breakdown = resolveSplitBreakdown({
        amountCents,
        splitMethod: "EXACT",
        activeMemberIds: participantIds,
        splitBreakdown: participants.map((participant) => ({
          user_id: participant.userId,
          share_cents: participant.shareCents,
        })),
      });
      const sum = breakdown.reduce((acc, item) => acc + item.share_cents, 0);
      expect(sum).toBe(amountCents);
      for (const item of breakdown) {
        expect(Number.isSafeInteger(item.share_cents)).toBe(true);
        expect(item.share_cents).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("SHARES split preserves exact integer conservation and payer-first remainder across 250 random cases", () => {
    const rng = createSeededRng(20261209);

    for (let trial = 0; trial < 250; trial += 1) {
      const count = rng.int(1, 12);
      const amountCents = rng.int(1, 500_000);
      const participantIds = Array.from({ length: count }, (_, i) => `u-${i}`);
      const paidBy = rng.pick(participantIds);
      const weights = participantIds.map(() => rng.int(1, 20));
      const totalWeight = weights.reduce((a, b) => a + b, 0);

      const breakdown = computeSharesSplit({
        amountCents,
        paidBy,
        participants: participantIds.map((userId, idx) => ({
          userId,
          shares: weights[idx],
        })),
      });

      const sum = breakdown.reduce((acc, item) => acc + item.share_cents, 0);
      expect(sum).toBe(amountCents);
      for (const item of breakdown) {
        expect(Number.isSafeInteger(item.share_cents)).toBe(true);
        expect(item.share_cents).toBeGreaterThanOrEqual(0);
      }

      const payerIdx = participantIds.indexOf(paidBy);
      const floorAllocated = weights.reduce(
        (acc, w) => acc + Math.floor((amountCents * w) / totalWeight),
        0,
      );
      const remainder = amountCents - floorAllocated;
      if (remainder > 0) {
        const payerFloor = Math.floor(
          (amountCents * weights[payerIdx]) / totalWeight,
        );
        expect(breakdown[payerIdx].share_cents).toBeGreaterThanOrEqual(
          payerFloor + 1,
        );
      }
    }
  });

  it("fast-check property: penny-accurate integer minor-unit split conservation (sum(shares) === total_cents)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10_000_000 }),
        fc.array(fc.integer({ min: 1, max: 100 }), {
          minLength: 1,
          maxLength: 15,
        }),
        fc.nat(),
        (totalCents, weights, payerSeed) => {
          const participantIds = weights.map((_, idx) => `fc-u-${idx}`);
          const paidBy = participantIds[payerSeed % participantIds.length];

          const equalBreakdown = computeEqualSplit({
            amountCents: totalCents,
            paidBy,
            participantIds,
          });
          const equalSum = equalBreakdown.reduce(
            (acc, item) => acc + item.share_cents,
            0,
          );
          expect(equalSum).toBe(totalCents);
          for (const item of equalBreakdown) {
            expect(Number.isSafeInteger(item.share_cents)).toBe(true);
            expect(item.share_cents).toBeGreaterThanOrEqual(0);
          }
          expect(
            resolveSplitBreakdown({
              amountCents: totalCents,
              splitMethod: "EQUAL",
              splitBreakdown: equalBreakdown,
              activeMemberIds: participantIds,
              paidBy,
            }),
          ).toHaveLength(participantIds.length);

          const sharesBreakdown = computeSharesSplit({
            amountCents: totalCents,
            paidBy,
            participants: participantIds.map((userId, idx) => ({
              userId,
              shares: weights[idx],
            })),
          });
          const sharesSum = sharesBreakdown.reduce(
            (acc, item) => acc + item.share_cents,
            0,
          );
          expect(sharesSum).toBe(totalCents);
          for (const item of sharesBreakdown) {
            expect(Number.isSafeInteger(item.share_cents)).toBe(true);
            expect(item.share_cents).toBeGreaterThanOrEqual(0);
          }
        },
      ),
      { numRuns: 200, seed: 20261206 },
    );
  });

  it("money.ts minor-unit decimal format and parse round-trips identically across 250 random cases and all currencies", () => {
    const rng = createSeededRng(20261211);

    for (let trial = 0; trial < 250; trial += 1) {
      const currency = rng.pick(SUPPORTED_CURRENCIES).code;
      const unsignedAmount = rng.int(0, 50_000_000);
      const formatted = formatMinorUnitsDecimal(unsignedAmount, currency);
      const parsed = parseCurrencyInputToMinorUnits(formatted, currency);
      expect(parsed).toBe(unsignedAmount);

      const signedAmount = trial % 2 === 0 ? unsignedAmount : -unsignedAmount;
      const formattedSigned = formatMinorUnitsDecimal(signedAmount, currency);
      const parsedSigned = parseSignedCurrencyInputToMinorUnits(
        formattedSigned,
        currency,
      );
      expect(parsedSigned).toBe(signedAmount === 0 ? 0 : signedAmount);

      // Same-currency conversion must be exact identity
      expect(
        convertMinorUnitsToCurrency(signedAmount, currency, currency),
      ).toBe(signedAmount === 0 ? 0 : signedAmount);
    }
  });
});
