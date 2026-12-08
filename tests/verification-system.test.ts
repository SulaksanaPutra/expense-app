import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  SUPPORTED_CURRENCIES,
  convertMinorUnitsToCurrency,
  formatMinorUnitsDecimal,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";
import {
  computeEqualSplit,
  computeExactSplit,
  computePercentageSplit,
  computeSharesSplit,
  validateSplitBreakdown,
} from "@/services/engines/split-engine";
import {
  computeGroupMemberNetBalances,
  computeMemberNetBalancesFromEdges,
  simplifyBipartiteGroupDebts,
  type DebtExpenseInput,
  type DebtGroupContext,
  type DebtSettlementInput,
} from "@/services/engines/debt-simplification";
import {
  extractTier2Clauses,
  normalizeVisualResponse,
} from "../verifications/tier2/visual-audit.mjs";
import {
  computeDeterministicVerdict,
  verifyLedgerConservationSnapshot,
  verifySha256Manifest,
  writeSha256Manifest,
} from "../verifications/tier3/evaluator-harness.mjs";
import { auditMigrationSql } from "../verifications/tier1/db/check-migrations.mjs";
import { analyzeTestFile } from "../verifications/tier1/semgrep/check-anti-mocking.mjs";
import { routeChangedFilesToAspects } from "../verifications/tier1/run-tier1-local.mjs";
import { runArchitecturePatternAudit } from "../verifications/tier1/arch/verify-architecture-patterns.mjs";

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

function extractFindingsList(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  if (result && typeof result === "object") {
    const obj = result as Record<string, unknown>;
    for (const key of ["findings", "violations", "issues", "errors"]) {
      if (Array.isArray(obj[key])) {
        return obj[key] as unknown[];
      }
    }
  }
  return [];
}

function extractRuleNames(result: unknown): string[] {
  return extractFindingsList(result)
    .map((item) =>
      item && typeof item === "object" && "rule" in item
        ? String((item as { rule: unknown }).rule)
        : "",
    )
    .filter((rule) => rule.length > 0);
}

function extractRoutedAspectSet(result: unknown): Set<string> {
  const normalized = new Set<string>();
  const add = (val: string) => {
    normalized.add(val.toLowerCase().replaceAll("_", "-"));
  };

  if (result instanceof Set) {
    for (const item of result) {
      if (typeof item === "string") add(item);
    }
    return normalized;
  }

  if (Array.isArray(result)) {
    for (const item of result) {
      if (typeof item === "string") add(item);
    }
    return normalized;
  }

  if (result && typeof result === "object") {
    const obj = result as Record<string, unknown>;
    if (obj.aspects instanceof Set) {
      for (const item of obj.aspects) {
        if (typeof item === "string") add(item);
      }
      return normalized;
    }
    if (Array.isArray(obj.aspects)) {
      for (const item of obj.aspects) {
        if (typeof item === "string") add(item);
      }
      return normalized;
    }
    for (const [key, value] of Object.entries(obj)) {
      if (value === true) add(key);
    }
  }

  return normalized;
}

function invokeAnalyzeTestFile(filename: string, source: string): unknown {
  const fn = analyzeTestFile as unknown as (a: string, b: string) => unknown;
  const src = Function.prototype.toString.call(analyzeTestFile);
  const firstParamMatch = /^\s*(?:export\s+)?function\s+\w+\s*\(\s*([^,)=]+)/.exec(src);
  const firstParam = firstParamMatch?.[1]?.trim().toLowerCase() ?? "";
  if (
    firstParam.includes("file") ||
    firstParam.includes("path") ||
    firstParam.includes("name")
  ) {
    return fn(filename, source);
  }
  return fn(source, filename);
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

      const validation = validateSplitBreakdown({
        amountCents,
        splitMethod: "EQUAL",
        splitBreakdown: breakdown,
        activeMemberIds: participantIds,
        paidBy,
      });
      expect(validation.ok).toBe(true);
    }
  });

  it("PERCENTAGE split preserves exact integer conservation and payer-first remainder across 250 random cases", () => {
    const rng = createSeededRng(20261207);

    for (let trial = 0; trial < 250; trial += 1) {
      const count = rng.int(1, 12);
      const amountCents = rng.int(1, 500_000);
      const participantIds = Array.from({ length: count }, (_, i) => `u-${i}`);
      const paidBy = rng.pick(participantIds);

      // Partition 10,000 basis points (100.00%) deterministically across count participants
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

      const res = computePercentageSplit({
        amountCents,
        paidBy,
        participants,
      });

      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      const sum = res.breakdown.reduce((acc, item) => acc + item.share_cents, 0);
      expect(sum).toBe(amountCents);

      for (const item of res.breakdown) {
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
        const payerShare = res.breakdown[payerIdx].share_cents;
        expect(payerShare).toBeGreaterThanOrEqual(expectedFloor + 1);
      }

      const validation = validateSplitBreakdown({
        amountCents,
        splitMethod: "PERCENTAGE",
        splitBreakdown: res.breakdown,
        activeMemberIds: participantIds,
        paidBy,
      });
      expect(validation.ok).toBe(true);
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

      const res = computeExactSplit({ amountCents, participants });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      const sum = res.breakdown.reduce((acc, item) => acc + item.share_cents, 0);
      expect(sum).toBe(amountCents);
      for (const item of res.breakdown) {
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

      const res = computeSharesSplit({
        amountCents,
        paidBy,
        participants: participantIds.map((userId, idx) => ({
          userId,
          shares: weights[idx],
        })),
      });

      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      const sum = res.breakdown.reduce((acc, item) => acc + item.share_cents, 0);
      expect(sum).toBe(amountCents);
      for (const item of res.breakdown) {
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
        const payerFloor = Math.floor((amountCents * weights[payerIdx]) / totalWeight);
        expect(res.breakdown[payerIdx].share_cents).toBeGreaterThanOrEqual(payerFloor + 1);
      }
    }
  });

  it("fast-check property: penny-accurate integer minor-unit split conservation (sum(shares) === total_cents)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10_000_000 }),
        fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 1, maxLength: 15 }),
        fc.nat(),
        (totalCents, weights, payerSeed) => {
          const participantIds = weights.map((_, idx) => `fc-u-${idx}`);
          const paidBy = participantIds[payerSeed % participantIds.length];

          const equalBreakdown = computeEqualSplit({
            amountCents: totalCents,
            paidBy,
            participantIds,
          });
          const equalSum = equalBreakdown.reduce((acc, item) => acc + item.share_cents, 0);
          expect(equalSum).toBe(totalCents);
          for (const item of equalBreakdown) {
            expect(Number.isSafeInteger(item.share_cents)).toBe(true);
            expect(item.share_cents).toBeGreaterThanOrEqual(0);
          }
          expect(
            validateSplitBreakdown({
              amountCents: totalCents,
              splitMethod: "EQUAL",
              splitBreakdown: equalBreakdown,
              activeMemberIds: participantIds,
              paidBy,
            }).ok,
          ).toBe(true);

          const sharesRes = computeSharesSplit({
            amountCents: totalCents,
            paidBy,
            participants: participantIds.map((userId, idx) => ({
              userId,
              shares: weights[idx],
            })),
          });
          expect(sharesRes.ok).toBe(true);
          if (sharesRes.ok) {
            const sharesSum = sharesRes.breakdown.reduce(
              (acc, item) => acc + item.share_cents,
              0,
            );
            expect(sharesSum).toBe(totalCents);
            for (const item of sharesRes.breakdown) {
              expect(Number.isSafeInteger(item.share_cents)).toBe(true);
              expect(item.share_cents).toBeGreaterThanOrEqual(0);
            }
          }
        },
      ),
      { numRuns: 200, seed: 20261206 },
    );
  });

  it("debt simplification preserves exact net balances, has positive integer non-self transfers, and uses <= N-1 edges across 250 random ledgers", () => {
    const rng = createSeededRng(20261210);

    for (let trial = 0; trial < 250; trial += 1) {
      const memberCount = rng.int(2, 12);
      const memberIds = Array.from({ length: memberCount }, (_, i) => `m-${i}`);
      const group: DebtGroupContext = {
        id: "group-primary",
        name: "Property Test Group",
        base_currency: "USD",
        members: memberIds.map((userId, idx) => ({
          userId,
          name: `Member ${idx}`,
        })),
      };

      const expenseCount = rng.int(1, 20);
      const expenses: DebtExpenseInput[] = [];
      for (let e = 0; e < expenseCount; e += 1) {
        const amountCents = rng.int(1, 100_000);
        const paidBy = rng.pick(memberIds);
        const subCount = rng.int(1, memberCount);
        const participants = memberIds.slice(0, subCount);
        const splitBreakdown = computeEqualSplit({
          amountCents,
          paidBy,
          participantIds: participants,
        });
        expenses.push({
          group_id: "group-primary",
          paid_by: paidBy,
          amount_cents: amountCents,
          split_breakdown: splitBreakdown,
        });
      }

      // Inject an unrelated group's expense to verify strict group isolation
      expenses.push({
        group_id: "group-other",
        paid_by: memberIds[0],
        amount_cents: 99_999,
        split_breakdown: computeEqualSplit({
          amountCents: 99_999,
          paidBy: memberIds[0],
          participantIds: memberIds,
        }),
      });

      const settlementCount = rng.int(0, 8);
      const settlements: DebtSettlementInput[] = [];
      for (let s = 0; s < settlementCount; s += 1) {
        const payerId = rng.pick(memberIds);
        const otherMembers = memberIds.filter((id) => id !== payerId);
        const recipientId = rng.pick(otherMembers);
        settlements.push({
          group_id: "group-primary",
          payer_id: payerId,
          recipient_id: recipientId,
          amount_cents: rng.int(1, 25_000),
          status: s % 3 === 0 ? "PENDING_CONFIRMATION" : "CONFIRMED",
        });
      }

      const netBefore = computeGroupMemberNetBalances({
        groupId: group.id,
        memberIds,
        expenses,
        settlements,
      });

      const edges = simplifyBipartiteGroupDebts({ group, netByUser: netBefore });
      const netAfter = computeMemberNetBalancesFromEdges(edges, memberIds);

      // 1. Exact net balance preservation to the cent
      for (const userId of memberIds) {
        expect(netAfter.get(userId) ?? 0).toBe(netBefore.get(userId) ?? 0);
      }

      // 2. Positive integer transfers, no self-transfers, strictly bipartite
      const payers = new Set<string>();
      const recipients = new Set<string>();
      for (const edge of edges) {
        expect(Number.isSafeInteger(edge.amountCents)).toBe(true);
        expect(edge.amountCents).toBeGreaterThan(0);
        expect(edge.payerId).not.toBe(edge.recipientId);
        payers.add(edge.payerId);
        recipients.add(edge.recipientId);
      }
      for (const p of payers) {
        expect(recipients.has(p)).toBe(false);
      }

      // 3. Transfer count <= N - 1
      expect(edges.length).toBeLessThanOrEqual(memberCount - 1);
    }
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
      expect(convertMinorUnitsToCurrency(signedAmount, currency, currency)).toBe(
        signedAmount === 0 ? 0 : signedAmount,
      );
    }
  });
});

describe("Tier 3 Deterministic Verdict & SHA-256 Tamper Detection", () => {
  it("returns PASS when all must_have criteria are YES with reasoning, dbParityOk=true, and turns within budget", () => {
    const res = computeDeterministicVerdict(
      {
        scenario_id: "split-e2e",
        criteria_results: [
          {
            id: "UI-06",
            constraint: "must_have",
            pre_verdict_reasoning: "Verified modal submit and toast in ARIA snapshot [ref=e12].",
            answer: "YES",
          },
        ],
      },
      true,
      12,
      45,
    );
    expect(res.verdict).toBe("PASS");
  });

  it("returns FAIL when any must_have criterion is NO or dbParityOk is false", () => {
    const failedCriterion = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-06",
            constraint: "must_have",
            pre_verdict_reasoning: "Submit CTA clipped by sticky footer at 390x844.",
            answer: "NO",
          },
        ],
      },
      true,
      10,
      45,
    );
    expect(failedCriterion.verdict).toBe("FAIL");

    const failedDbParity = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-06",
            constraint: "must_have",
            pre_verdict_reasoning: "UI looked clean.",
            answer: "YES",
          },
        ],
      },
      false,
      10,
      45,
    );
    expect(failedDbParity.verdict).toBe("FAIL");
  });

  it("rejects non-boolean dbParityOk and non-finite or non-positive turn budgets [QA-002]", () => {
    const validRaw = {
      criteria_results: [
        {
          id: "UI-06",
          constraint: "must_have" as const,
          pre_verdict_reasoning: "All primary checks passed.",
          answer: "YES" as const,
        },
      ],
    };

    const stringFalseDbParity = computeDeterministicVerdict(
      validRaw,
      "false" as unknown as boolean,
      5,
      45,
    );
    expect(stringFalseDbParity.verdict).toBe("FAIL");

    const nanMaxTurns = computeDeterministicVerdict(validRaw, true, 5, Number.NaN);
    expect(nanMaxTurns.verdict).toBe("UNKNOWN_FLAG_HUMAN");

    const negativeMaxTurns = computeDeterministicVerdict(validRaw, true, 5, -1);
    expect(negativeMaxTurns.verdict).toBe("UNKNOWN_FLAG_HUMAN");

    const unknownConstraint = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-06",
            constraint: "required" as unknown as "must_have",
            pre_verdict_reasoning: "Unexpected constraint label.",
            answer: "YES",
          },
        ],
      },
      true,
      5,
      45,
    );
    expect(unknownConstraint.verdict).toBe("UNKNOWN_FLAG_HUMAN");
  });

  it("returns FAIL when unexpected_defects contains a high-severity defect [QA-006]", () => {
    const res = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-06",
            constraint: "must_have",
            pre_verdict_reasoning: "Main flow completed.",
            answer: "YES",
          },
        ],
        unexpected_defects: [
          {
            title: "Unhandled 500 error on settlement confirmation",
            severity: "high",
            repro_steps: ["Click Mark Settled"],
            artifact_ref: "trace.zip#frame-42",
          },
        ],
      },
      true,
      10,
      45,
    );
    expect(res.verdict).toBe("FAIL");
  });

  it("returns UNKNOWN_FLAG_HUMAN on must_have UNKNOWN, turn budget exhaustion, or missing pre_verdict_reasoning", () => {
    const unknownCriterion = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "BL-05",
            constraint: "must_have",
            pre_verdict_reasoning: "Spec does not define archived CSV behavior.",
            answer: "UNKNOWN",
          },
        ],
      },
      true,
      10,
      45,
    );
    expect(unknownCriterion.verdict).toBe("UNKNOWN_FLAG_HUMAN");

    const exhaustedTurns = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-06",
            constraint: "must_have",
            pre_verdict_reasoning: "Reached step limit before final check.",
            answer: "YES",
          },
        ],
      },
      true,
      45,
      45,
    );
    expect(exhaustedTurns.verdict).toBe("UNKNOWN_FLAG_HUMAN");

    const missingReasoning = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-06",
            constraint: "must_have",
            pre_verdict_reasoning: "   ",
            answer: "YES",
          },
        ],
      },
      true,
      5,
      45,
    );
    expect(missingReasoning.verdict).toBe("UNKNOWN_FLAG_HUMAN");
  });

  it("does not fail hard verdict when only an advisory criterion answers NO", () => {
    const res = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-06",
            constraint: "must_have",
            pre_verdict_reasoning: "All primary flows succeeded cleanly.",
            answer: "YES",
          },
          {
            id: "UI-05",
            constraint: "advisory",
            pre_verdict_reasoning: "Minor badge spacing variance on mobile.",
            answer: "NO",
          },
        ],
      },
      true,
      8,
      45,
    );
    expect(res.verdict).toBe("PASS");
  });

  it("verifies ledger conservation snapshots and catches penny-bleed or self-settlements", () => {
    const valid = verifyLedgerConservationSnapshot(
      [
        {
          id: "exp-1",
          amount_cents: 10000,
          split_breakdown: [
            { user_id: "u1", share_cents: 3334 },
            { user_id: "u2", share_cents: 3333 },
            { user_id: "u3", share_cents: 3333 },
          ],
        },
      ],
      [
        {
          id: "set-1",
          payer_id: "u2",
          recipient_id: "u1",
          amount_cents: 3333,
          status: "CONFIRMED",
        },
      ],
    );
    expect(valid.parity_ok).toBe(true);
    expect(valid.violations).toEqual([]);

    const broken = verifyLedgerConservationSnapshot(
      [
        {
          id: "exp-bleed",
          amount_cents: 10000,
          split_breakdown: [
            { user_id: "u1", share_cents: 3333 },
            { user_id: "u2", share_cents: 3333 },
            { user_id: "u3", share_cents: 3333 },
          ],
        },
      ],
      [
        {
          id: "set-self",
          payer_id: "u1",
          recipient_id: "u1",
          amount_cents: 500,
          status: "CONFIRMED",
        },
      ],
    );
    expect(broken.parity_ok).toBe(false);
    expect(broken.violations.length).toBeGreaterThanOrEqual(2);
  });

  it("detects single-byte tampering via writeSha256Manifest / verifySha256Manifest", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ledgersplit-t3-"));
    try {
      const verdictPath = path.join(tmpDir, "verdict.json");
      fs.writeFileSync(verdictPath, JSON.stringify({ verdict: "FAIL" }), "utf8");
      fs.writeFileSync(
        path.join(tmpDir, "db-outcome-diff.json"),
        JSON.stringify({ parity_ok: true }),
        "utf8",
      );

      writeSha256Manifest(tmpDir);
      const clean = verifySha256Manifest(tmpDir);
      expect(clean.ok).toBe(true);
      expect(clean.checked).toBe(2);

      // Tamper a single byte in verdict.json
      const raw = fs.readFileSync(verdictPath);
      raw[raw.length - 1] = raw[raw.length - 1] === 0x7d ? 0x20 : 0x7d;
      fs.writeFileSync(verdictPath, raw);

      const tampered = verifySha256Manifest(tmpDir);
      expect(tampered.ok).toBe(false);
      expect(tampered.mismatches).toContain("verdict.json");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects manifest path traversal and malformed lines in verifySha256Manifest [QA-003]", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ledgersplit-t3-sec-"));
    try {
      fs.writeFileSync(
        path.join(tmpDir, "verdict.json"),
        JSON.stringify({ verdict: "PASS" }),
        "utf8",
      );
      const manifestPath = writeSha256Manifest(tmpDir);
      const validManifest = fs.readFileSync(manifestPath, "utf8");

      // Path traversal entry
      fs.writeFileSync(
        manifestPath,
        `${validManifest}${"a".repeat(64)}  ../../etc/hosts\n`,
        "utf8",
      );
      const traversalRes = verifySha256Manifest(tmpDir);
      expect(traversalRes.ok).toBe(false);
      expect(traversalRes.invalid).toContain("../../etc/hosts");

      // Malformed non-empty line
      fs.writeFileSync(
        manifestPath,
        `${validManifest}not-a-valid-sha256-entry\n`,
        "utf8",
      );
      const malformedRes = verifySha256Manifest(tmpDir);
      expect(malformedRes.ok).toBe(false);
      expect(malformedRes.malformed).toContain("not-a-valid-sha256-entry");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Tier 2 Visual Audit Normalization & Clause Extraction", () => {
  it("extracts Tier 2 clause_injection_text directly without vector RAG (including |- block scalars)", () => {
    const sampleYaml = `
aspect: ui-ux
criteria:
  - id: UI-01
    constraint: must_have
    tier: 1
    verifier: axe-core-playwright
    question: "Pass WCAG 2.2 AA?"
  - id: UI-05
    constraint: advisory
    tier: 2
    verifier: multimodal-visual-audit
    question: "Zero mobile clipping at 375x812 and 390x844?"
    clause_injection_text: |-
      1. No text inside buttons is clipped.
      2. No horizontal overflow beyond viewport width.
`;
    const clauses = extractTier2Clauses(sampleYaml);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].id).toBe("UI-05");
    expect(clauses[0].clause_injection_text).toContain("No text inside buttons is clipped.");
  });

  it("maps MAX_TOKENS and empty responses safely to UNKNOWN_NEEDS_HUMAN", () => {
    const truncated = normalizeVisualResponse(
      {
        candidates: [
          {
            finishReason: "MAX_TOKENS",
            content: { parts: [{ text: '{"route":"/dashboard","findings":[' }] },
          },
        ],
      },
      ["UI-05"],
      "/dashboard",
    );
    expect(truncated.findings).toHaveLength(1);
    expect(truncated.findings[0].verdict).toBe("UNKNOWN_NEEDS_HUMAN");

    const empty = normalizeVisualResponse(null, ["UI-05"], "/dashboard");
    expect(empty.findings).toHaveLength(1);
    expect(empty.findings[0].verdict).toBe("UNKNOWN_NEEDS_HUMAN");
  });

  it("preserves valid structured Gemini visual audit findings", () => {
    const valid = normalizeVisualResponse(
      {
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    route: "/split-groups",
                    viewport: "390x844",
                    findings: [
                      {
                        criterion_id: "UI-05",
                        verdict: "FAIL",
                        defect_category: "button_clipping",
                        affected_selector_hint: "button[type='submit']",
                        evidence_observation: "Submit button clipped at y=840px.",
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      },
      ["UI-05"],
      "/split-groups",
    );
    expect(valid.findings[0].verdict).toBe("FAIL");
    expect(valid.findings[0].defect_category).toBe("button_clipping");
  });
});

describe("Tier 1 Verification Utilities", () => {
  it("auditMigrationSql catches squawk-ignore, atlas:nolint, and unguarded DROP TABLE while passing safe migrations and DROP CONSTRAINT [QA-004]", () => {
    const squawkBypass = auditMigrationSql(
      "20261206_bypass.sql",
      "-- squawk-ignore require-concurrent-index-creation\nCREATE INDEX idx_exp ON public.expenses (group_id);",
    );
    expect(squawkBypass.errors).toBeGreaterThan(0);

    const atlasBypass = auditMigrationSql(
      "20261206_atlas.sql",
      "-- atlas:nolint destructive\nALTER TABLE public.expenses DROP COLUMN legacy_col;",
    );
    expect(atlasBypass.errors).toBeGreaterThan(0);

    const unguardedDrop = auditMigrationSql(
      "20261206_drop.sql",
      "DROP TABLE public.expenses;",
    );
    expect(unguardedDrop.errors).toBeGreaterThan(0);

    const dropConstraint = auditMigrationSql(
      "20261206_drop_constraint.sql",
      "ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS chk_legacy_amount;",
    );
    expect(extractRuleNames(dropConstraint)).not.toContain(
      "ban-drop-column-without-prefix",
    );
    expect(dropConstraint.errors).toBe(0);
    expect(dropConstraint.warnings).toBe(0);

    const safeMigration = auditMigrationSql(
      "20261206_safe.sql",
      [
        "CREATE TABLE IF NOT EXISTS public.audit_notes (",
        "  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),",
        "  note text NOT NULL",
        ");",
        "ALTER TABLE public.audit_notes ENABLE ROW LEVEL SECURITY;",
      ].join("\n"),
    );
    expect(safeMigration.errors).toBe(0);
    expect(safeMigration.warnings).toBe(0);
  });

  it("analyzeTestFile catches .only(, tautologies, and zero-assertion tests by exact rule name without false-positiving string literals [QA-001][QA-012]", () => {
    const focusedOnly = invokeAnalyzeTestFile(
      "tests/focused.test.ts",
      `import { it, expect } from "vitest";\nit.only("focused", () => { const sum = 2 + 2; expect(sum).toBe(4); });`,
    );
    const onlyRules = extractRuleNames(focusedOnly);
    expect(onlyRules).toContain("no-focused-test");
    expect(onlyRules).not.toContain("no-tautological-assertion");

    const tautology = invokeAnalyzeTestFile(
      "tests/tautology.test.ts",
      `import { it, expect } from "vitest";\nit("tautology", () => { expect(1).toBe(1); });`,
    );
    const tautologyRules = extractRuleNames(tautology);
    expect(tautologyRules).toContain("no-tautological-assertion");
    expect(tautologyRules).not.toContain("no-focused-test");

    const stringLiteralTautology = invokeAnalyzeTestFile(
      "tests/string-literal.test.ts",
      `import { it, expect } from "vitest";\nit("documents literal", () => { const sample = "expect(1).toBe(1)"; expect(sample.length).toBeGreaterThan(0); });`,
    );
    expect(extractRuleNames(stringLiteralTautology)).not.toContain(
      "no-tautological-assertion",
    );
    expect(extractFindingsList(stringLiteralTautology)).toHaveLength(0);

    const zeroAssertion = invokeAnalyzeTestFile(
      "tests/ceremony.test.ts",
      `import { it } from "vitest";\nit("does nothing", () => { const x = 1 + 1; console.log(x); });`,
    );
    expect(extractRuleNames(zeroAssertion)).toContain("no-zero-assertion-test");

    const cleanTest = invokeAnalyzeTestFile(
      "tests/clean.test.ts",
      `import { describe, it, expect } from "vitest";\ndescribe("math", () => { it("adds", () => { expect(2 + 2).toBe(4); }); });`,
    );
    expect(extractFindingsList(cleanTest)).toHaveLength(0);
  });

  it("routeChangedFilesToAspects routes migrations to database and components to ui-ux/architecture", () => {
    const dbAspects = extractRoutedAspectSet(
      routeChangedFilesToAspects(["supabase/migrations/20261206_add_index.sql"]),
    );
    expect(dbAspects.has("database")).toBe(true);

    const uiAspects = extractRoutedAspectSet(
      routeChangedFilesToAspects(["src/components/shared/AddExpenseModal.tsx"]),
    );
    expect(uiAspects.has("ui-ux")).toBe(true);
    expect(uiAspects.has("architecture")).toBe(true);
  });
});

describe("Verification Governance Artifacts & Shadow-Audit Ledger", () => {
  const repoRoot = process.cwd();

  it("all 6 checklists carry draft review metadata and @bayuaksana owner_team without stale @ledgersplit handles", () => {
    const checklistNames = [
      "architecture.yaml",
      "backend-api.yaml",
      "business-logic.yaml",
      "database.yaml",
      "security.yaml",
      "ui-ux.yaml",
    ];

    for (const filename of checklistNames) {
      const fullPath = path.join(repoRoot, "verifications", "checklists", filename);
      const raw = fs.readFileSync(fullPath, "utf8");
      expect(raw).toMatch(/^review_status:\s*"draft-pending-human-review"/m);
      expect(raw).toMatch(/^approved_by:\s*null/m);
      expect(raw).toMatch(/^approved_at:\s*null/m);
      expect(raw).toMatch(/^owner_team:\s*"@bayuaksana"/m);
      expect(raw).not.toContain("@ledgersplit/");
    }

    const uiUxYaml = fs.readFileSync(
      path.join(repoRoot, "verifications", "checklists", "ui-ux.yaml"),
      "utf8",
    );
    const extracted = extractTier2Clauses(uiUxYaml);
    expect(extracted.some((c) => c.id === "UI-05")).toBe(true);
  });

  it("calibration-examples.json examples agree with computeDeterministicVerdict (including PASS, FAIL, and UNKNOWN_FLAG_HUMAN)", () => {
    const calPath = path.join(
      repoRoot,
      "verifications",
      "tier3",
      "calibration-examples.json",
    );
    const parsed = JSON.parse(fs.readFileSync(calPath, "utf8")) as {
      schema_version: string;
      examples: Array<{
        example_id: string;
        expected_verdict: "PASS" | "FAIL" | "UNKNOWN_FLAG_HUMAN";
        db_parity_ok: boolean;
        criterion_result: {
          id: string;
          constraint: "must_have" | "advisory";
          pre_verdict_reasoning: string;
          answer: "YES" | "NO" | "UNKNOWN";
        };
      }>;
    };

    expect(typeof parsed.schema_version).toBe("string");
    expect(Array.isArray(parsed.examples)).toBe(true);
    expect(parsed.examples.length).toBeGreaterThanOrEqual(3);

    for (const example of parsed.examples) {
      const computed = computeDeterministicVerdict(
        { criteria_results: [example.criterion_result] },
        example.db_parity_ok,
        10,
        45,
      );
      expect(computed.verdict).toBe(example.expected_verdict);
    }
  });

  it("verifications/shadow-audit-ledger.json conforms to the Step 4 shadow-audit schema", () => {
    const ledgerPath = path.join(repoRoot, "verifications", "shadow-audit-ledger.json");
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, "utf8")) as {
      schema_version: unknown;
      status: unknown;
      target_false_positive_rate_max: unknown;
      metrics: Record<string, unknown>;
      gates: Record<
        string,
        {
          tier: unknown;
          aspect: unknown;
          status: unknown;
          approved_by: unknown;
          approved_at: unknown;
        }
      >;
      graduated_regressions: unknown;
      shadow_runs: unknown;
    };

    expect(typeof ledger.schema_version).toBe("string");
    expect(ledger.status).toBe("proposal-pending-human-review");
    expect(ledger.target_false_positive_rate_max).toBe(0.1);

    const requiredMetrics = [
      "net_new_confirmed_bugs",
      "total_shadow_findings",
      "false_positives",
      "effective_false_positive_rate",
      "mean_time_to_triage_minutes",
      "cost_per_confirmed_bug_usd",
    ];
    for (const key of requiredMetrics) {
      expect(Object.prototype.hasOwnProperty.call(ledger.metrics, key)).toBe(true);
      const val = ledger.metrics[key];
      expect(val === null || typeof val === "number").toBe(true);
    }

    const validGateStatuses = new Set(["shadow", "blocking", "quarantined"]);
    const gateEntries = Object.entries(ledger.gates);
    expect(gateEntries.length).toBeGreaterThanOrEqual(10);
    for (const [, gate] of gateEntries) {
      expect([1, 2, 3]).toContain(gate.tier);
      expect(typeof gate.aspect).toBe("string");
      expect(validGateStatuses.has(String(gate.status))).toBe(true);
      expect(gate.approved_by === null || typeof gate.approved_by === "string").toBe(true);
      expect(gate.approved_at === null || typeof gate.approved_at === "string").toBe(true);
    }

    expect(Array.isArray(ledger.graduated_regressions)).toBe(true);
    expect(Array.isArray(ledger.shadow_runs)).toBe(true);
  });
});


describe("Tier 1 ADR-0011 Architecture Pattern Guard (verify-architecture-patterns.mjs)", () => {
  const archScriptPath = path.resolve(
    process.cwd(),
    "verifications",
    "tier1",
    "arch",
    "verify-architecture-patterns.mjs",
  );

  function createArchFixture(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arch-pattern-"));
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    }
    return dir;
  }

  it("enforces ADR-0011 #7 strict 1:1 table ownership and zero-DB session/auth/account/security-sessions/health services", () => {
    const fixture = createArchFixture({
      "src/services/users.service.ts": [
        "export const usersService = {",
        '  get: async (db: { from: (t: string) => unknown }) => db.from("users"),',
        "};",
      ].join("\n"),
      "src/services/user-settings.service.ts": [
        "export const userSettingsService = {",
        '  get: async (db: { from: (t: string) => unknown }) => db.from("user_settings"),',
        "};",
      ].join("\n"),
      "src/services/group-settings.service.ts": [
        "export const groupSettingsService = {",
        '  get: async (db: { from: (t: string) => unknown }) => db.from("group_settings"),',
        "};",
      ].join("\n"),
      "src/services/expense-revisions.service.ts": [
        "export const expenseRevisionsService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("expense_revisions"),',
        "};",
      ].join("\n"),
      "src/services/expense-adjustments.service.ts": [
        "export const expenseAdjustmentsService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("expense_adjustments"),',
        "};",
      ].join("\n"),
      "src/services/group-balances.service.ts": [
        "export const groupBalancesService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("group_balances"),',
        "};",
      ].join("\n"),
      "src/services/group-debts.service.ts": [
        "export const groupDebtsService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("group_debts"),',
        "};",
      ].join("\n"),
      "src/services/group-cycle-summaries.service.ts": [
        "export const groupCycleSummariesService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("group_cycle_summaries"),',
        "};",
      ].join("\n"),
      "src/services/expense-reports.service.ts": [
        "export const expenseReportsService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("expense_reports"),',
        "};",
      ].join("\n"),
      "src/services/report-outbox.service.ts": [
        "export const reportOutboxService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("report_outbox"),',
        "};",
      ].join("\n"),
      "src/services/session.service.ts": [
        "export const sessionService = {",
        '  getProfile: async (db: { from: (t: string) => unknown }) => db.from("users"),',
        "};",
      ].join("\n"),
      "src/services/auth.service.ts": [
        "export const authService = {",
        '  getUser: async (db: { from: (t: string) => unknown }) => db.from("users"),',
        "};",
      ].join("\n"),
      "src/services/account.service.ts": [
        "export const accountService = {",
        '  getUser: async (db: { from: (t: string) => unknown }) => db.from("users"),',
        "};",
      ].join("\n"),
      "src/services/security-sessions.service.ts": [
        "export const securitySessionsService = {",
        '  list: async (db: { from: (t: string) => unknown }) => db.from("users"),',
        "};",
      ].join("\n"),
      "src/services/health.service.ts": [
        "export const healthService = {",
        '  check: async (db: { from: (t: string) => unknown }) => db.from("users"),',
        "};",
      ].join("\n"),
    });

    try {
      const result = runArchitecturePatternAudit(fixture);
      const ownershipViolations = result.violations.filter(
        (v: { ruleId: string }) => v.ruleId === "single-table-service-ownership",
      );
      const violatingFiles = new Set(
        ownershipViolations.map((v: { file: string }) => v.file),
      );

      for (const cleanFile of [
        "src/services/users.service.ts",
        "src/services/user-settings.service.ts",
        "src/services/group-settings.service.ts",
        "src/services/expense-revisions.service.ts",
        "src/services/expense-adjustments.service.ts",
        "src/services/group-balances.service.ts",
        "src/services/group-debts.service.ts",
        "src/services/group-cycle-summaries.service.ts",
        "src/services/expense-reports.service.ts",
        "src/services/report-outbox.service.ts",
      ]) {
        expect(violatingFiles.has(cleanFile)).toBe(false);
      }

      for (const badFile of [
        "src/services/session.service.ts",
        "src/services/auth.service.ts",
        "src/services/account.service.ts",
        "src/services/security-sessions.service.ts",
        "src/services/health.service.ts",
      ]) {
        expect(violatingFiles.has(badFile)).toBe(true);
      }
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });

  it("enforces ADR-0011 #12 RecordNotFoundError catch-rethrow allowance, #13 lastSyncedAt meta key, and #18 session.service.ts mutant-type exemption", () => {
    const fixture = createArchFixture({
      "src/dto/expense-reports.ts": [
        "export interface ExpenseReportResource { id: string; }",
        "export type ExpenseReportResponse = ApiResponse<ExpenseReportResource[], { lastSyncedAt: string; totalCount: number; limit: number; truncated: boolean }>;",
      ].join("\n"),
      "src/services/session.service.ts": [
        "interface RequestSessionCache { userId: string | null; }",
        "export const sessionService = {",
        "  getCache: (): RequestSessionCache => ({ userId: null }),",
        "};",
      ].join("\n"),
      "src/services/groups.service.ts": [
        "interface MutantLocalType { id: string; }",
        "export const groupsService = {",
        "  get: (x: MutantLocalType) => x.id,",
        "};",
      ].join("\n"),
      "src/controllers/account.controller.ts": [
        "class RecordNotFoundError extends Error {}",
        "export const accountController = {",
        "  getStatus: async (fn: () => Promise<string | null>) => {",
        "    try {",
        "      return await fn();",
        "    } catch (err) {",
        "      if (err instanceof RecordNotFoundError) {",
        "        return null;",
        "      }",
        "      throw err;",
        "    }",
        "  },",
        "  badCatch: async (fn: () => Promise<string | null>) => {",
        "    try {",
        "      return await fn();",
        "    } catch {",
        "      return null;",
        "    }",
        "  },",
        "};",
      ].join("\n"),
    });

    try {
      const result = runArchitecturePatternAudit(fixture);
      expect(
        result.violations.some(
          (v: { ruleId: string; file: string }) =>
            v.ruleId === "lightweight-meta-and-no-god-resource" &&
            v.file === "src/dto/expense-reports.ts",
        ),
      ).toBe(false);

      expect(
        result.violations.some(
          (v: { ruleId: string; file: string }) =>
            v.ruleId === "no-mutant-types" &&
            v.file === "src/services/session.service.ts",
        ),
      ).toBe(false);
      expect(
        result.violations.some(
          (v: { ruleId: string; file: string }) =>
            v.ruleId === "no-mutant-types" &&
            v.file === "src/services/groups.service.ts",
        ),
      ).toBe(true);

      const silentCatches = result.violations.filter(
        (v: { ruleId: string; file: string }) =>
          v.ruleId === "no-silent-catch" &&
          v.file === "src/controllers/account.controller.ts",
      );
      expect(silentCatches).toHaveLength(1);
      expect(silentCatches[0].line).toBe(16);
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });

  it("enforces ADR-0011 #28 no-inline-errors-or-http-in-domain while exempting centralized HTTP error mapper, and supports --path= and --rule= CLI filtering", () => {
    const fixture = createArchFixture({
      "src/services/clean.service.ts": [
        "class RecordNotFoundError extends Error {}",
        "export const cleanService = {",
        "  get: () => {",
        "    throw new RecordNotFoundError();",
        "  },",
        "};",
      ].join("\n"),
      "src/services/dirty.service.ts": [
        "class ConflictError extends Error {}",
        "export const dirtyService = {",
        "  failRaw: () => {",
        '    throw new Error("Unable to save");',
        "  },",
        "  failProse: () => {",
        '    throw new ConflictError("Unable to update expense");',
        "  },",
        "};",
      ].join("\n"),
      "src/lib/supabase/server.ts": [
        "export function mapDbError() {",
        "  return { status: 404 };",
        "}",
      ].join("\n"),
      "src/lib/errors.ts": [
        "export class BadDomainError extends Error {",
        "  readonly statusCode = 409;",
        "}",
      ].join("\n"),
      "src/lib/errors/http-error-mapper.ts": [
        "export function toHttpStatus() {",
        "  return { status: 404, fallback: 500 };",
        "}",
      ].join("\n"),
    });

    try {
      const fullRes = runArchitecturePatternAudit(fixture);
      const rule28 = fullRes.violations.filter(
        (v: { ruleId: string }) => v.ruleId === "no-inline-errors-or-http-in-domain",
      );
      const rule28Files = new Set(rule28.map((v: { file: string }) => v.file));

      expect(rule28Files.has("src/services/clean.service.ts")).toBe(false);
      expect(rule28Files.has("src/lib/errors/http-error-mapper.ts")).toBe(false);
      expect(rule28Files.has("src/services/dirty.service.ts")).toBe(true);
      expect(rule28Files.has("src/lib/supabase/server.ts")).toBe(true);
      expect(rule28Files.has("src/lib/errors.ts")).toBe(true);

      const cliClean = spawnSync(
        process.execPath,
        [
          archScriptPath,
          `--root=${fixture}`,
          "--path=src/services/clean.service.ts,src/lib/errors/http-error-mapper.ts",
          "--json",
        ],
        { encoding: "utf8" },
      );
      expect(cliClean.status, cliClean.stdout + cliClean.stderr).toBe(0);
      expect(JSON.parse(cliClean.stdout).ok).toBe(true);

      const cliScoped = spawnSync(
        process.execPath,
        [
          archScriptPath,
          `--root=${fixture}`,
          "--path=src/services/dirty.service.ts",
          "--rule=no-inline-errors-or-http-in-domain",
          "--json",
        ],
        { encoding: "utf8" },
      );
      expect(cliScoped.status).not.toBe(0);
      const parsedScoped = JSON.parse(cliScoped.stdout);
      expect(parsedScoped.ok).toBe(false);
      expect(parsedScoped.totalViolations).toBe(2);
      expect(
        parsedScoped.violations.every(
          (v: { ruleId: string; file: string }) =>
            v.ruleId === "no-inline-errors-or-http-in-domain" &&
            v.file === "src/services/dirty.service.ts",
        ),
      ).toBe(true);
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });
});
