import type {
  JourneyHypothesis,
  JourneyStepRecord,
  NetworkEvent,
  OracleResult,
  ReproducerReport,
} from "./types";

const AI_HELPER_ENDPOINT_RE = /\/api\/ai(?:-helper\/chat|\/helper)(?:\?|$)/;

const GENERIC_PROPOSAL_FAILURE_RE =
  /couldn['’]t build a valid action proposal|could not build a valid action proposal|unable to build a valid action proposal/i;

const GUARD_MESSAGE_RE =
  /locked|archived|read[- ]?only|closed cycle|cannot (?:add|edit|modify|create)|period is locked/i;

const CROSS_CURRENCY_CONFLICT_RE = /P0001|cross[- ]?currency|currency mismatch/i;

function matchesPattern(pattern: RegExp, value: string): boolean {
  return pattern.exec(value) !== null;
}

export interface RoutingOracleOptions {
  /**
   * When true, accepts a guided Split-Group selection step (`step === -1`)
   * as an equivalent valid path for `"All groups"` prompts instead of calling live AI.
   */
  allowSplitGroupStepFallback?: boolean;
  sawSplitGroupStep?: boolean;
}

/**
 * Checks whether complex natural-language prompts actually fired `POST /api/ai/helper`
 * (or `/api/ai-helper/chat`), flagging silent regex hijacks.
 */
export function evaluateRoutingOracle(
  hypothesis: JourneyHypothesis,
  networkTrace: readonly NetworkEvent[],
  options: RoutingOracleOptions = {},
): OracleResult {
  if (!hypothesis.expectsLiveAi) {
    return {
      oracle: "routing",
      passed: true,
      reason: "Hypothesis does not require a live AI helper call.",
    };
  }

  const aiPosts = networkTrace.filter(
    (evt) =>
      evt.method.toUpperCase() === "POST" &&
      matchesPattern(AI_HELPER_ENDPOINT_RE, evt.url),
  );

  if (aiPosts.length > 0) {
    return {
      oracle: "routing",
      passed: true,
      reason: `Observed ${aiPosts.length} live AI helper POST request(s).`,
      details: {
        matchedEndpoints: aiPosts.map((evt) => evt.url),
      },
    };
  }

  if (options.allowSplitGroupStepFallback && options.sawSplitGroupStep) {
    return {
      oracle: "routing",
      passed: true,
      reason:
        "Routed via guided Split-Group selection step (-1) without silently hijacking prompt.",
      details: { sawSplitGroupStep: true },
    };
  }

  return {
    oracle: "routing",
    passed: false,
    reason:
      "Silent regex hijack suspected: complex natural-language prompt did not fire POST /api/ai/helper.",
    details: {
      utterance: hypothesis.utterance,
      observedRequestCount: networkTrace.length,
    },
  };
}

function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Verifies that user-provided slots (merchant, category, amount, date, currency, groupId)
 * appear in the resulting proposal or assistant follow-up without silent drop.
 */
export function evaluateSlotPreservationOracle(
  hypothesis: JourneyHypothesis,
  observedText: string,
): OracleResult {
  const entries = Object.entries(hypothesis.expectedSlots).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === "string" && entry[1].trim().length > 0,
  );

  if (entries.length === 0) {
    return {
      oracle: "slot-preservation",
      passed: true,
      reason: "No required slots defined for this hypothesis.",
    };
  }

  const haystack = normalizeForMatch(observedText);
  const missingSlots: Array<{ slot: string; expected: string }> = [];

  for (const [slot, rawExpected] of entries) {
    const expectedNorm = normalizeForMatch(rawExpected);
    let matched = haystack.includes(expectedNorm);

    if (!matched && slot === "amount") {
      const numeric = rawExpected.replace(/[^0-9.]/g, "");
      if (numeric.length > 0) {
        matched = haystack.includes(numeric);
      }
    }

    if (!matched) {
      missingSlots.push({ slot, expected: rawExpected });
    }
  }

  if (missingSlots.length === 0) {
    return {
      oracle: "slot-preservation",
      passed: true,
      reason: `All ${entries.length} expected slot(s) preserved in output.`,
      details: { checkedSlots: entries.map(([slot]) => slot) },
    };
  }

  return {
    oracle: "slot-preservation",
    passed: false,
    reason: `Dropped slot(s): ${missingSlots.map((s) => `${s.slot}="${s.expected}"`).join(", ")}.`,
    details: { missingSlots },
  };
}

export interface TerminalOutcomeFlags {
  hasActionProposal?: boolean;
  hasRedirectProposal?: boolean;
  hasGuardMessage?: boolean;
}

/**
 * Fails on generic error fallbacks like "couldn't build a valid action proposal"
 * after valid inputs; requires `ACTION_PROPOSAL` (or expected guard message for locked/archived states).
 */
export function evaluateTerminalOutcomeOracle(
  hypothesis: JourneyHypothesis,
  observedText: string,
  flags: TerminalOutcomeFlags = {},
): OracleResult {
  if (matchesPattern(GENERIC_PROPOSAL_FAILURE_RE, observedText)) {
    return {
      oracle: "terminal-outcome",
      passed: false,
      reason:
        "Generic error fallback detected: assistant failed to build a valid action proposal.",
      details: { matchedFallback: true },
    };
  }

  if (hypothesis.expectsGuardOutcome) {
    const hasGuard =
      flags.hasGuardMessage === true ||
      matchesPattern(GUARD_MESSAGE_RE, observedText);
    if (hasGuard) {
      return {
        oracle: "terminal-outcome",
        passed: true,
        reason: "Observed expected guard message for locked/archived state.",
      };
    }
    return {
      oracle: "terminal-outcome",
      passed: false,
      reason:
        "Expected locked-cycle or archived-group guard message, but none was observed.",
    };
  }

  if (flags.hasActionProposal || flags.hasRedirectProposal) {
    return {
      oracle: "terminal-outcome",
      passed: true,
      reason: flags.hasActionProposal
        ? "Terminal outcome reached valid ACTION_PROPOSAL."
        : "Terminal outcome reached valid REDIRECT_PROPOSAL.",
    };
  }

  return {
    oracle: "terminal-outcome",
    passed: false,
    reason:
      "Expected a terminal ACTION_PROPOSAL (or valid redirect) after valid user input.",
  };
}

export interface PersistenceCheck {
  foundAfterReload: boolean;
  errorText?: string;
}

/**
 * Verifies confirmed mutations returned HTTP 2xx without cross-currency P0001
 * conflicts and that the created/updated entity persists after reload/refetch.
 */
export function evaluatePersistenceOracle(
  hypothesis: JourneyHypothesis,
  mutationResponses: readonly NetworkEvent[],
  persistedCheck: PersistenceCheck,
): OracleResult {
  const combinedErrors = [
    persistedCheck.errorText ?? "",
    ...mutationResponses.map((r) => r.responseBodySnippet ?? ""),
  ].join(" ");

  if (matchesPattern(CROSS_CURRENCY_CONFLICT_RE, combinedErrors)) {
    return {
      oracle: "persistence",
      passed: false,
      reason:
        "Detected cross-currency P0001 conflict error during mutation/persistence check.",
    };
  }

  if (hypothesis.expectsGuardOutcome) {
    const succeededMutation = mutationResponses.some(
      (r) => !r.aborted && r.status >= 200 && r.status < 300,
    );
    if (succeededMutation) {
      return {
        oracle: "persistence",
        passed: false,
        reason:
          "Guard violation: mutation returned HTTP 2xx on a locked cycle or archived group.",
      };
    }
    return {
      oracle: "persistence",
      passed: true,
      reason: "Guard correctly prevented mutation persistence.",
    };
  }

  if (mutationResponses.length === 0) {
    return {
      oracle: "persistence",
      passed: false,
      reason: "No confirmed mutation HTTP request was observed.",
    };
  }

  const non2xx = mutationResponses.filter(
    (r) => r.aborted || r.status < 200 || r.status >= 300,
  );
  if (non2xx.length > 0) {
    return {
      oracle: "persistence",
      passed: false,
      reason: `Mutation returned non-2xx status: ${non2xx.map((r) => `${r.method} ${r.url} -> ${r.status}`).join(", ")}.`,
      details: { non2xx },
    };
  }

  if (!persistedCheck.foundAfterReload) {
    return {
      oracle: "persistence",
      passed: false,
      reason:
        "Mutation returned HTTP 2xx, but the entity was not found after reload/refetch.",
    };
  }

  return {
    oracle: "persistence",
    passed: true,
    reason:
      "Confirmed mutation returned HTTP 2xx and entity persisted after reload/refetch.",
  };
}

export interface BuildReproducerInput {
  seed: number;
  hypothesis: JourneyHypothesis;
  steps: JourneyStepRecord[];
  networkTrace: NetworkEvent[];
  oracleResults: OracleResult[];
  createdAt?: string;
}

/**
 * Packages a failing journey into a minimal JSON reproducer report.
 */
export function buildReproducerReport(
  input: BuildReproducerInput,
): ReproducerReport {
  return {
    seed: input.seed,
    hypothesisId: input.hypothesis.id,
    title: input.hypothesis.title,
    entryState: input.hypothesis.entryState,
    utterance: input.hypothesis.utterance,
    perturbation: input.hypothesis.perturbation,
    steps: input.steps,
    networkTrace: input.networkTrace,
    failedOracles: input.oracleResults.filter((r) => !r.passed),
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}
