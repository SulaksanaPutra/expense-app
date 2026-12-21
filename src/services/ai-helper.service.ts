import type {
  HelperChatOutput,
  HelperEntityLookupOutput,
  HelperEntityLookupRequest,
  HelperGenerateReplyRequest,
} from "@/dto/ai-helper";
import { AiServiceUnavailableError } from "@/lib/errors";
import {
  AI_SERVICE_ERROR_REASON,
  GROUP_STATUS,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
  HELPER_ERROR_REASON,
  HELPER_GEMINI_CONFIG,
  HELPER_HTTP_METHOD,
  HELPER_INTENT_PATTERN_SOURCE,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_PROPOSAL_REJECT_REASON,
  HELPER_REGEX_FLAGS,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
  type HelperEntityLookupKind,
  type HelperPageId,
} from "@/types";
import {
  HELPER_ACTION_REGISTRY,
  isAllowlistedHelperActionType,
} from "@/utils/ai-helper-action-registry";
import {
  HELPER_PAGE_REGISTRY,
  buildHelperRedirectProposal,
} from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";

const RETRYABLE_UPSTREAM_STATUSES = new Set([429, 500, 502, 503, 504]);
const RETRY_BASE_DELAYS_MS = [300, 800] as const;
const RETRY_JITTER_MS = 120;

function extractErrorCause(err: unknown): Record<string, unknown> | null {
  if (!(err instanceof Error)) {
    return err === undefined ? null : { message: String(err) };
  }
  const nestedCause = (err as Error & { cause?: unknown }).cause;
  const code =
    nestedCause &&
    typeof nestedCause === "object" &&
    HELPER_GEMINI_CONFIG.ERROR_CODE_FIELD in nestedCause &&
    typeof (nestedCause as { code?: unknown }).code === "string"
      ? (nestedCause as { code: string }).code
      : undefined;
  return {
    name: err.name,
    message: err.message,
    ...(code ? { code } : {}),
  };
}

function logAiHelperError(entry: Record<string, unknown>): void {
  console.error(
    JSON.stringify({
      event: HELPER_GEMINI_CONFIG.TELEMETRY_EVENT,
      ...entry,
    }),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateReply(
  input: HelperGenerateReplyRequest,
  resolveEntities: (
    query: HelperEntityLookupRequest,
  ) => Promise<HelperEntityLookupOutput>,
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<HelperChatOutput> {
  const startMs = Date.now();
  const deadlineMs = startMs + HELPER_LIMITS.TOTAL_DEADLINE_MS;
  const apiKey = process.env[HELPER_GEMINI_CONFIG.API_KEY_ENV]?.trim();
  if (!apiKey) {
    logAiHelperError({
      reason: HELPER_ERROR_REASON.MISSING_API_KEY,
      status: null,
      round: 0,
      durationMs: Date.now() - startMs,
      cause: null,
    });
    throw new AiServiceUnavailableError();
  }

  const model =
    process.env[HELPER_GEMINI_CONFIG.MODEL_ENV]?.trim() ||
    HELPER_GEMINI_CONFIG.DEFAULT_MODEL;
  const endpointUrl = `${HELPER_GEMINI_CONFIG.API_BASE}/${encodeURIComponent(model)}${HELPER_GEMINI_CONFIG.GENERATE_CONTENT_SUFFIX}`;
  const headers: Record<string, string> = {
    [HELPER_GEMINI_CONFIG.CONTENT_TYPE_HEADER]:
      HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON,
    [HELPER_GEMINI_CONFIG.API_KEY_HEADER]: apiKey,
  };

  const { request } = input;
  const snapshot = request.pageSnapshot;
  const pageEntry = HELPER_PAGE_REGISTRY[snapshot.pageId];
  const systemPrompt = [
    HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_INTRO,
    `${pageEntry.displayName} (${pageEntry.pageId}): ${pageEntry.purpose}`,
    pageEntry.allowlistedActionTypes.join(HELPER_GEMINI_CONFIG.LIST_SEPARATOR),
    JSON.stringify(snapshot),
    HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_RULES,
  ].join(HELPER_GEMINI_CONFIG.LINE_SEPARATOR);

  const initialContents: Array<{ role: string; parts: Array<object> }> = [
    ...request.history.map((turn) => ({
      role:
        turn.role === HELPER_CHAT_ROLE.ASSISTANT
          ? HELPER_GEMINI_CONFIG.ROLE_MODEL
          : HELPER_GEMINI_CONFIG.ROLE_USER,
      parts: [{ text: turn.content }],
    })),
    {
      role: HELPER_GEMINI_CONFIG.ROLE_USER,
      parts: [{ text: request.message }],
    },
  ];

  const fencePattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.JSON_FENCE,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  const entityKinds = new Set<string>(Object.values(HELPER_ENTITY_KIND));
  const pageIds = new Set<string>(Object.values(HELPER_PAGE_ID));

  const generationConfig: Record<string, unknown> = {
    temperature: HELPER_LIMITS.DEFAULT_TEMPERATURE,
    ...(model.startsWith(HELPER_GEMINI_CONFIG.THINKING_MODEL_PREFIX)
      ? { thinkingConfig: { thinkingBudget: 0 } }
      : {}),
  };

  const makeExplanation = (
    message: string,
    followUpChips: string[] = [...pageEntry.quickChips],
  ): HelperChatOutput => ({
    kind: HELPER_RESPONSE_KIND.EXPLANATION,
    message,
    capabilities: [...pageEntry.capabilities],
    followUpChips,
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal: null,
  });

  const makeRedirect = (
    message: string,
    followUpChips: string[],
    redirectProposal: NonNullable<HelperChatOutput["redirectProposal"]>,
  ): HelperChatOutput => ({
    kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
    message,
    capabilities: [...pageEntry.capabilities],
    followUpChips,
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal,
  });

  const runRound = async (
    contents: Array<{ role: string; parts: Array<object> }>,
    round: number,
  ): Promise<HelperChatOutput> => {
    if (round >= HELPER_LIMITS.MAX_TOOL_ROUNDS) {
      return makeExplanation(HELPER_MESSAGES.TOOL_LOOP_LIMIT_FALLBACK);
    }

    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      tools: [
        {
          functionDeclarations: [
            {
              name: HELPER_GEMINI_CONFIG.TOOL_NAME,
              description: HELPER_GEMINI_CONFIG.TOOL_DESCRIPTION,
              parameters: {
                type: HELPER_GEMINI_CONFIG.PARAM_TYPE_OBJECT,
                properties: {
                  entityKind: {
                    type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING,
                    enum: Object.values(HELPER_ENTITY_KIND),
                  },
                  groupId: { type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING },
                  search: { type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING },
                },
                required: [HELPER_GEMINI_CONFIG.ENTITY_KIND_FIELD],
              },
            },
          ],
        },
      ],
      generationConfig,
    });

    let response: Response | null = null;
    for (let attempt = 0; attempt <= RETRY_BASE_DELAYS_MS.length; attempt++) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        logAiHelperError({
          reason: HELPER_ERROR_REASON.DEADLINE_EXCEEDED,
          status: null,
          round,
          durationMs: Date.now() - startMs,
          cause: null,
        });
        throw new AiServiceUnavailableError({
          reason: AI_SERVICE_ERROR_REASON.TIMEOUT,
        });
      }

      const roundTimeout = Math.min(
        HELPER_LIMITS.GEMINI_TIMEOUT_MS,
        remainingMs,
      );
      const fetchInit: RequestInit = {
        method: HELPER_HTTP_METHOD.POST,
        headers,
        body: requestBody,
        signal: AbortSignal.timeout(roundTimeout),
      };

      try {
        response = fetcher
          ? await fetcher(endpointUrl, fetchInit)
          : await fetch(endpointUrl, fetchInit);
      } catch (err) {
        const canRetry = attempt < RETRY_BASE_DELAYS_MS.length;
        if (canRetry) {
          const jitter = Math.floor(Math.random() * RETRY_JITTER_MS);
          const delayMs = RETRY_BASE_DELAYS_MS[attempt] + jitter;
          if (deadlineMs - Date.now() > delayMs) {
            await sleep(delayMs);
            continue;
          }
        }
        logAiHelperError({
          reason: HELPER_ERROR_REASON.NETWORK_ERROR,
          status: null,
          round,
          durationMs: Date.now() - startMs,
          cause: extractErrorCause(err),
        });
        throw new AiServiceUnavailableError({
          cause: err instanceof Error ? err.name : String(err),
        });
      }

      if (response && response.ok) {
        break;
      }

      const status = response ? response.status : 0;
      const isRetryable =
        status === 0 || RETRYABLE_UPSTREAM_STATUSES.has(status);
      if (isRetryable && attempt < RETRY_BASE_DELAYS_MS.length) {
        const jitter = Math.floor(Math.random() * RETRY_JITTER_MS);
        const delayMs = RETRY_BASE_DELAYS_MS[attempt] + jitter;
        if (deadlineMs - Date.now() > delayMs) {
          await sleep(delayMs);
          continue;
        }
      }

      logAiHelperError({
        reason: isRetryable
          ? HELPER_ERROR_REASON.UPSTREAM_UNAVAILABLE
          : HELPER_ERROR_REASON.UPSTREAM_ERROR,
        status,
        round,
        durationMs: Date.now() - startMs,
        cause: null,
      });
      throw new AiServiceUnavailableError({
        upstreamStatus: status,
      });
    }

    if (!response || !response.ok) {
      const status = response ? response.status : 0;
      logAiHelperError({
        reason: HELPER_ERROR_REASON.UPSTREAM_UNAVAILABLE,
        status,
        round,
        durationMs: Date.now() - startMs,
        cause: null,
      });
      throw new AiServiceUnavailableError({
        upstreamStatus: status,
      });
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch (err) {
      logAiHelperError({
        reason: HELPER_ERROR_REASON.INVALID_JSON,
        status: response.status,
        round,
        durationMs: Date.now() - startMs,
        cause: extractErrorCause(err),
      });
      throw new AiServiceUnavailableError({
        cause: err instanceof Error ? err.name : String(err),
      });
    }

    const candidates =
      rawJson && typeof rawJson === "object"
        ? (rawJson as { candidates?: unknown }).candidates
        : undefined;
    if (!Array.isArray(candidates) || candidates.length === 0) {
      logAiHelperError({
        reason: HELPER_ERROR_REASON.EMPTY_CANDIDATES,
        status: response.status,
        round,
        durationMs: Date.now() - startMs,
        cause: null,
      });
      throw new AiServiceUnavailableError();
    }

    const firstCandidate = candidates[0] as { content?: { parts?: unknown } };
    const parts = Array.isArray(firstCandidate?.content?.parts)
      ? (firstCandidate.content.parts as Array<{
          text?: string;
          functionCall?: { name: string; args?: Record<string, unknown> };
        }>)
      : [];
    if (parts.length === 0) {
      logAiHelperError({
        reason: HELPER_ERROR_REASON.EMPTY_PARTS,
        status: response.status,
        round,
        durationMs: Date.now() - startMs,
        cause: null,
      });
      throw new AiServiceUnavailableError();
    }

    const toolPart = parts.find(
      (part) => part.functionCall?.name === HELPER_GEMINI_CONFIG.TOOL_NAME,
    );
    if (toolPart?.functionCall) {
      const args = toolPart.functionCall.args ?? {};
      const rawKind =
        typeof args.entityKind === "string"
          ? args.entityKind
          : HELPER_GEMINI_CONFIG.EMPTY_STRING;
      const entityKind: HelperEntityLookupKind = entityKinds.has(rawKind)
        ? (rawKind as HelperEntityLookupKind)
        : HELPER_ENTITY_KIND.GROUPS;
      const query: HelperEntityLookupRequest = {
        entityKind,
        ...(typeof args.groupId === "string" && args.groupId.trim().length > 0
          ? { groupId: args.groupId.trim() }
          : {}),
        ...(typeof args.search === "string" && args.search.trim().length > 0
          ? { search: args.search.trim() }
          : {}),
      };
      const lookupResult = await resolveEntities(query);
      return runRound(
        [
          ...contents,
          { role: HELPER_GEMINI_CONFIG.ROLE_MODEL, parts: [toolPart] },
          {
            role: HELPER_GEMINI_CONFIG.ROLE_USER,
            parts: [
              {
                functionResponse: {
                  name: HELPER_GEMINI_CONFIG.TOOL_NAME,
                  response: {
                    entityKind: lookupResult.entityKind,
                    items: lookupResult.items.slice(
                      0,
                      HELPER_LIMITS.ENTITY_LIMIT,
                    ),
                  },
                },
              },
            ],
          },
        ],
        round + 1,
      );
    }

    const text = parts
      .map((p) =>
        typeof p.text === "string" ? p.text : HELPER_GEMINI_CONFIG.EMPTY_STRING,
      )
      .join(HELPER_GEMINI_CONFIG.EMPTY_STRING)
      .trim();
    if (text.length === 0) {
      logAiHelperError({
        reason: HELPER_ERROR_REASON.EMPTY_TEXT,
        status: response.status,
        round,
        durationMs: Date.now() - startMs,
        cause: null,
      });
      throw new AiServiceUnavailableError();
    }

    const fenced = text.match(fencePattern);
    const jsonCandidate = fenced ? fenced[1].trim() : text;
    let structured: Record<string, unknown> | null = null;
    if (
      jsonCandidate.startsWith(HELPER_GEMINI_CONFIG.OPEN_BRACE) &&
      jsonCandidate.endsWith(HELPER_GEMINI_CONFIG.CLOSE_BRACE)
    ) {
      try {
        const parsedObj: unknown = JSON.parse(jsonCandidate);
        if (
          parsedObj &&
          typeof parsedObj === "object" &&
          !Array.isArray(parsedObj)
        ) {
          structured = parsedObj as Record<string, unknown>;
        }
      } catch (err) {
        if (!(err instanceof SyntaxError)) throw err;
      }
    }

    if (!structured) return makeExplanation(text);

    const replyMessage =
      typeof structured.message === "string" &&
      structured.message.trim().length > 0
        ? structured.message.trim()
        : HELPER_MESSAGES.DEFAULT_EXPLANATION;
    const rawChips = Array.isArray(structured.followUpChips)
      ? structured.followUpChips
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
          .slice(0, HELPER_LIMITS.MAX_FOLLOW_UP_CHIPS)
      : [];
    const followUpChips =
      rawChips.length > 0 ? rawChips : [...pageEntry.quickChips];

    if (
      structured.kind === HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL &&
      typeof structured.redirectPageId === "string" &&
      pageIds.has(structured.redirectPageId)
    ) {
      const targetPageId = structured.redirectPageId as HelperPageId;
      const reason =
        typeof structured.redirectReason === "string" &&
        structured.redirectReason.trim().length > 0
          ? structured.redirectReason.trim()
          : replyMessage;
      return makeRedirect(
        replyMessage,
        followUpChips,
        buildHelperRedirectProposal(targetPageId, reason, {
          activeGroupId: snapshot.activeGroupId,
          cycleSlug: snapshot.cycleSlug,
        }),
      );
    }

    if (
      structured.kind === HELPER_RESPONSE_KIND.ACTION_PROPOSAL &&
      typeof structured.actionType === "string"
    ) {
      if (isAllowlistedHelperActionType(structured.actionType)) {
        const entry = HELPER_ACTION_REGISTRY[structured.actionType];
        if (
          entry.requiresAdmin &&
          snapshot.currentUserRole === MEMBER_ROLE.MEMBER
        ) {
          return makeExplanation(
            HELPER_MESSAGES.ADMIN_ROLE_DECLINE,
            followUpChips,
          );
        }
        if (
          entry.blockedWhenArchived &&
          snapshot.activeGroupStatus === GROUP_STATUS.ARCHIVED
        ) {
          return makeExplanation(
            HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE,
            followUpChips,
          );
        }
        if (entry.blockedWhenLocked && snapshot.isCycleLocked) {
          const isExpenses = snapshot.pageId === HELPER_PAGE_ID.EXPENSES;
          return makeExplanation(
            isExpenses
              ? HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE
              : HELPER_MESSAGES.LOCKED_CYCLE_DECLINE,
            isExpenses
              ? [
                  HELPER_MESSAGES.LOCKED_CHIP_ADJUST,
                  HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN,
                ]
              : followUpChips,
          );
        }
      }

      const previewFields: Array<{ label: string; value: string }> =
        Array.isArray(structured.previewFields)
          ? structured.previewFields
              .filter(
                (item): item is { label: string; value: string } =>
                  Boolean(item) &&
                  typeof item === "object" &&
                  typeof (item as { label?: unknown }).label === "string" &&
                  typeof (item as { value?: unknown }).value === "string",
              )
              .map((item) => ({ label: item.label, value: item.value }))
          : [];

      const validation = validateHelperActionProposal({
        currentPageId: snapshot.pageId,
        actionType: structured.actionType,
        rawPayload: structured.payload,
        previewFields,
        activeGroupId: snapshot.activeGroupId,
        cycleSlug: snapshot.cycleSlug,
      });

      if (validation.ok) {
        const actionProposal: NonNullable<HelperChatOutput["actionProposal"]> =
          {
            actionType: validation.proposal.actionType,
            title: validation.proposal.title,
            targetMethod: validation.proposal.targetMethod,
            targetEndpoint: validation.proposal.targetEndpoint,
            confirmLabel: validation.proposal.confirmLabel,
            payloadJson: validation.proposal.payloadJson,
          };
        return {
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: replyMessage,
          capabilities: [...pageEntry.capabilities],
          followUpChips,
          actionProposal,
          actionPreviewFields: validation.proposal.previewFields,
          redirectProposal: null,
        };
      }

      if (validation.reason === HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE) {
        return makeRedirect(
          validation.redirectProposal.reason,
          followUpChips,
          validation.redirectProposal,
        );
      }

      return makeExplanation(
        validation.reason === HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE
          ? HELPER_MESSAGES.DANGER_ZONE_DECLINE
          : HELPER_MESSAGES.INVALID_PROPOSAL_DECLINE,
        followUpChips,
      );
    }

    return makeExplanation(replyMessage, followUpChips);
  };

  return runRound(initialContents, 0);
}

export const aiHelperService = {
  generateReply,
};
