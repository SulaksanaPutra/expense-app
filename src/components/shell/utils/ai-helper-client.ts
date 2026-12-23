import type {
  HelperChatResponse,
  HelperPageSnapshotRequest,
  HelperStatusResponse,
} from "@/dto/ai-helper";
import type { ApiErrorResponse } from "@/dto/common";
import { makeHelperExplanation } from "@/utils/ai-helper-shared";
import {
  HELPER_INTERNAL_TURN_STATUS,
  HELPER_UI_INTENT_PATTERN_SOURCE,
  HELPER_UI_REGEX_FLAGS,
  type GuidedFlowStepResult,
  type HelperChatClientResult,
  type HelperCooldownState,
  type HelperFallbackReason,
  type HelperProbeResult,
  type HelperResponseSource,
  type InternalHelperTurnOutcome,
  type SendHelperChatMessageOptions,
} from "@/utils/ai-helper-ui-types";
import { fetchResponse, parseJsonSafe } from "@/utils/http";
import { generateInternalHelperTurn } from "./ai-helper-internal";

export const HELPER_RESPONSE_SOURCE = {
  GEMINI: "GEMINI",
  INTERNAL: "INTERNAL",
} as const;

export type { HelperResponseSource };

export const HELPER_FALLBACK_REASON = {
  OFFLINE: "OFFLINE",
  NETWORK_ERROR: "NETWORK_ERROR",
  TIMEOUT: "TIMEOUT",
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
} as const;

export type { HelperFallbackReason };

const HELPER_CLIENT_LIMITS = {
  CLIENT_TIMEOUT_MS: 45_000,
  FALLBACK_COOLDOWN_MS: 60_000,
  FALLBACK_COOLDOWN_STEPS_MS: [15_000, 30_000, 60_000],
} as const;

export const HELPER_CLIENT_MESSAGES = {
  INTERNAL_MODE_OFFLINE_LABEL:
    "Live AI is currently offline. You can still inspect the page and run guided actions locally.",
  INTERNAL_MODE_ACTIVE_LABEL:
    "Live AI is currently offline. You can still inspect the page and run guided actions locally.",
  INTERNAL_MODE_BADGE: "Local",
  RETRY_LIVE_LABEL: "Reconnect",
  RECONNECTING_LABEL: "Reconnecting...",
  STILL_OFFLINE_LABEL: "Still offline",
  INTERNAL_OFFLINE_NOTICE:
    "Live AI is offline right now. Replies are handled locally.",
  INTERNAL_UNAVAILABLE_NOTICE:
    "Live AI is unavailable right now. Replies are handled locally.",
  INTERNAL_TIMEOUT_NOTICE: "Live AI timed out. Replies are handled locally.",
  INTERNAL_NETWORK_NOTICE:
    "Could not reach live AI. Replies are handled locally.",
} as const;

export type {
  HelperCooldownState,
  SendHelperChatMessageOptions,
  HelperChatClientResult,
  HelperProbeResult,
};

const FALLBACK_HTTP_STATUSES = new Set([500, 502, 503, 504]);
const RETWEAK_CANCEL_RE =
  /^(cancel(?:\s+edit)?|stop|exit|never\s*mind|forget\s+it|abort)$/i;
const DANGER_ZONE_RE = new RegExp(
  HELPER_UI_INTENT_PATTERN_SOURCE.DANGER_ZONE,
  HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
);

const defaultCooldownState: HelperCooldownState = {
  untilMs: 0,
  reason: null,
  consecutiveFailures: 0,
};

function readIsOnline(override?: () => boolean): boolean {
  if (override) return override();
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

function recordCooldown(
  state: HelperCooldownState,
  reason: HelperFallbackReason,
  nowMs: number,
  cooldownMs?: number,
): void {
  const nextFailures = (state.consecutiveFailures ?? 0) + 1;
  state.consecutiveFailures = nextFailures;
  const steps = HELPER_CLIENT_LIMITS.FALLBACK_COOLDOWN_STEPS_MS;
  const stepMs =
    cooldownMs !== undefined
      ? cooldownMs
      : (steps[Math.min(nextFailures - 1, steps.length - 1)] ??
        HELPER_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS);
  state.untilMs = nowMs + stepMs;
  state.reason = reason;
}

function buildInternalResult(
  turn: GuidedFlowStepResult,
  fallbackReason: HelperFallbackReason | null,
): Extract<HelperChatClientResult, { ok: true }> {
  return {
    ok: true,
    data: turn.reply,
    responseSource: HELPER_RESPONSE_SOURCE.INTERNAL,
    fallbackReason,
    nextGuidedSession: turn.nextSession,
    guidedPromptMeta: turn.promptMeta,
  };
}

export function resetHelperLiveCooldown(
  state: HelperCooldownState = defaultCooldownState,
): void {
  state.untilMs = 0;
  state.reason = null;
  state.consecutiveFailures = 0;
}

export function isHelperLiveCooldownActive(
  nowMs: number = Date.now(),
  state: HelperCooldownState = defaultCooldownState,
): boolean {
  return state.untilMs > nowMs;
}

export async function probeLiveAi(
  _snapshot?: HelperPageSnapshotRequest,
  options?: {
    timeoutMs?: number;
    cooldownState?: HelperCooldownState;
    isOnline?: () => boolean;
  },
): Promise<HelperProbeResult> {
  const cooldownState = options?.cooldownState ?? defaultCooldownState;
  const timeoutMs = options?.timeoutMs ?? 8_000;
  if (!readIsOnline(options?.isOnline)) {
    recordCooldown(cooldownState, HELPER_FALLBACK_REASON.OFFLINE, Date.now());
    return { ok: false, reason: HELPER_FALLBACK_REASON.OFFLINE };
  }
  const controller = new AbortController();
  let timedOut = false;
  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchResponse("/api/ai-helper/status", {
      method: "GET",
      signal: controller.signal,
    });
    const payload = await parseJsonSafe<Partial<HelperStatusResponse> | null>(
      response,
      null,
      "ai-helper-status",
    );
    if (response.ok && payload?.data?.liveAvailable === true) {
      resetHelperLiveCooldown(cooldownState);
      return { ok: true };
    }
    recordCooldown(
      cooldownState,
      HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      Date.now(),
    );
    return { ok: false, reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE };
  } catch (err) {
    const isAbort =
      timedOut || (err instanceof Error && err.name === "AbortError");
    const reason = isAbort
      ? HELPER_FALLBACK_REASON.TIMEOUT
      : HELPER_FALLBACK_REASON.NETWORK_ERROR;
    recordCooldown(cooldownState, reason, Date.now());
    return { ok: false, reason };
  } finally {
    clearTimeout(timerId);
  }
}

export async function sendHelperChatMessage(
  options: SendHelperChatMessageOptions,
): Promise<HelperChatClientResult> {
  const nowFn = options.now ?? Date.now;
  const nowMs = nowFn();
  const timeoutMs = options.timeoutMs ?? HELPER_CLIENT_LIMITS.CLIENT_TIMEOUT_MS;
  const cooldownMs = options.cooldownMs;
  const cooldownState = options.cooldownState ?? defaultCooldownState;
  const activeCooldownReason = isHelperLiveCooldownActive(nowMs, cooldownState)
    ? cooldownState.reason
    : null;

  let cachedOutcome: InternalHelperTurnOutcome | null = null;
  const getFallbackResult = (reason: HelperFallbackReason) => {
    const outcome =
      cachedOutcome ??
      generateInternalHelperTurn(
        options.request,
        options.guidedSession ?? null,
      );
    cachedOutcome = outcome;
    return buildInternalResult(outcome.result, reason);
  };

  if (!options.forceLive && !options.preferLiveForRetweak) {
    const outcome = generateInternalHelperTurn(
      options.request,
      options.guidedSession ?? null,
    );
    cachedOutcome = outcome;
    if (outcome.status === HELPER_INTERNAL_TURN_STATUS.HANDLED) {
      return buildInternalResult(outcome.result, activeCooldownReason);
    }
  } else if (!options.forceLive && options.preferLiveForRetweak) {
    const trimmedMessage = options.request.message.trim();
    if (RETWEAK_CANCEL_RE.test(trimmedMessage)) {
      return buildInternalResult(
        {
          reply: makeHelperExplanation(
            "Cancelled. What would you like to do next?",
          ),
          nextSession: null,
          promptMeta: null,
        },
        activeCooldownReason,
      );
    }
    if (DANGER_ZONE_RE.test(trimmedMessage)) {
      const outcome = generateInternalHelperTurn(
        options.request,
        options.guidedSession ?? null,
      );
      cachedOutcome = outcome;
      if (outcome.status === HELPER_INTERNAL_TURN_STATUS.HANDLED) {
        return buildInternalResult(outcome.result, activeCooldownReason);
      }
    }
  }

  if (!readIsOnline(options.isOnline)) {
    recordCooldown(
      cooldownState,
      HELPER_FALLBACK_REASON.OFFLINE,
      nowMs,
      cooldownMs,
    );
    return getFallbackResult(HELPER_FALLBACK_REASON.OFFLINE);
  }

  if (!options.forceLive && isHelperLiveCooldownActive(nowMs, cooldownState)) {
    return getFallbackResult(
      cooldownState.reason ?? HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
    );
  }

  const controller = new AbortController();
  let timedOut = false;
  let externalAborted = false;
  const onExternalAbort = () => {
    externalAborted = true;
    controller.abort();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      externalAborted = true;
      controller.abort();
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchResponse("/api/ai-helper/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options.request),
      signal: controller.signal,
    });

    const rawPayload = await parseJsonSafe<
      (Partial<HelperChatResponse> & Partial<ApiErrorResponse>) | null
    >(response, null, "ai-helper-chat");

    const rawDetails =
      rawPayload &&
      typeof rawPayload === "object" &&
      "details" in rawPayload &&
      rawPayload.details &&
      typeof rawPayload.details === "object"
        ? (rawPayload.details as Record<string, unknown>)
        : null;
    const detailsCode =
      typeof rawDetails?.code === "string" ? rawDetails.code : undefined;
    const errorCode =
      detailsCode === "GROUP_MEMBER_REQUIRED"
        ? detailsCode
        : typeof rawPayload?.code === "string"
          ? rawPayload.code
          : undefined;
    const errorMessage =
      typeof rawPayload?.error === "string" ? rawPayload.error : undefined;

    if (response.status === 429 || errorCode === "RATE_LIMIT_EXCEEDED") {
      return {
        ok: false,
        tone: "warning",
        title: "Helper rate limit reached",
        description:
          errorMessage ||
          "You have sent too many helper requests. Please wait a moment and try again.",
      };
    }

    if (response.status === 403 && errorCode === "GROUP_MEMBER_REQUIRED") {
      return {
        ok: false,
        tone: "error",
        title: "Group access expired",
        description:
          errorMessage ||
          "You are no longer a member of the selected group. Switch to another active group or refresh the page to continue.",
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        tone: "error",
        title:
          response.status === 401 ? "Authentication required" : "Access denied",
        description:
          errorMessage ||
          "You do not have access to LedgerSplit Helper right now. Please sign in again and retry.",
      };
    }

    if (
      FALLBACK_HTTP_STATUSES.has(response.status) ||
      errorCode === "AI_SERVICE_UNAVAILABLE"
    ) {
      recordCooldown(
        cooldownState,
        HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        nowFn(),
        cooldownMs,
      );
      return getFallbackResult(HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE);
    }

    if (!response.ok) {
      return {
        ok: false,
        tone: "error",
        title: "Unable to get a response",
        description:
          errorMessage ||
          "Something went wrong while contacting LedgerSplit Helper.",
      };
    }

    if (!rawPayload?.data || typeof rawPayload.data !== "object") {
      recordCooldown(
        cooldownState,
        HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        nowFn(),
        cooldownMs,
      );
      return getFallbackResult(HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE);
    }

    resetHelperLiveCooldown(cooldownState);
    return {
      ok: true,
      data: rawPayload.data,
      responseSource: HELPER_RESPONSE_SOURCE.GEMINI,
      fallbackReason: null,
      nextGuidedSession: null,
      guidedPromptMeta: null,
    };
  } catch (err) {
    if (externalAborted || options.signal?.aborted) {
      return {
        ok: false,
        tone: "warning",
        title: "Request cancelled",
        description: "The helper request was cancelled.",
      };
    }
    const isAbort =
      timedOut || (err instanceof Error && err.name === "AbortError");
    const reason = isAbort
      ? HELPER_FALLBACK_REASON.TIMEOUT
      : HELPER_FALLBACK_REASON.NETWORK_ERROR;
    recordCooldown(cooldownState, reason, nowFn(), cooldownMs);
    return getFallbackResult(reason);
  } finally {
    clearTimeout(timerId);
    if (options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}
