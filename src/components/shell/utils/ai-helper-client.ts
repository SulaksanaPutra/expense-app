import type {
  HelperChatRequest,
  HelperChatResource,
  HelperChatResponse,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import type { ApiErrorResponse } from "@/dto/common";
import { fetchResponse } from "@/utils/http";
import type {
  GuidedFlowPromptMeta,
  GuidedFlowSession,
} from "./ai-helper-guided-flow";
import { generateInternalHelperTurn } from "./ai-helper-internal";

export const HELPER_RESPONSE_SOURCE = {
  GEMINI: "GEMINI",
  INTERNAL: "INTERNAL",
} as const;

export type HelperResponseSource =
  (typeof HELPER_RESPONSE_SOURCE)[keyof typeof HELPER_RESPONSE_SOURCE];

export const HELPER_FALLBACK_REASON = {
  OFFLINE: "OFFLINE",
  NETWORK_ERROR: "NETWORK_ERROR",
  TIMEOUT: "TIMEOUT",
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
} as const;

export type HelperFallbackReason =
  (typeof HELPER_FALLBACK_REASON)[keyof typeof HELPER_FALLBACK_REASON];

export const HELPER_CLIENT_LIMITS = {
  CLIENT_TIMEOUT_MS: 20_000,
  FALLBACK_COOLDOWN_MS: 60_000,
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
  INTERNAL_OFFLINE_NOTICE: "Live AI is offline right now. Replies are handled locally.",
  INTERNAL_UNAVAILABLE_NOTICE: "Live AI is unavailable right now. Replies are handled locally.",
  INTERNAL_TIMEOUT_NOTICE: "Live AI timed out. Replies are handled locally.",
  INTERNAL_NETWORK_NOTICE: "Could not reach live AI. Replies are handled locally.",
} as const;

export interface HelperCooldownState {
  untilMs: number;
  reason: HelperFallbackReason | null;
}

export interface SendHelperChatMessageOptions {
  request: HelperChatRequest;
  guidedSession?: GuidedFlowSession | null;
  forceLive?: boolean;
  timeoutMs?: number;
  cooldownMs?: number;
  cooldownState?: HelperCooldownState;
  now?: () => number;
  isOnline?: () => boolean;
}

export type HelperChatClientResult =
  | {
      ok: true;
      data: HelperChatResource;
      responseSource: HelperResponseSource;
      fallbackReason: HelperFallbackReason | null;
      nextGuidedSession: GuidedFlowSession | null;
      guidedPromptMeta: GuidedFlowPromptMeta | null;
    }
  | {
      ok: false;
      tone: "warning" | "error";
      title: string;
      description: string;
    };

export type HelperProbeResult =
  | { ok: true }
  | { ok: false; reason: HelperFallbackReason };

const FALLBACK_HTTP_STATUSES = new Set([500, 502, 503, 504]);

const defaultCooldownState: HelperCooldownState = {
  untilMs: 0,
  reason: null,
};

function readIsOnline(override?: () => boolean): boolean {
  if (override) return override();
  if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
    return navigator.onLine;
  }
  return true;
}

function recordCooldown(
  state: HelperCooldownState,
  reason: HelperFallbackReason,
  nowMs: number,
  cooldownMs: number,
): void {
  state.untilMs = nowMs + cooldownMs;
  state.reason = reason;
}

function buildInternalResult(
  request: HelperChatRequest,
  guidedSession: GuidedFlowSession | null | undefined,
  fallbackReason: HelperFallbackReason,
): Extract<HelperChatClientResult, { ok: true }> {
  const turn = generateInternalHelperTurn(request, guidedSession ?? null);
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
}

export function isHelperLiveCooldownActive(
  nowMs: number = Date.now(),
  state: HelperCooldownState = defaultCooldownState,
): boolean {
  return state.untilMs > nowMs;
}

export async function probeLiveAi(
  snapshot: HelperPageSnapshotRequest,
  options?: { timeoutMs?: number; cooldownState?: HelperCooldownState; isOnline?: () => boolean },
): Promise<HelperProbeResult> {
  const cooldownState = options?.cooldownState ?? defaultCooldownState;
  const timeoutMs = options?.timeoutMs ?? 8_000;
  if (!readIsOnline(options?.isOnline)) {
    recordCooldown(cooldownState, HELPER_FALLBACK_REASON.OFFLINE, Date.now(), HELPER_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS);
    return { ok: false, reason: HELPER_FALLBACK_REASON.OFFLINE };
  }
  const controller = new AbortController();
  let timedOut = false;
  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchResponse("/api/ai-helper/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "ping", pageSnapshot: snapshot, history: [] }),
      signal: controller.signal,
    });
    if (response.ok) {
      resetHelperLiveCooldown(cooldownState);
      return { ok: true };
    }
    recordCooldown(cooldownState, HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE, Date.now(), HELPER_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS);
    return { ok: false, reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE };
  } catch (err) {
    const isAbort = timedOut || (err instanceof Error && err.name === "AbortError");
    const reason = isAbort ? HELPER_FALLBACK_REASON.TIMEOUT : HELPER_FALLBACK_REASON.NETWORK_ERROR;
    recordCooldown(cooldownState, reason, Date.now(), HELPER_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS);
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
  const cooldownMs = options.cooldownMs ?? HELPER_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS;
  const cooldownState = options.cooldownState ?? defaultCooldownState;

  if (!options.forceLive && options.guidedSession) {
    return buildInternalResult(
      options.request,
      options.guidedSession,
      cooldownState.reason ?? HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
    );
  }

  if (!readIsOnline(options.isOnline)) {
    recordCooldown(cooldownState, HELPER_FALLBACK_REASON.OFFLINE, nowMs, cooldownMs);
    return buildInternalResult(options.request, options.guidedSession, HELPER_FALLBACK_REASON.OFFLINE);
  }

  if (!options.forceLive && isHelperLiveCooldownActive(nowMs, cooldownState)) {
    return buildInternalResult(
      options.request,
      options.guidedSession,
      cooldownState.reason ?? HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
    );
  }

  const controller = new AbortController();
  let timedOut = false;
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

    let rawPayload: (Partial<HelperChatResponse> & Partial<ApiErrorResponse>) | null = null;
    try {
      rawPayload = (await response.json()) as Partial<HelperChatResponse> & Partial<ApiErrorResponse>;
    } catch {
      rawPayload = null;
    }

    const errorCode = typeof rawPayload?.code === "string" ? rawPayload.code : undefined;
    const errorMessage = typeof rawPayload?.error === "string" ? rawPayload.error : undefined;

    if (response.status === 429 || errorCode === "RATE_LIMIT_EXCEEDED") {
      return {
        ok: false,
        tone: "warning",
        title: "Helper rate limit reached",
        description: errorMessage || "You have sent too many helper requests. Please wait a moment and try again.",
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        tone: "error",
        title: response.status === 401 ? "Authentication required" : "Access denied",
        description: errorMessage || "You do not have access to LedgerSplit Helper right now. Please sign in again and retry.",
      };
    }

    if (FALLBACK_HTTP_STATUSES.has(response.status) || errorCode === "AI_SERVICE_UNAVAILABLE") {
      recordCooldown(cooldownState, HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE, nowFn(), cooldownMs);
      return buildInternalResult(options.request, options.guidedSession, HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE);
    }

    if (!response.ok) {
      return {
        ok: false,
        tone: "error",
        title: "Unable to get a response",
        description: errorMessage || "Something went wrong while contacting LedgerSplit Helper.",
      };
    }

    if (!rawPayload?.data || typeof rawPayload.data !== "object") {
      recordCooldown(cooldownState, HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE, nowFn(), cooldownMs);
      return buildInternalResult(options.request, options.guidedSession, HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE);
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
    const isAbort = timedOut || (err instanceof Error && err.name === "AbortError");
    const reason = isAbort ? HELPER_FALLBACK_REASON.TIMEOUT : HELPER_FALLBACK_REASON.NETWORK_ERROR;
    recordCooldown(cooldownState, reason, nowFn(), cooldownMs);
    return buildInternalResult(options.request, options.guidedSession, reason);
  } finally {
    clearTimeout(timerId);
  }
}
