import { describe, expect, it } from "vitest";
import {
  buildReproducerReport,
  evaluatePersistenceOracle,
  evaluateRoutingOracle,
  evaluateSlotPreservationOracle,
  evaluateTerminalOutcomeOracle,
} from "../e2e/explorer/oracles";
import {
  BASE_HYPOTHESES,
  CANONICAL_ALL_GROUPS_BUG_ID,
  createSeededRng,
  generateHypotheses,
} from "../e2e/explorer/scenarios";
import type { JourneyHypothesis, NetworkEvent } from "../e2e/explorer/types";

describe("Journey Explorer — PRNG & Hypothesis Generation", () => {
  it("produces deterministic sequences from createSeededRng", () => {
    const rngA = createSeededRng(1337);
    const rngB = createSeededRng(1337);
    const rngC = createSeededRng(9999);

    const seqA = Array.from({ length: 6 }, () => rngA());
    const seqB = Array.from({ length: 6 }, () => rngB());
    const seqC = Array.from({ length: 6 }, () => rngC());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("includes the All groups + Jhon wick canonical hypothesis first by default", () => {
    const hypotheses = generateHypotheses({ seed: 42, limit: 3 });
    expect(hypotheses).toHaveLength(3);
    expect(hypotheses[0]?.id).toBe(CANONICAL_ALL_GROUPS_BUG_ID);
    expect(hypotheses[0]?.entryState.scope).toBe("all-groups");
    expect(hypotheses[0]?.entryState.activeGroupId).toBeNull();
    expect(hypotheses[0]?.utterance).toContain("Jhon wick");
    expect(hypotheses[0]?.expectsLiveAi).toBe(true);
    expect(hypotheses[0]?.expectedSlots.merchant).toBe("Jhon wick");
  });

  it("covers all target pages and perturbations across BASE_HYPOTHESES", () => {
    const pages = new Set(BASE_HYPOTHESES.map((h) => h.entryState.pageId));
    const perturbations = new Set(BASE_HYPOTHESES.map((h) => h.perturbation));
    const scopes = new Set(BASE_HYPOTHESES.map((h) => h.entryState.scope));

    expect(pages).toEqual(
      new Set(["/expenses", "/dashboard", "/split-groups", "/settings"]),
    );
    expect(perturbations).toEqual(
      new Set([
        "none",
        "cancel-and-restart",
        "switch-group-mid-flow",
        "close-reopen-panel",
        "reload-mid-flow",
        "abort-in-flight",
      ]),
    );
    expect(scopes).toEqual(
      new Set([
        "all-groups",
        "usd-group",
        "non-usd-group",
        "archived-group",
        "locked-cycle",
      ]),
    );
  });

  it("respects deterministic shuffling and limit <= 0", () => {
    expect(generateHypotheses({ seed: 42, limit: 0 })).toEqual([]);
    const run1 = generateHypotheses({
      seed: 7,
      includeCanonicalBugFirst: false,
    }).map((h) => h.id);
    const run2 = generateHypotheses({
      seed: 7,
      includeCanonicalBugFirst: false,
    }).map((h) => h.id);
    expect(run1).toEqual(run2);
  });
});

describe("Journey Explorer — Oracle Evaluators", () => {
  const canonical = BASE_HYPOTHESES[0] as JourneyHypothesis;

  it("evaluateRoutingOracle flags silent regex hijack when expectsLiveAi is true", () => {
    const emptyTrace: NetworkEvent[] = [
      { url: "http://127.0.0.1:3100/api/expenses", method: "GET", status: 200 },
    ];
    const hijack = evaluateRoutingOracle(canonical, emptyTrace);
    expect(hijack.passed).toBe(false);
    expect(hijack.oracle).toBe("routing");
    expect(hijack.reason).toContain("Silent regex hijack");

    const withLiveAi = evaluateRoutingOracle(canonical, [
      {
        url: "http://127.0.0.1:3100/api/ai/helper",
        method: "POST",
        status: 200,
      },
    ]);
    expect(withLiveAi.passed).toBe(true);

    const withChatRoute = evaluateRoutingOracle(canonical, [
      {
        url: "http://127.0.0.1:3100/api/ai-helper/chat",
        method: "POST",
        status: 200,
      },
    ]);
    expect(withChatRoute.passed).toBe(true);

    const withSplitGroupFallback = evaluateRoutingOracle(canonical, emptyTrace, {
      allowSplitGroupStepFallback: true,
      sawSplitGroupStep: true,
    });
    expect(withSplitGroupFallback.passed).toBe(true);
  });

  it("evaluateSlotPreservationOracle catches dropped merchant or amount slots", () => {
    const passed = evaluateSlotPreservationOracle(
      canonical,
      "Action Proposal: Create Groceries expense at Jhon wick",
    );
    expect(passed.passed).toBe(true);

    const dropped = evaluateSlotPreservationOracle(
      canonical,
      "Action Proposal: Create Groceries expense",
    );
    expect(dropped.passed).toBe(false);
    expect(dropped.reason).toContain('merchant="Jhon wick"');

    const withAmount: JourneyHypothesis = {
      ...canonical,
      expectedSlots: { merchant: "CVS", amount: "$28.00" },
    };
    expect(
      evaluateSlotPreservationOracle(withAmount, "Expense at CVS for 28.00 USD")
        .passed,
    ).toBe(true);
  });

  it("evaluateTerminalOutcomeOracle rejects generic proposal failure and validates guards", () => {
    const fallbackFail = evaluateTerminalOutcomeOracle(
      canonical,
      "Sorry, I couldn't build a valid action proposal for that request.",
      { hasActionProposal: false },
    );
    expect(fallbackFail.passed).toBe(false);
    expect(fallbackFail.reason).toContain("Generic error fallback");

    const proposalOk = evaluateTerminalOutcomeOracle(
      canonical,
      "Review and confirm your expense proposal.",
      { hasActionProposal: true },
    );
    expect(proposalOk.passed).toBe(true);

    const lockedHypothesis = BASE_HYPOTHESES.find(
      (h) => h.id === "locked-cycle-expense-guard",
    ) as JourneyHypothesis;
    expect(
      evaluateTerminalOutcomeOracle(
        lockedHypothesis,
        "This billing cycle is locked and cannot be modified.",
      ).passed,
    ).toBe(true);
    expect(
      evaluateTerminalOutcomeOracle(lockedHypothesis, "Something went wrong.")
        .passed,
    ).toBe(false);
  });

  it("evaluatePersistenceOracle checks 2xx status, P0001 conflicts, reload persistence, and guards", () => {
    const ok = evaluatePersistenceOracle(
      canonical,
      [
        {
          url: "http://127.0.0.1:3100/api/expenses",
          method: "POST",
          status: 201,
        },
      ],
      { foundAfterReload: true },
    );
    expect(ok.passed).toBe(true);

    const p0001 = evaluatePersistenceOracle(
      canonical,
      [
        {
          url: "http://127.0.0.1:3100/api/expenses",
          method: "POST",
          status: 409,
          responseBodySnippet: '{"code":"P0001","message":"currency mismatch"}',
        },
      ],
      { foundAfterReload: false },
    );
    expect(p0001.passed).toBe(false);
    expect(p0001.reason).toContain("P0001");

    const notPersisted = evaluatePersistenceOracle(
      canonical,
      [
        {
          url: "http://127.0.0.1:3100/api/expenses",
          method: "POST",
          status: 200,
        },
      ],
      { foundAfterReload: false },
    );
    expect(notPersisted.passed).toBe(false);

    const lockedHypothesis = BASE_HYPOTHESES.find(
      (h) => h.id === "locked-cycle-expense-guard",
    ) as JourneyHypothesis;
    expect(
      evaluatePersistenceOracle(lockedHypothesis, [], {
        foundAfterReload: false,
      }).passed,
    ).toBe(true);
    expect(
      evaluatePersistenceOracle(
        lockedHypothesis,
        [
          {
            url: "http://127.0.0.1:3100/api/expenses",
            method: "POST",
            status: 201,
          },
        ],
        { foundAfterReload: true },
      ).passed,
    ).toBe(false);
  });

  it("buildReproducerReport packages only failed oracles with seed and trace metadata", () => {
    const report = buildReproducerReport({
      seed: 42,
      hypothesis: canonical,
      steps: [{ action: "send-utterance", input: canonical.utterance, timestampMs: 1 }],
      networkTrace: [
        { url: "http://127.0.0.1:3100/api/expenses", method: "GET", status: 200 },
      ],
      oracleResults: [
        { oracle: "routing", passed: false, reason: "hijacked" },
        { oracle: "slot-preservation", passed: true, reason: "ok" },
      ],
      createdAt: "2026-12-23T00:00:00.000Z",
    });

    expect(report.seed).toBe(42);
    expect(report.hypothesisId).toBe(CANONICAL_ALL_GROUPS_BUG_ID);
    expect(report.entryState.scope).toBe("all-groups");
    expect(report.failedOracles).toHaveLength(1);
    expect(report.failedOracles[0]?.oracle).toBe("routing");
    expect(report.steps).toHaveLength(1);
    expect(report.networkTrace).toHaveLength(1);
  });
});
