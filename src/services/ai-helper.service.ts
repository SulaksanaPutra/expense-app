import type {
  HelperChatOutput,
  HelperEntityLookupOutput,
  HelperEntityLookupRequest,
  HelperGenerateReplyRequest,
} from "@/dto/ai-helper";
import type {
  LlmGenerateOutput,
  LlmMessageRequest,
  LlmToolDeclarationRequest,
} from "@/dto/service-internals";
import { complete, stream, type LlmProvider } from "@/lib/llm";
import { AiServiceUnavailableError } from "@/lib/errors";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
  HELPER_GEMINI_CONFIG,
  HELPER_GUIDED_FLOW_ACTION,
  HELPER_GUIDED_FLOW_ACTIONS,
  HELPER_INTENT_PATTERN_SOURCE,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_PROPOSAL_REJECT_REASON,
  HELPER_REGEX_FLAGS,
  HELPER_RESPONSE_KIND,
  HELPER_SECURITY_DIRECTIVE,
  LLM_PART_KIND,
  LLM_RESPONSE_FORMAT,
  LLM_ROLE,
  LLM_SCHEMA_TYPE,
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

const RESOLVE_ENTITIES_TOOL: LlmToolDeclarationRequest = {
  name: HELPER_GEMINI_CONFIG.TOOL_NAME,
  description: HELPER_GEMINI_CONFIG.TOOL_DESCRIPTION,
  parameters: {
    type: LLM_SCHEMA_TYPE.OBJECT,
    properties: {
      entityKind: {
        type: LLM_SCHEMA_TYPE.STRING,
        enum: Object.values(HELPER_ENTITY_KIND),
      },
      groupId: { type: LLM_SCHEMA_TYPE.STRING },
      search: { type: LLM_SCHEMA_TYPE.STRING },
    },
    required: [HELPER_GEMINI_CONFIG.ENTITY_KIND_FIELD],
  },
};

export const aiHelperService = {
  async generateReply(
    input: HelperGenerateReplyRequest,
    resolveEntities: (
      query: HelperEntityLookupRequest,
    ) => Promise<HelperEntityLookupOutput>,
    llmProvider: LlmProvider = { complete, stream },
  ): Promise<HelperChatOutput> {
    const parentSignal = input.signal;
    const throwIfClientAborted = (): void => {
      if (parentSignal?.aborted) {
        throw new AiServiceUnavailableError();
      }
    };
    throwIfClientAborted();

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

  const initialContents: LlmMessageRequest[] = [
    ...request.history.map((turn) => ({
      role:
        turn.role === HELPER_CHAT_ROLE.ASSISTANT
          ? LLM_ROLE.ASSISTANT
          : LLM_ROLE.USER,
      parts: [{ kind: LLM_PART_KIND.TEXT, text: turn.content }],
    })),
    {
      role: LLM_ROLE.USER,
      parts: [{ kind: LLM_PART_KIND.TEXT, text: request.message }],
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
    contents: LlmMessageRequest[],
    round: number,
  ): Promise<HelperChatOutput> => {
    throwIfClientAborted();
    if (round > HELPER_LIMITS.MAX_TOOL_ROUNDS) {
      return makeExplanation(HELPER_MESSAGES.TOOL_LOOP_LIMIT_FALLBACK);
    }

    const isFinalSynthesisTurn = round === HELPER_LIMITS.MAX_TOOL_ROUNDS;
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      throw new AiServiceUnavailableError();
    }

    const response: LlmGenerateOutput = await llmProvider.complete({
      systemInstruction: systemPrompt,
      messages: contents,
      ...(isFinalSynthesisTurn
        ? { responseFormat: LLM_RESPONSE_FORMAT.JSON }
        : { tools: [RESOLVE_ENTITIES_TOOL] }),
      temperature: HELPER_LIMITS.DEFAULT_TEMPERATURE,
      thinkingBudget: HELPER_LIMITS.DEFAULT_THINKING_BUDGET,
      timeoutMs: remainingMs,
      maxAttempts: HELPER_LIMITS.MAX_GEMINI_ATTEMPTS,
      ...(parentSignal ? { signal: parentSignal } : {}),
    });

    const functionCalls = response.toolCalls;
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
          ...(toolCall.thoughtSignature
            ? { thoughtSignature: toolCall.thoughtSignature }
            : {}),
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
            role: LLM_ROLE.ASSISTANT,
            parts: preparedCalls.map((call) => ({
              kind: LLM_PART_KIND.TOOL_CALL,
              name: call.name,
              args: call.args,
              ...(call.thoughtSignature
                ? { thoughtSignature: call.thoughtSignature }
                : {}),
            })),
          },
          {
            role: LLM_ROLE.USER,
            parts: lookupResults.map((lookupResult) => ({
              kind: LLM_PART_KIND.TOOL_RESULT,
              name: HELPER_GEMINI_CONFIG.TOOL_NAME,
              response: {
                entityKind: lookupResult.entityKind,
                items: lookupResult.items.slice(0, HELPER_LIMITS.ENTITY_LIMIT),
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

      const inspectedExpenseId =
        typeof handoffContext?.lastInspectedElement?.expenseId === "string" &&
        UUID_REGEX.test(handoffContext.lastInspectedElement.expenseId.trim())
          ? handoffContext.lastInspectedElement.expenseId.trim()
          : undefined;
      const inspectedGroupId =
        typeof handoffContext?.lastInspectedElement?.groupId === "string" &&
        UUID_REGEX.test(handoffContext.lastInspectedElement.groupId.trim())
          ? handoffContext.lastInspectedElement.groupId.trim()
          : undefined;

      const validation = validateHelperActionProposal({
        currentPageId: snapshot.pageId,
        actionType: structured.actionType,
        rawPayload: structured.payload,
        previewFields,
        activeGroupId: snapshot.activeGroupId,
        cycleSlug: snapshot.cycleSlug,
        inspectedExpenseId,
        inspectedGroupId,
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

      if (
        validation.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD &&
        structured.actionType === HELPER_ACTION_TYPE.UPDATE_EXPENSE &&
        inspectedExpenseId
      ) {
        return makeExplanation(
          HELPER_MESSAGES.INCOMPLETE_EDIT_EXPENSE_PROMPT,
          followUpChips,
          {
            action: HELPER_GUIDED_FLOW_ACTION.EDIT_EXPENSE,
            valuesJson: JSON.stringify({ expenseId: inspectedExpenseId }),
          },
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
  },
};
