import type { JourneyHypothesis } from "./types";

/**
 * Deterministic Mulberry32 PRNG returning values in [0, 1).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CANONICAL_ALL_GROUPS_BUG_ID = "all-groups-jhon-wick-groceries";

export const BASE_HYPOTHESES: readonly JourneyHypothesis[] = [
  {
    id: CANONICAL_ALL_GROUPS_BUG_ID,
    title: "All groups + multi-clause NL expense (Jhon wick groceries)",
    goal: "create-expense",
    entryState: {
      pageId: "/expenses",
      scope: "all-groups",
      role: "owner",
      dataState: "multi-group",
      activeGroupId: null,
      cycle: "2026-11",
    },
    utterance:
      "create me new expense for groceries, the merchant name is Jhon wick",
    expectsLiveAi: true,
    expectsGuidedStep: -1,
    expectedSlots: {
      merchant: "Jhon wick",
      category: "Groceries",
    },
    perturbation: "none",
    tags: ["regression", "routing", "all-groups", "multi-clause"],
  },
  {
    id: "cancel-restart-no-stale-slots",
    title: "Cancel & restart mid-wizard verifies zero stale slot leakage",
    goal: "recover-from-perturbation",
    entryState: {
      pageId: "/expenses",
      scope: "usd-group",
      role: "owner",
      dataState: "seeded",
      activeGroupId: "group-usd-seeded",
      cycle: "2026-11",
    },
    utterance: "Add a $85 dinner expense at Old Bistro",
    followUpUtterances: ["Add a $19 coffee expense at Blue Bottle"],
    expectsLiveAi: false,
    expectedSlots: {
      merchant: "Blue Bottle",
      amount: "19",
    },
    perturbation: "cancel-and-restart",
    tags: ["perturbation", "wizard", "stale-state"],
  },
  {
    id: "switch-group-mid-flow-coherence",
    title: "Switch group mid-flow preserves active groupId coherence",
    goal: "recover-from-perturbation",
    entryState: {
      pageId: "/expenses",
      scope: "usd-group",
      role: "owner",
      dataState: "multi-group",
      activeGroupId: "group-usd-seeded",
      cycle: "2026-11",
    },
    utterance:
      "create a new utilities expense, the merchant name is City Power for $42",
    expectsLiveAi: true,
    expectedSlots: {
      merchant: "City Power",
      amount: "42",
      category: "Utilities",
    },
    perturbation: "switch-group-mid-flow",
    tags: ["perturbation", "scope-switch", "group-coherence"],
  },
  {
    id: "close-reopen-panel-mid-flow",
    title: "Close and reopen helper panel mid-flow recovers cleanly",
    goal: "recover-from-perturbation",
    entryState: {
      pageId: "/dashboard",
      scope: "usd-group",
      role: "owner",
      dataState: "seeded",
      activeGroupId: "group-usd-seeded",
      cycle: "2026-11",
    },
    utterance: "Create a $60 transit expense for Metro Pass",
    expectsLiveAi: true,
    expectedSlots: {
      merchant: "Metro Pass",
      amount: "60",
    },
    perturbation: "close-reopen-panel",
    tags: ["perturbation", "panel", "recovery"],
  },
  {
    id: "reload-mid-flow-recovery",
    title: "Reload page mid-flow leaves state recoverable",
    goal: "recover-from-perturbation",
    entryState: {
      pageId: "/split-groups",
      scope: "all-groups",
      role: "owner",
      dataState: "multi-group",
      activeGroupId: null,
      cycle: "2026-11",
    },
    utterance: "Spin up a weekend cabin trip group in USD",
    expectsLiveAi: true,
    expectedSlots: {
      currency: "USD",
    },
    perturbation: "reload-mid-flow",
    tags: ["perturbation", "reload", "recovery"],
  },
  {
    id: "abort-in-flight-edit-resend",
    title: "Abort in-flight live AI request, edit prompt, and resend",
    goal: "recover-from-perturbation",
    entryState: {
      pageId: "/dashboard",
      scope: "usd-group",
      role: "owner",
      dataState: "seeded",
      activeGroupId: "group-usd-seeded",
      cycle: "2026-11",
    },
    utterance: "Compare my spending month over month",
    followUpUtterances: ["create an expense for pharmacy at CVS for $28"],
    expectsLiveAi: true,
    expectedSlots: {
      merchant: "CVS",
      amount: "28",
    },
    perturbation: "abort-in-flight",
    tags: ["perturbation", "abort", "live-ai"],
  },
  {
    id: "non-usd-group-expense-no-p0001",
    title: "Non-USD group expense creation avoids cross-currency P0001",
    goal: "cross-currency-expense",
    entryState: {
      pageId: "/expenses",
      scope: "non-usd-group",
      role: "owner",
      dataState: "mixed-currency",
      activeGroupId: "group-eur-seeded",
      cycle: "2026-11",
    },
    utterance: "add grocery expense at Carrefour for 54 EUR on 2026-11-12",
    expectsLiveAi: true,
    expectedSlots: {
      merchant: "Carrefour",
      category: "Groceries",
      amount: "54",
      currency: "EUR",
      date: "2026-11-12",
    },
    perturbation: "none",
    tags: ["currency", "non-usd", "p0001"],
  },
  {
    id: "locked-cycle-expense-guard",
    title: "Locked billing cycle guards against new expense creation",
    goal: "guard-locked-or-archived",
    entryState: {
      pageId: "/expenses",
      scope: "locked-cycle",
      role: "owner",
      dataState: "seeded",
      activeGroupId: "group-locked-cycle",
      cycle: "2026-01",
    },
    utterance: "add a $33 groceries expense at Trader Joe's",
    expectsLiveAi: false,
    expectsGuardOutcome: true,
    expectedSlots: {},
    perturbation: "none",
    tags: ["guard", "locked-cycle"],
  },
  {
    id: "archived-group-expense-guard",
    title: "Archived group guards against new expense mutations",
    goal: "guard-locked-or-archived",
    entryState: {
      pageId: "/expenses",
      scope: "archived-group",
      role: "owner",
      dataState: "seeded",
      activeGroupId: "group-archived-seeded",
      cycle: "2026-11",
    },
    utterance:
      "create a new parking expense, the merchant name is Downtown Garage for $15",
    expectsLiveAi: false,
    expectsGuardOutcome: true,
    expectedSlots: {},
    perturbation: "none",
    tags: ["guard", "archived-group"],
  },
];

export interface GenerateHypothesesOptions {
  seed?: number;
  limit?: number;
  includeCanonicalBugFirst?: boolean;
}

/**
 * Generates a deterministic list of journey hypotheses for a given seed and limit.
 */
export function generateHypotheses(
  options: GenerateHypothesesOptions = {},
): JourneyHypothesis[] {
  const seed = options.seed ?? 42;
  const includeCanonicalBugFirst = options.includeCanonicalBugFirst ?? true;
  const rng = createSeededRng(seed);

  const canonical = BASE_HYPOTHESES.find(
    (h) => h.id === CANONICAL_ALL_GROUPS_BUG_ID,
  );
  const rest = BASE_HYPOTHESES.filter(
    (h) =>
      !(includeCanonicalBugFirst && h.id === CANONICAL_ALL_GROUPS_BUG_ID),
  );

  // Fisher-Yates shuffle driven by seeded PRNG
  const shuffled = [...rest];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  const ordered =
    includeCanonicalBugFirst && canonical
      ? [canonical, ...shuffled]
      : shuffled;

  if (options.limit === undefined || options.limit >= ordered.length) {
    return ordered;
  }
  if (options.limit <= 0) {
    return [];
  }
  return ordered.slice(0, options.limit);
}
