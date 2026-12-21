import type {
  HelperChatOutput,
  HelperEntityLookupOutput,
  HelperEntityLookupRequest,
  HelperGenerateReplyRequest,
} from "@/dto/ai-helper";
import {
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

const GUIDED_FLOW_ACTION_ALLOWLIST = new Set<string>(HELPER_GUIDED_FLOW_ACTIONS);

async function generateReply(
  input: HelperGenerateReplyRequest,
  resolveEntities: (
    query: HelperEntityLookupRequest,
  ) => Promise<HelperEntityLookupOutput>,
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<HelperChatOutput> {
  const apiKey = process.env[HELPER_GEMINI_CONFIG.API_KEY_ENV]?.trim();
  if (!apiKey) throw new AiServiceUnavailableError();

  const headers: Record<string, string> = {
    [HELPER_GEMINI_CONFIG.CONTENT_TYPE_HEADER]:
      HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON,
    [HELPER_GEMINI_CONFIG.API_KEY_HEADER]: apiKey,
  };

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
      generationConfig: { temperature: HELPER_LIMITS.DEFAULT_TEMPERATURE },
    });

    const candidateModels = selectModelOrder();
    let response: Response | undefined;
    for (let i = 0; i < candidateModels.length; i++) {
      const candidateModel = candidateModels[i];
      if (!candidateModel) continue;
      const endpointUrl = `${HELPER_GEMINI_CONFIG.API_BASE}/${encodeURIComponent(candidateModel)}${HELPER_GEMINI_CONFIG.GENERATE_CONTENT_SUFFIX}`;
      const fetchInit: RequestInit = {
        method: HELPER_HTTP_METHOD.POST,
        headers,
        body: requestBody,
        signal: AbortSignal.timeout(HELPER_LIMITS.GEMINI_TIMEOUT_MS),
      };
      try {
        response = fetcher
          ? await fetcher(endpointUrl, fetchInit)
          : await fetch(endpointUrl, fetchInit);
      } catch (err) {
        throw new AiServiceUnavailableError({
          cause: err instanceof Error ? err.name : String(err),
        });
      }

      if (response && isRetryableGeminiStatus(response.status)) {
        markModelCooldown(candidateModel);
        if (i < candidateModels.length - 1) continue;
      }
      break;
    }

    if (!response || !response.ok) {
      throw new AiServiceUnavailableError({
        upstreamStatus: response ? response.status : 0,
      });
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch (err) {
      throw new AiServiceUnavailableError({
        cause: err instanceof Error ? err.name : String(err),
      });
    }

    const candidates =
      rawJson && typeof rawJson === "object"
        ? (rawJson as { candidates?: unknown }).candidates
        : undefined;
    if (!Array.isArray(candidates) || candidates.length === 0)
      throw new AiServiceUnavailableError();

    const firstCandidate = candidates[0] as { content?: { parts?: unknown } };
    const parts = Array.isArray(firstCandidate?.content?.parts)
      ? (firstCandidate.content.parts as Array<{
          text?: string;
          functionCall?: { name: string; args?: Record<string, unknown> };
        }>)
      : [];
    if (parts.length === 0) throw new AiServiceUnavailableError();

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
          } else if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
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

export const aiHelperService = {
  generateReply,
};
