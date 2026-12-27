import type {
  AiBuilderChatDataResource,
  AiBuilderChatResponse,
  AiQuickChatDataResource,
  AiQuickChatRequest,
  AiQuickChatResponse,
  AiReportStatusResponse,
} from "@/dto/ai-reports";
import type { ApiErrorResponse } from "@/dto/common";
import type { ReportSpecRequest } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import {
  AI_REPORT_STATUS_REASON,
  type AiReportStatusReason,
} from "@/types/report-templates";
import {
  AI_REPORT_CLIENT_LIMITS,
  AI_REPORT_FALLBACK_REASON,
  AI_REPORT_LIMITS,
  AI_REPORT_RESPONSE_SOURCE,
  type AiReportContextHandshakeEntry,
  type AiReportCooldownState,
  type AiReportFallbackReason,
  type AiReportInspectedTarget,
  type InternalReportTurnResult,
  type ProbeReportLiveAiParams,
  type QuickReportChatClientResult,
  type QuickReportChatClientSuccess,
  type ReportBuilderClientResult,
  type ReportBuilderClientSuccess,
  type ReportClientErrorResult,
  type ReportProbeResult,
  type SendQuickReportChatMessageParams,
  type SendReportBuilderMessageParams,
} from "@/utils/ai-report-ui-types";
import { fetchResponse, parseJsonSafe } from "@/utils/http";
import { formatQuickReportSummary } from "@/utils/report-summary";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import {
  buildSamplePreviewExecution,
  FILTER_CONTROL_DEFAULT_LABELS,
} from "./ai-report-builder-helpers";
import { buildDeterministicOptionCatalog } from "./ai-report-deterministic-catalog";
import {
  evaluateInternalReportTurn,
  makeInternalUnrecognizedReply,
} from "./ai-report-internal";

export const REPORT_RESPONSE_SOURCE = AI_REPORT_RESPONSE_SOURCE;
export const REPORT_FALLBACK_REASON = AI_REPORT_FALLBACK_REASON;
const REPORT_CLIENT_LIMITS = {
  CLIENT_TIMEOUT_MS: AI_REPORT_CLIENT_LIMITS.CLIENT_TIMEOUT_MS,
  PROBE_TIMEOUT_MS: AI_REPORT_CLIENT_LIMITS.PROBE_TIMEOUT_MS,
  FALLBACK_COOLDOWN_MS: AI_REPORT_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS,
} as const;

export type {
  ProbeReportLiveAiParams,
  QuickReportChatClientResult,
  QuickReportChatClientSuccess,
  ReportBuilderClientResult,
  ReportBuilderClientSuccess,
  ReportClientErrorResult,
  ReportProbeResult,
  SendQuickReportChatMessageParams,
  SendReportBuilderMessageParams,
} from "@/utils/ai-report-ui-types";

const FALLBACK_HTTP_STATUSES = new Set([500, 502, 503, 504]);

export const builderCooldownState: AiReportCooldownState = {
  untilMs: 0,
  reason: null,
};

export const quickChatCooldownState: AiReportCooldownState = {
  untilMs: 0,
  reason: null,
};

function isReportClientOffline(override?: () => boolean): boolean {
  if (typeof override === "function") {
    return !override();
  }
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function recordReportCooldown(
  state: AiReportCooldownState,
  reason: AiReportFallbackReason,
  nowMs: number,
  cooldownMs: number,
): void {
  state.untilMs = nowMs + cooldownMs;
  state.reason = reason;
}

export function resetReportLiveCooldown(state?: AiReportCooldownState): void {
  if (state) {
    state.untilMs = 0;
    state.reason = null;
    return;
  }
  builderCooldownState.untilMs = 0;
  builderCooldownState.reason = null;
  quickChatCooldownState.untilMs = 0;
  quickChatCooldownState.reason = null;
}

export function isReportLiveCooldownActive(
  nowMs: number = Date.now(),
  state: AiReportCooldownState = builderCooldownState,
): boolean {
  return state.untilMs > nowMs;
}

function getReportLiveCooldownReason(
  nowMs: number = Date.now(),
  state: AiReportCooldownState = builderCooldownState,
): AiReportFallbackReason | null {
  if (state.untilMs <= nowMs) {
    return null;
  }
  return state.reason;
}

function toAiChatStatus(
  outcome: InternalReportTurnResult["outcome"],
): "READY" | "CLARIFY" | "UNSUPPORTED" {
  switch (outcome) {
    case "HANDLED":
      return "READY";
    case "CLARIFY":
      return "CLARIFY";
    default:
      return "UNSUPPORTED";
  }
}

function createDefaultQuickSpec(): ReportSpecRequest {
  return {
    schemaVersion: 1,
    dataset: "EXPENSE_REPORTS",
    timeWindow: "SINGLE_CYCLE",
    groupBy: ["paid_by", "category"],
    metrics: ["SUM_AMOUNT", "COUNT"],
    filters: {},
    filterControls: [],
    sort: { field: "SUM_AMOUNT", direction: "DESC" },
  };
}

function toDataSpec(
  spec: ReportSpecRequest,
): NonNullable<AiBuilderChatDataResource["spec"]> {
  return {
    schemaVersion: 1,
    dataset: spec.dataset,
    timeWindow: spec.timeWindow,
    groupBy: [...spec.groupBy],
    metrics: [...spec.metrics],
    columns: spec.columns ? [...spec.columns] : [],
    filterDate: spec.filters?.date ?? null,
    filterDateFrom: spec.filters?.dateFrom ?? null,
    filterDateTo: spec.filters?.dateTo ?? null,
    filterCategories: spec.filters?.categories
      ? [...spec.filters.categories]
      : [],
    filterPaidByIds: spec.filters?.paidByIds
      ? [...spec.filters.paidByIds]
      : [],
    filterSplitMethods: spec.filters?.splitMethods
      ? [...spec.filters.splitMethods]
      : [],
    filterIsLocked:
      spec.filters?.isLocked !== undefined ? spec.filters.isLocked : null,
    filterSearch: spec.filters?.search ?? null,
    filterControlTypes: Object.fromEntries(
      (spec.filterControls ?? []).map((ctrl) => [ctrl.key, ctrl.control]),
    ),
    filterSearchFields: [
      ...((spec.filterControls ?? []).find((c) => c.key === "search")
        ?.searchFields ?? []),
    ],
    sortField: spec.sort.field,
    sortDirection: spec.sort.direction,
    ...(spec.icon ? { icon: spec.icon } : {}),
    ...(spec.iconColor ? { iconColor: spec.iconColor } : {}),
  };
}

export function toSpecRequestFromDataSpec(
  spec: AiBuilderChatDataResource["spec"] | null | undefined,
  fallback: ReportSpecRequest,
): ReportSpecRequest {
  if (!spec) return fallback;
  return {
    schemaVersion: spec.schemaVersion,
    dataset: spec.dataset,
    timeWindow: spec.timeWindow,
    groupBy: [...spec.groupBy],
    metrics: [...spec.metrics],
    ...(spec.columns?.length ? { columns: [...spec.columns] } : {}),
    filters: {
      ...(spec.filterDate ? { date: spec.filterDate } : {}),
      ...(spec.filterDateFrom ? { dateFrom: spec.filterDateFrom } : {}),
      ...(spec.filterDateTo ? { dateTo: spec.filterDateTo } : {}),
      ...(spec.filterCategories.length > 0
        ? { categories: [...spec.filterCategories] }
        : {}),
      ...(spec.filterPaidByIds.length > 0
        ? { paidByIds: [...spec.filterPaidByIds] }
        : {}),
      ...(spec.filterSplitMethods.length > 0
        ? { splitMethods: [...spec.filterSplitMethods] }
        : {}),
      ...(spec.filterIsLocked !== null
        ? { isLocked: spec.filterIsLocked }
        : {}),
      ...(spec.filterSearch ? { search: spec.filterSearch } : {}),
    },
    filterControls: Object.entries(spec.filterControlTypes ?? {}).flatMap(
      ([key, control]) =>
        control
          ? [
              {
                key: key as ReportSpecRequest["filterControls"][number]["key"],
                label: FILTER_CONTROL_DEFAULT_LABELS[key] ?? key,
                control,
                ...(key === "search" && spec.filterSearchFields?.length
                  ? { searchFields: [...spec.filterSearchFields] }
                  : {}),
              },
            ]
          : [],
    ),
    sort: {
      field: spec.sortField,
      direction: spec.sortDirection,
    },
    ...(spec.icon ? { icon: spec.icon } : {}),
    ...(spec.iconColor ? { iconColor: spec.iconColor } : {}),
  };
}

function getLatestUserMessage(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
): string {
  for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
    if (messages[idx]?.role === "user") {
      return messages[idx].content;
    }
  }
  return "";
}

function createLinkedAbortController(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timerId);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

export function buildContextHandshakeMessages(
  history: Array<{ role: "user" | "assistant"; content: string }>,
  handshakeEntries: AiReportContextHandshakeEntry[],
  selectedTarget?: AiReportInspectedTarget | null,
): Array<{ role: "user" | "assistant"; content: string }> {
  const cloned = history.map((entry) => ({
    role: entry.role,
    content: entry.content,
  }));

  const recentEntries = handshakeEntries.slice(
    -AI_REPORT_CLIENT_LIMITS.MAX_CONTEXT_HANDSHAKE_ENTRIES,
  );
  if (recentEntries.length === 0 && !selectedTarget) {
    return cloned;
  }

  const parts: string[] = [];
  if (recentEntries.length > 0) {
    const formattedEntries = recentEntries
      .map((entry) => {
        const prefix = entry.source ? `[${entry.source}] ` : "";
        return `- ${prefix}${entry.summary}`;
      })
      .join("\n");
    parts.push(`Recent deterministic selections:\n${formattedEntries}`);
  }

  if (selectedTarget) {
    const keyPart = selectedTarget.targetKey
      ? ` (${selectedTarget.targetKey})`
      : "";
    const snippetPart = selectedTarget.textSnippet
      ? ` — "${selectedTarget.textSnippet.slice(0, 100)}"`
      : "";
    parts.push(
      `Selected report component: ${selectedTarget.label}${keyPart} [${selectedTarget.kind}]${snippetPart}`,
    );
  }

  const maxLen = AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH;
  const handshakeNote = `[Context handshake]\n${parts.join("\n")}`;

  for (let idx = cloned.length - 1; idx >= 0; idx -= 1) {
    if (cloned[idx].role === "user") {
      const base = cloned[idx].content;
      const separator = "\n\n";
      const budget = maxLen - base.length - separator.length;
      const content =
        budget <= 0
          ? base.slice(0, maxLen)
          : `${base}${separator}${handshakeNote.slice(0, budget)}`;
      cloned[idx] = {
        role: "user",
        content,
      };
      return cloned;
    }
  }

  cloned.push({ role: "user", content: handshakeNote.slice(0, maxLen) });
  return cloned;
}

function mapHardHttpError(
  status: number,
  errorCode: string | undefined,
  errorMessage: string | undefined,
  contextLabel: string,
): ReportClientErrorResult {
  if (status === 429 || errorCode === "RATE_LIMIT_EXCEEDED") {
    return {
      ok: false,
      status,
      code: errorCode,
      tone: "warning",
      title: "AI rate limit reached",
      description:
        errorMessage ||
        `You have sent too many ${contextLabel} requests. Please wait a moment and try again.`,
    };
  }

  if (status === 401 || status === 403) {
    return {
      ok: false,
      status,
      code: errorCode,
      tone: "error",
      title: status === 401 ? "Authentication required" : "Access denied",
      description:
        errorMessage ||
        `You do not have access to ${contextLabel} right now. Please sign in again and retry.`,
    };
  }

  return {
    ok: false,
    status,
    code: errorCode,
    tone: "error",
    title: `Unable to run ${contextLabel}`,
    description:
      errorMessage ||
      `Something went wrong while contacting ${contextLabel}.`,
  };
}

function buildEmptyPreview(): ReportExecutionResponse["data"] {
  return {
    dataset: "EXPENSE_REPORTS",
    columns: [],
    rows: [],
    filters: [],
    entities: [],
  };
}

function buildBuilderInternalRejection(params: {
  currentSpec: ReportSpecRequest;
  fallbackReason: AiReportFallbackReason;
  latestUserText?: string;
}): ReportBuilderClientSuccess {
  const reply = makeInternalUnrecognizedReply(params.currentSpec, [], {
    message: params.latestUserText,
    mode: "BUILDER",
  });
  const emptyPreview = buildEmptyPreview();
  const data: AiBuilderChatDataResource = {
    status: toAiChatStatus(reply.outcome),
    assistantMessage: reply.assistantMessage,
    suggestedName: null,
    suggestedDescription: null,
    spec: null,
    resolvedEntities: [],
    clarificationCandidates: [],
    previewColumns: emptyPreview.columns,
    previewRows: emptyPreview.rows,
    previewFilters: emptyPreview.filters,
    previewEntities: emptyPreview.entities,
  };
  return {
    ok: true,
    responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
    fallbackReason: params.fallbackReason,
    data,
    optionCatalog: reply.optionCatalog,
    ...(reply.quickChips?.length ? { quickChips: reply.quickChips } : {}),
    rejectedOffline: true,
  };
}

function buildQuickInternalRejection(params: {
  currentSpec: ReportSpecRequest;
  fallbackReason: AiReportFallbackReason;
  latestUserText?: string;
}): QuickReportChatClientSuccess {
  const reply = makeInternalUnrecognizedReply(params.currentSpec, [], {
    message: params.latestUserText,
    mode: "QUICK_CHAT",
  });
  const emptyPreview = buildEmptyPreview();
  const data: AiQuickChatDataResource = {
    status: toAiChatStatus(reply.outcome),
    assistantMessage: reply.assistantMessage,
    suggestedName: null,
    suggestedDescription: null,
    spec: null,
    scopeOverride: null,
    resolvedEntities: [],
    clarificationCandidates: [],
    columns: emptyPreview.columns,
    rows: emptyPreview.rows,
    filters: emptyPreview.filters,
    entities: emptyPreview.entities,
  };
  return {
    ok: true,
    responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
    fallbackReason: params.fallbackReason,
    data,
    optionCatalog: reply.optionCatalog,
    ...(reply.quickChips?.length ? { quickChips: reply.quickChips } : {}),
    rejectedOffline: true,
  };
}

export async function sendReportBuilderMessage(
  params: SendReportBuilderMessageParams,
): Promise<ReportBuilderClientResult> {
  const nowFn = params.now ?? Date.now;
  const nowMs = nowFn();
  const timeoutMs = params.timeoutMs ?? REPORT_CLIENT_LIMITS.CLIENT_TIMEOUT_MS;
  const cooldownMs =
    params.cooldownMs ?? REPORT_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS;
  const cooldownState = params.cooldownState ?? builderCooldownState;
  const latestUserText = getLatestUserMessage(params.messages);

  if (!params.forceLive) {
    const internalTurn = evaluateInternalReportTurn({
      message: latestUserText,
      currentSpec: params.currentSpec,
      anchorCycleSlug: params.anchorCycleSlug,
      availablePayers: params.availablePayers,
      selectedTarget: params.selectedTarget ?? null,
      pendingAction: params.pendingAction ?? null,
    });

    if (
      internalTurn.outcome === "HANDLED" ||
      internalTurn.outcome === "UNSUPPORTED" ||
      internalTurn.outcome === "CLARIFY"
    ) {
      const nextSpec = internalTurn.spec ?? params.currentSpec;
      const previewExecution =
        internalTurn.outcome === "HANDLED"
          ? buildSamplePreviewExecution(nextSpec, params.anchorCycleSlug)
          : null;
      const emptyPreview = previewExecution?.data ?? buildEmptyPreview();

      const data: AiBuilderChatDataResource = {
        status: toAiChatStatus(internalTurn.outcome),
        assistantMessage: internalTurn.assistantMessage,
        suggestedName: internalTurn.suggestedName,
        suggestedDescription: internalTurn.suggestedDescription,
        spec:
          internalTurn.outcome === "HANDLED"
            ? toDataSpec(nextSpec)
            : toDataSpec(params.currentSpec),
        resolvedEntities: [],
        clarificationCandidates: internalTurn.clarificationCandidates,
        previewColumns: emptyPreview.columns,
        previewRows: emptyPreview.rows,
        previewFilters: emptyPreview.filters,
        previewEntities: emptyPreview.entities,
      };

      const activeFallbackReason = isReportLiveCooldownActive(
        nowMs,
        cooldownState,
      )
        ? cooldownState.reason
        : null;

      return {
        ok: true,
        responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
        fallbackReason: activeFallbackReason,
        data,
        optionCatalog: internalTurn.optionCatalog,
        changeSummary: internalTurn.changeSummary,
        quickChips: internalTurn.quickChips ?? [],
        pendingAction: internalTurn.pendingAction ?? null,
        meta: previewExecution?.meta,
      };
    }
  }

  if (isReportClientOffline(params.isOnline)) {
    recordReportCooldown(
      cooldownState,
      REPORT_FALLBACK_REASON.OFFLINE,
      nowMs,
      cooldownMs,
    );
    return buildBuilderInternalRejection({
      currentSpec: params.currentSpec,
      fallbackReason: REPORT_FALLBACK_REASON.OFFLINE,
      latestUserText,
    });
  }

  if (!params.forceLive && isReportLiveCooldownActive(nowMs, cooldownState)) {
    const activeReason =
      getReportLiveCooldownReason(nowMs, cooldownState) ??
      REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE;
    return buildBuilderInternalRejection({
      currentSpec: params.currentSpec,
      fallbackReason: activeReason,
      latestUserText,
    });
  }

  const enrichedMessages = buildContextHandshakeMessages(
    params.messages,
    params.handshakeEntries ?? [],
    params.selectedTarget ?? null,
  );
  const { controller, didTimeout, cleanup } = createLinkedAbortController(
    timeoutMs,
    params.signal,
  );

  try {
    const response = await fetchResponse("/api/ai/reports/builder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: enrichedMessages,
        currentSpec: params.currentSpec,
        anchorCycleSlug: params.anchorCycleSlug,
        ...(params.groupId && params.groupId !== ALL_GROUPS_VALUE
          ? { groupId: params.groupId }
          : {}),
        ...(params.groups ? { groups: params.groups } : {}),
      }),
      signal: controller.signal,
    });

    const rawPayload = await parseJsonSafe<
      (Partial<AiBuilderChatResponse> & Partial<ApiErrorResponse>) | null
    >(response, null, "ai-report-builder");

    const errorCode =
      typeof rawPayload?.code === "string" ? rawPayload.code : undefined;
    const errorMessage =
      typeof rawPayload?.error === "string" ? rawPayload.error : undefined;

    if (
      response.status === 429 ||
      response.status === 401 ||
      response.status === 403 ||
      errorCode === "RATE_LIMIT_EXCEEDED"
    ) {
      return mapHardHttpError(
        response.status,
        errorCode,
        errorMessage,
        "AI Report Builder",
      );
    }

    if (
      FALLBACK_HTTP_STATUSES.has(response.status) ||
      errorCode === "AI_SERVICE_UNAVAILABLE"
    ) {
      recordReportCooldown(
        cooldownState,
        REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        nowFn(),
        cooldownMs,
      );
      return buildBuilderInternalRejection({
        currentSpec: params.currentSpec,
        fallbackReason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        latestUserText,
      });
    }

    if (!response.ok) {
      return mapHardHttpError(
        response.status,
        errorCode,
        errorMessage,
        "AI Report Builder",
      );
    }

    if (!rawPayload?.data || typeof rawPayload.data !== "object") {
      recordReportCooldown(
        cooldownState,
        REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        nowFn(),
        cooldownMs,
      );
      return buildBuilderInternalRejection({
        currentSpec: params.currentSpec,
        fallbackReason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        latestUserText,
      });
    }

    resetReportLiveCooldown(cooldownState);
    const catalogSpec = toSpecRequestFromDataSpec(
      rawPayload.data.spec,
      params.currentSpec,
    );
    const optionCatalog = buildDeterministicOptionCatalog(catalogSpec);

    return {
      ok: true,
      responseSource: REPORT_RESPONSE_SOURCE.GEMINI,
      fallbackReason: null,
      data: rawPayload.data,
      optionCatalog,
      meta: rawPayload.meta,
    };
  } catch (err) {
    if (params.signal?.aborted && !didTimeout()) {
      throw err;
    }
    const isAbort =
      didTimeout() || (err instanceof Error && err.name === "AbortError");
    const reason = isAbort
      ? REPORT_FALLBACK_REASON.TIMEOUT
      : REPORT_FALLBACK_REASON.NETWORK_ERROR;
    recordReportCooldown(cooldownState, reason, nowFn(), cooldownMs);
    return buildBuilderInternalRejection({
      currentSpec: params.currentSpec,
      fallbackReason: reason,
      latestUserText,
    });
  } finally {
    cleanup();
  }
}

async function executeDeterministicQuickSpec(params: {
  spec: ReportSpecRequest;
  groupId?: string | null;
  cycleSlug?: string;
  groups?: AiQuickChatRequest["groups"];
  isOnline: () => boolean;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; payload: ReportExecutionResponse }
  | { ok: false; error: ReportClientErrorResult }
> {
  const effectiveCycleSlug = params.cycleSlug || "";
  if (isReportClientOffline(params.isOnline)) {
    return {
      ok: false,
      error: {
        ok: false,
        status: 0,
        tone: "warning",
        title: "Unable to run Quick Report Chat",
        description:
          "You appear to be offline. Reconnect to the internet to load live report data.",
      },
    };
  }

  const hasSpecificGroup =
    Boolean(params.groupId) && params.groupId !== ALL_GROUPS_VALUE;
  const { controller, didTimeout, cleanup } = createLinkedAbortController(
    params.timeoutMs,
    params.signal,
  );

  try {
    const response = await fetchResponse("/api/reports/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spec: params.spec,
        ...(hasSpecificGroup
          ? { groupId: params.groupId }
          : params.groups && params.groups.length > 0
            ? { groupIds: params.groups.map((g) => g.id) }
            : {}),
        ...(effectiveCycleSlug ? { cycleSlug: effectiveCycleSlug } : {}),
        page: 1,
        pageSize: 10,
        export: false,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const errorPayload = await parseJsonSafe<Partial<ApiErrorResponse> | null>(
        response,
        null,
        "reports-execute-quick-error",
      );
      return {
        ok: false,
        error: mapHardHttpError(
          response.status,
          typeof errorPayload?.code === "string"
            ? errorPayload.code
            : undefined,
          typeof errorPayload?.error === "string"
            ? errorPayload.error
            : undefined,
          "Quick Report Chat",
        ),
      };
    }
    const payload = await parseJsonSafe<ReportExecutionResponse | null>(
      response,
      null,
      "reports-execute-quick",
    );
    if (!payload?.data) {
      return {
        ok: false,
        error: {
          ok: false,
          status: 500,
          tone: "error",
          title: "Unable to run Quick Report Chat",
          description:
            "Received an invalid response while loading live report data. Please try again.",
        },
      };
    }
    return { ok: true, payload };
  } catch (err) {
    if (params.signal?.aborted && !didTimeout()) {
      throw err;
    }
    const timedOut =
      didTimeout() || (err instanceof Error && err.name === "AbortError");
    return {
      ok: false,
      error: {
        ok: false,
        status: timedOut ? 504 : 500,
        tone: "error",
        title: timedOut
          ? "Request timed out"
          : "Unable to run Quick Report Chat",
        description: timedOut
          ? "Loading live report data took too long. Please try again."
          : "Something went wrong while loading live report data. Please try again.",
      },
    };
  } finally {
    cleanup();
  }
}

export async function sendQuickReportChatMessage(
  params: SendQuickReportChatMessageParams,
): Promise<QuickReportChatClientResult> {
  const nowFn = params.now ?? Date.now;
  const nowMs = nowFn();
  const timeoutMs = params.timeoutMs ?? REPORT_CLIENT_LIMITS.CLIENT_TIMEOUT_MS;
  const cooldownMs =
    params.cooldownMs ?? REPORT_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS;
  const cooldownState = params.cooldownState ?? quickChatCooldownState;
  const latestUserText = getLatestUserMessage(params.messages);
  const currentSpec = params.currentSpec ?? createDefaultQuickSpec();
  const effectiveCycleSlug = params.anchorCycleSlug ?? "";

  if (!params.forceLive) {
    const internalTurn = evaluateInternalReportTurn({
      message: latestUserText,
      currentSpec,
      anchorCycleSlug: effectiveCycleSlug,
      availablePayers: params.availablePayers,
      selectedTarget: params.selectedTarget ?? null,
      pendingAction: params.pendingAction ?? null,
      mode: "QUICK_CHAT",
    });

    if (
      internalTurn.outcome === "HANDLED" ||
      internalTurn.outcome === "UNSUPPORTED" ||
      internalTurn.outcome === "CLARIFY"
    ) {
      const nextSpec = internalTurn.spec ?? currentSpec;
      let execution: ReportExecutionResponse | null = null;
      if (internalTurn.outcome === "HANDLED") {
        const execResult = await executeDeterministicQuickSpec({
          spec: nextSpec,
          groupId: params.activeGroupId,
          cycleSlug: effectiveCycleSlug,
          groups: params.groups,
          isOnline: () => !isReportClientOffline(params.isOnline),
          timeoutMs,
          signal: params.signal,
        });
        if (!execResult.ok) {
          return execResult.error;
        }
        execution = execResult.payload;
      }
      const emptyPreview = execution?.data ?? buildEmptyPreview();
      const assistantMessage =
        internalTurn.outcome === "HANDLED" && execution
          ? formatQuickReportSummary({
              rows: execution.data.rows,
              totalCount:
                execution.meta?.totalCount ?? execution.data.rows.length,
              cycleSlug: execution.meta?.cycleSlug || effectiveCycleSlug,
              timeWindow: nextSpec.timeWindow,
              entities: execution.data.entities,
              groupBy: nextSpec.groupBy,
              filterCategories: nextSpec.filters?.categories,
              sortField: nextSpec.sort.field,
              sortDirection: nextSpec.sort.direction,
            })
          : internalTurn.assistantMessage;

      const data: AiQuickChatDataResource = {
        status: toAiChatStatus(internalTurn.outcome),
        assistantMessage,
        suggestedName: internalTurn.suggestedName,
        suggestedDescription: internalTurn.suggestedDescription,
        spec: internalTurn.outcome === "HANDLED" ? toDataSpec(nextSpec) : null,
        scopeOverride: null,
        resolvedEntities: [],
        clarificationCandidates: internalTurn.clarificationCandidates,
        columns: emptyPreview.columns,
        rows: emptyPreview.rows,
        filters: emptyPreview.filters,
        entities: emptyPreview.entities,
      };

      return {
        ok: true,
        responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
        fallbackReason: null,
        data,
        optionCatalog: internalTurn.optionCatalog,
        changeSummary: internalTurn.changeSummary,
        ...(internalTurn.quickChips?.length
          ? { quickChips: internalTurn.quickChips }
          : {}),
        meta: execution?.meta
          ? {
              isMock: execution.meta.isMock,
              truncated: execution.meta.truncated,
              totalCount: execution.meta.totalCount,
              limit: execution.meta.limit,
              groupId:
                params.activeGroupId &&
                params.activeGroupId !== ALL_GROUPS_VALUE
                  ? params.activeGroupId
                  : undefined,
              cycleSlug: execution.meta.cycleSlug,
              lastSyncedAt: execution.meta.lastSyncedAt,
            }
          : undefined,
      };
    }
  }

  if (isReportClientOffline(params.isOnline)) {
    recordReportCooldown(
      cooldownState,
      REPORT_FALLBACK_REASON.OFFLINE,
      nowMs,
      cooldownMs,
    );
    return buildQuickInternalRejection({
      currentSpec,
      fallbackReason: REPORT_FALLBACK_REASON.OFFLINE,
      latestUserText,
    });
  }

  if (!params.forceLive && isReportLiveCooldownActive(nowMs, cooldownState)) {
    const activeReason =
      getReportLiveCooldownReason(nowMs, cooldownState) ??
      REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE;
    return buildQuickInternalRejection({
      currentSpec,
      fallbackReason: activeReason,
      latestUserText,
    });
  }

  const enrichedMessages = buildContextHandshakeMessages(
    params.messages,
    params.handshakeEntries ?? [],
    params.selectedTarget ?? null,
  );
  const { controller, didTimeout, cleanup } = createLinkedAbortController(
    timeoutMs,
    params.signal,
  );

  try {
    const response = await fetchResponse("/api/ai/reports/quick-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: enrichedMessages,
        activeGroupId:
          params.activeGroupId && params.activeGroupId !== ALL_GROUPS_VALUE
            ? params.activeGroupId
            : undefined,
        anchorCycleSlug: params.anchorCycleSlug || undefined,
        ...(params.groups ? { groups: params.groups } : {}),
      }),
      signal: controller.signal,
    });

    const rawPayload = await parseJsonSafe<
      (Partial<AiQuickChatResponse> & Partial<ApiErrorResponse>) | null
    >(response, null, "ai-quick-report-chat");

    const errorCode =
      typeof rawPayload?.code === "string" ? rawPayload.code : undefined;
    const errorMessage =
      typeof rawPayload?.error === "string" ? rawPayload.error : undefined;

    if (
      response.status === 429 ||
      response.status === 401 ||
      response.status === 403 ||
      errorCode === "RATE_LIMIT_EXCEEDED"
    ) {
      return mapHardHttpError(
        response.status,
        errorCode,
        errorMessage,
        "Quick Report Chat",
      );
    }

    if (
      FALLBACK_HTTP_STATUSES.has(response.status) ||
      errorCode === "AI_SERVICE_UNAVAILABLE"
    ) {
      recordReportCooldown(
        cooldownState,
        REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        nowFn(),
        cooldownMs,
      );
      return buildQuickInternalRejection({
        currentSpec,
        fallbackReason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        latestUserText,
      });
    }

    if (!response.ok) {
      return mapHardHttpError(
        response.status,
        errorCode,
        errorMessage,
        "Quick Report Chat",
      );
    }

    if (!rawPayload?.data || typeof rawPayload.data !== "object") {
      recordReportCooldown(
        cooldownState,
        REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        nowFn(),
        cooldownMs,
      );
      return buildQuickInternalRejection({
        currentSpec,
        fallbackReason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        latestUserText,
      });
    }

    resetReportLiveCooldown(cooldownState);
    const catalogSpec = toSpecRequestFromDataSpec(
      rawPayload.data.spec,
      currentSpec,
    );
    const optionCatalog = buildDeterministicOptionCatalog(catalogSpec);

    return {
      ok: true,
      responseSource: REPORT_RESPONSE_SOURCE.GEMINI,
      fallbackReason: null,
      data: rawPayload.data,
      optionCatalog,
      meta: rawPayload.meta,
    };
  } catch (err) {
    if (params.signal?.aborted && !didTimeout()) {
      throw err;
    }
    const isAbort =
      didTimeout() || (err instanceof Error && err.name === "AbortError");
    const reason = isAbort
      ? REPORT_FALLBACK_REASON.TIMEOUT
      : REPORT_FALLBACK_REASON.NETWORK_ERROR;
    recordReportCooldown(cooldownState, reason, nowFn(), cooldownMs);
    return buildQuickInternalRejection({
      currentSpec,
      fallbackReason: reason,
      latestUserText,
    });
  } finally {
    cleanup();
  }
}

function mapStatusReasonToFallbackReason(
  statusReason: AiReportStatusReason | undefined,
): AiReportFallbackReason {
  switch (statusReason) {
    case AI_REPORT_STATUS_REASON.MISSING_API_KEY:
    case AI_REPORT_STATUS_REASON.ALL_MODELS_COOLING_DOWN:
      return REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE;
    default:
      return REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE;
  }
}

export async function probeReportLiveAi(
  params: ProbeReportLiveAiParams = {},
): Promise<ReportProbeResult> {
  const nowFn = params.now ?? Date.now;
  const cooldownState = params.cooldownState ?? builderCooldownState;
  const timeoutMs = params.timeoutMs ?? REPORT_CLIENT_LIMITS.PROBE_TIMEOUT_MS;
  const cooldownMs =
    params.cooldownMs ?? REPORT_CLIENT_LIMITS.FALLBACK_COOLDOWN_MS;

  if (isReportClientOffline(params.isOnline)) {
    recordReportCooldown(
      cooldownState,
      REPORT_FALLBACK_REASON.OFFLINE,
      nowFn(),
      cooldownMs,
    );
    return { ok: false, reason: REPORT_FALLBACK_REASON.OFFLINE };
  }

  const { controller, didTimeout, cleanup } = createLinkedAbortController(
    timeoutMs,
    params.signal,
  );

  try {
    const response = await fetchResponse("/api/ai/reports/status", {
      method: "GET",
      signal: controller.signal,
    });
    const payload = await parseJsonSafe<Partial<AiReportStatusResponse> | null>(
      response,
      null,
      "ai-report-status",
    );

    if (response.ok && payload?.data?.liveAvailable === true) {
      resetReportLiveCooldown(cooldownState);
      return { ok: true };
    }

    const reason = mapStatusReasonToFallbackReason(payload?.data?.reason);
    recordReportCooldown(cooldownState, reason, nowFn(), cooldownMs);
    return { ok: false, reason };
  } catch (err) {
    if (params.signal?.aborted && !didTimeout()) {
      throw err;
    }
    const isAbort =
      didTimeout() || (err instanceof Error && err.name === "AbortError");
    const reason = isAbort
      ? REPORT_FALLBACK_REASON.TIMEOUT
      : REPORT_FALLBACK_REASON.NETWORK_ERROR;
    recordReportCooldown(cooldownState, reason, nowFn(), cooldownMs);
    return { ok: false, reason };
  } finally {
    cleanup();
  }
}
