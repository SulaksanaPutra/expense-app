import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
} from "@google/genai";
import type {
  HelperChatOutput,
  HelperEntityLookupOutput,
  HelperEntityLookupRequest,
  HelperGenerateReplyRequest,
} from "@/dto/ai-helper";
import {
  createAttemptSignal,
  isModelInCooldown,
  isRetryableGeminiStatus,
  markModelCooldown,
  selectModelOrder,
} from "@/lib/api/gemini-model-router";
import { AiServiceUnavailableError } from "@/lib/errors";
import {
  GROUP_STATUS,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
  HELPER_GEMINI_CONFIG,
  HELPER_GUIDED_FLOW_ACTIONS,
  HELPER_INTENT_PATTERN_SOURCE,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_PROPOSAL_REJECT_REASON,
  HELPER_REGEX_FLAGS,
  HELPER_RESPONSE_KIND,
  HELPER_SECURITY_DIRECTIVE,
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

const GUIDED_FLOW_ACTION_ALLOWLIST = new Set<string>(
  HELPER_GUIDED_FLOW_ACTIONS,
);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TOOL_SEARCH_LENGTH = 200;

const RESOLVE_ENTITIES_TOOL: FunctionDeclaration = {
  name: HELPER_GEMINI_CONFIG.TOOL_NAME,
  description: HELPER_GEMINI_CONFIG.TOOL_DESCRIPTION,
  parameters: {
    type: Type.OBJECT,
    properties: {
      entityKind: {
        type: Type.STRING,
        enum: Object.values(HELPER_ENTITY_KIND),
      },
      groupId: { type: Type.STRING },
      search: { type: Type.STRING },
    },
    required: [HELPER_GEMINI_CONFIG.ENTITY_KIND_FIELD],
  },
};

async function generateReply(
  input: HelperGenerateReplyRequest,
  resolveEntities: (
    query: HelperEntityLookupRequest,
  ) => Promise<HelperEntityLookupOutput>,
): Promise<HelperChatOutput> {
  const parentSignal = input.signal;
  const throwIfClientAborted = (): void => {
    if (parentSignal?.aborted) {
      throw new AiServiceUnavailableError({
        cause: parentSignal.reason ?? "AbortError",
      });
    }
  };
  throwIfClientAborted();

  const apiKey = process.env[HELPER_GEMINI_CONFIG.API_KEY_ENV]?.trim();
  if (!apiKey) throw new AiServiceUnavailableError();

  const client = new GoogleGenAI({ apiKey });
  const deadlineMs = Date.now() + HELPER_LIMITS.TOTAL_DEADLINE_MS;
  const { request } = input;
  const snapshot = request.pageSnapshot;
  const pageEntry = HELPER_PAGE_REGISTRY[snapshot.pageId];
  const handoffContext = request.handoffContext;
  const hasHandoffContext = Boolean(
    handoffContext &&
    (handoffContext.lastInspectedElement ||
      handoffContext.activeProposal ||
      (typeof handoffContext.lastDeterministicSummary === "string" &&
        handoffContext.lastDeterministicSummary.trim().length > 0)),
  );
  const systemPrompt = [
    HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_INTRO,
    HELPER_SECURITY_DIRECTIVE,
    `${pageEntry.displayName} (${pageEntry.pageId}): ${pageEntry.purpose}`,
    pageEntry.allowlistedActionTypes.join(HELPER_GEMINI_CONFIG.LIST_SEPARATOR),
    JSON.stringify(snapshot),
    ...(hasHandoffContext
      ? [
          `${HELPER_GEMINI_CONFIG.HANDOFF_CONTEXT_PREFIX}${JSON.stringify(handoffContext)}`,
        ]
      : []),
    HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_RULES,
  ].join(HELPER_GEMINI_CONFIG.LINE_SEPARATOR);

  const initialContents: Content[] = [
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

  const makeExplanation = (
    message: string,
    followUpChips: string[] = [...pageEntry.quickChips],
    guidedFormHandoff: { action: string; valuesJson: string } | null = null,
  ): HelperChatOutput => ({
    kind: HELPER_RESPONSE_KIND.EXPLANATION,
    message,
    capabilities: [...pageEntry.capabilities],
    followUpChips,
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal: null,
    guidedFormHandoff,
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
    guidedFormHandoff: null,
  });

  const runRound = async (
    contents: Content[],
    round: number,
  ): Promise<HelperChatOutput> => {
    throwIfClientAborted();
    if (round > HELPER_LIMITS.MAX_TOOL_ROUNDS) {
      return makeExplanation(HELPER_MESSAGES.TOOL_LOOP_LIMIT_FALLBACK);
    }

    const isFinalSynthesisTurn = round === HELPER_LIMITS.MAX_TOOL_ROUNDS;

    const candidateModels = selectModelOrder().filter(
      (model) => !isModelInCooldown(model),
    );
    if (candidateModels.length === 0) {
      throw new AiServiceUnavailableError();
    }

    const totalAttempts = Math.min(
      candidateModels.length,
      HELPER_LIMITS.MAX_GEMINI_ATTEMPTS,
    );
    const cooledDownThisRound = new Set<string>();
    let response:
      Awaited<ReturnType<typeof client.models.generateContent>> | undefined;
    let lastErrorName: string = HELPER_GEMINI_CONFIG.EMPTY_STRING;
    let lastStatus = 0;

    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      throwIfClientAborted();
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        throw new AiServiceUnavailableError({
          cause: lastErrorName || undefined,
        });
      }

      const candidateModel = candidateModels[attempt];
      if (!candidateModel || cooledDownThisRound.has(candidateModel)) continue;

      const thinkingConfig = candidateModel.startsWith(
        HELPER_GEMINI_CONFIG.THINKING_MODEL_PREFIX,
      )
        ? {
            thinkingBudget: HELPER_LIMITS.DEFAULT_THINKING_BUDGET,
          }
        : undefined;

      const attemptTimeoutMs = Math.min(
        HELPER_LIMITS.GEMINI_TIMEOUT_MS,
        remainingMs,
      );
      const attemptSignal = createAttemptSignal(attemptTimeoutMs, parentSignal);

      try {
        response = await client.models.generateContent({
          model: candidateModel,
          contents,
          config: {
            systemInstruction: systemPrompt,
            ...(isFinalSynthesisTurn
              ? { responseMimeType: HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON }
              : { tools: [{ functionDeclarations: [RESOLVE_ENTITIES_TOOL] }] }),
            temperature: HELPER_LIMITS.DEFAULT_TEMPERATURE,
            ...(thinkingConfig ? { thinkingConfig } : {}),
            abortSignal: attemptSignal,
          },
        });
        lastErrorName = HELPER_GEMINI_CONFIG.EMPTY_STRING;
        lastStatus = 0;
        break;
      } catch (err) {
        response = undefined;
        if (parentSignal?.aborted) {
          throw new AiServiceUnavailableError({
            cause:
              parentSignal.reason ??
              (err instanceof Error ? err.name : String(err)),
          });
        }
        const errRecord =
          err && typeof err === "object"
            ? (err as { status?: unknown; code?: unknown })
            : null;
        const status =
          errRecord &&
          typeof errRecord.status === "number" &&
          Number.isFinite(errRecord.status)
            ? errRecord.status
            : errRecord &&
                typeof errRecord.code === "number" &&
                Number.isFinite(errRecord.code)
              ? errRecord.code
              : 0;
        lastStatus = status;
        lastErrorName = err instanceof Error ? err.name : String(err);

        const isRouterRetryable = status > 0 && isRetryableGeminiStatus(status);
        const isTransientStatus =
          isRouterRetryable || status >= HELPER_LIMITS.HTTP_SERVER_ERROR_MIN;

        if (isRouterRetryable) {
          markModelCooldown(candidateModel);
          cooledDownThisRound.add(candidateModel);
        }

        console.error({
          event: HELPER_GEMINI_CONFIG.LOG_FAILURE_EVENT,
          round,
          attempt: attempt + 1,
          model: candidateModel,
          status,
          errorName:
            status > 0 ? HELPER_GEMINI_CONFIG.EMPTY_STRING : lastErrorName,
          remainingMs: Math.max(0, deadlineMs - Date.now()),
        });

        if (status > 0) {
          if (!isTransientStatus || attempt >= totalAttempts - 1) {
            throw new AiServiceUnavailableError({
              upstreamStatus: status,
            });
          }
          if (isRouterRetryable && attempt + 1 < candidateModels.length) {
            continue;
          }
        } else if (attempt >= totalAttempts - 1) {
          throw new AiServiceUnavailableError({ cause: lastErrorName });
        }

        const delayMs =
          HELPER_LIMITS.RETRY_BASE_DELAY_MS +
          Math.floor(Math.random() * HELPER_LIMITS.RETRY_JITTER_MS);
        const postRemainingMs = deadlineMs - Date.now();
        if (postRemainingMs <= delayMs) {
          throw new AiServiceUnavailableError(
            status > 0 ? { upstreamStatus: status } : { cause: lastErrorName },
          );
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    if (!response) {
      throw new AiServiceUnavailableError({
        upstreamStatus: lastStatus,
        ...(lastErrorName ? { cause: lastErrorName } : {}),
      });
    }

    const functionCalls = response.functionCalls ?? [];
    const validToolCalls = functionCalls
      .filter((call) => call.name === HELPER_GEMINI_CONFIG.TOOL_NAME)
      .slice(0, HELPER_LIMITS.MAX_TOOL_CALLS_PER_ROUND);
    if (validToolCalls.length > 0) {
      const preparedCalls = validToolCalls.map((toolCall) => {
        const args = (toolCall.args ?? {}) as Record<string, unknown>;
        const rawKind =
          typeof args.entityKind === "string"
            ? args.entityKind
            : HELPER_GEMINI_CONFIG.EMPTY_STRING;
        const entityKind: HelperEntityLookupKind = entityKinds.has(rawKind)
          ? (rawKind as HelperEntityLookupKind)
          : HELPER_ENTITY_KIND.GROUPS;
        const trimmedGroupId =
          typeof args.groupId === "string" ? args.groupId.trim() : "";
        const validGroupId =
          trimmedGroupId.length > 0 && UUID_REGEX.test(trimmedGroupId)
            ? trimmedGroupId
            : undefined;
        const trimmedSearch =
          typeof args.search === "string"
            ? args.search.trim().slice(0, MAX_TOOL_SEARCH_LENGTH)
            : "";
        const query: HelperEntityLookupRequest = {
          entityKind,
          ...(validGroupId ? { groupId: validGroupId } : {}),
          ...(trimmedSearch.length > 0 ? { search: trimmedSearch } : {}),
        };
        return {
          name: HELPER_GEMINI_CONFIG.TOOL_NAME,
          args,
          query,
        };
      });

      const lookupResults = await Promise.all(
        preparedCalls.map((call) => resolveEntities(call.query)),
      );

      return runRound(
        [
          ...contents,
          {
            role: HELPER_GEMINI_CONFIG.ROLE_MODEL,
            parts: preparedCalls.map((call) => ({
              functionCall: { name: call.name, args: call.args },
            })),
          },
          {
            role: HELPER_GEMINI_CONFIG.ROLE_USER,
            parts: lookupResults.map((lookupResult) => ({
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
            })),
          },
        ],
        round + 1,
      );
    }

    const text = (
      typeof response.text === "string"
        ? response.text
        : HELPER_GEMINI_CONFIG.EMPTY_STRING
    ).trim();
    if (text.length === 0) throw new AiServiceUnavailableError();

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

    if (!structured) {
      if (jsonCandidate.startsWith(HELPER_GEMINI_CONFIG.OPEN_BRACE)) {
        return makeExplanation(HELPER_MESSAGES.DEFAULT_EXPLANATION);
      }
      return makeExplanation(text);
    }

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
          guidedFormHandoff: null,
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

    let guidedFormHandoff: { action: string; valuesJson: string } | null = null;
    const rawHandoff = structured.guidedFormHandoff;
    if (
      rawHandoff &&
      typeof rawHandoff === "object" &&
      !Array.isArray(rawHandoff)
    ) {
      const candidate = rawHandoff as { action?: unknown; values?: unknown };
      if (
        typeof candidate.action === "string" &&
        GUIDED_FLOW_ACTION_ALLOWLIST.has(candidate.action) &&
        candidate.values &&
        typeof candidate.values === "object" &&
        !Array.isArray(candidate.values)
      ) {
        const sanitizedValues: Record<string, string> = {};
        for (const [rawKey, rawValue] of Object.entries(
          candidate.values as Record<string, unknown>,
        )) {
          if (
            Object.keys(sanitizedValues).length >=
            HELPER_LIMITS.MAX_HANDOFF_FORM_VALUES
          ) {
            break;
          }

          const key = rawKey.trim();
          if (key.length === 0) {
            continue;
          }

          let coerced: string | null = null;
          if (typeof rawValue === "string") {
            coerced = rawValue.trim();
          } else if (
            typeof rawValue === "number" &&
            Number.isFinite(rawValue)
          ) {
            coerced = String(rawValue);
          } else if (typeof rawValue === "boolean") {
            coerced = String(rawValue);
          }

          if (coerced === null || coerced.length === 0) {
            continue;
          }

          sanitizedValues[key] = coerced.slice(
            0,
            HELPER_LIMITS.MAX_HANDOFF_TEXT_LENGTH,
          );
        }

        if (Object.keys(sanitizedValues).length > 0) {
          guidedFormHandoff = {
            action: candidate.action,
            valuesJson: JSON.stringify(sanitizedValues),
          };
        }
      }
    }

    return makeExplanation(replyMessage, followUpChips, guidedFormHandoff);
  };

  return runRound(initialContents, 0);
}

export const aiHelperGemini = {
  generateReply,
};
