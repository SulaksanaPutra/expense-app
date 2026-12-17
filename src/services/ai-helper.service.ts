import type {
  HelperChatOutput,
  HelperEntityLookupOutput,
  HelperEntityLookupRequest,
  HelperGenerateReplyRequest,
} from "@/dto/ai-helper";
import { AiServiceUnavailableError } from "@/lib/errors";
import { sessionService } from "@/services/session.service";
import {
  COMMON_DB_SELECT,
  EXPENSE_TABLE,
  GROUP_STATUS,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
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
  USERS_COLUMN,
  USERS_TABLE,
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
import { ALL_GROUPS_VALUE, isValidCycleSlug } from "@/utils/cycles";

async function resolveEntityLookup(
  query: HelperEntityLookupRequest,
  context: {
    userId: string;
    activeGroupId: string | null;
    cycleSlug: string | null;
  },
): Promise<HelperEntityLookupOutput> {
  const supabase = await sessionService.getClient();

  if (query.entityKind === HELPER_ENTITY_KIND.GROUPS) {
    const groups = await supabase
      .from("groups")
      .select("*")
      .order("created_at", { ascending: true })
      .limit(HELPER_LIMITS.ENTITY_LIMIT);
    return {
      entityKind: query.entityKind,
      items: groups.slice(0, HELPER_LIMITS.ENTITY_LIMIT).map((group) => ({
        id: group.id,
        label: group.name,
        detail: group.status,
      })),
    };
  }

  if (query.entityKind === HELPER_ENTITY_KIND.MEMBERS) {
    const targetGroupId = query.groupId ?? context.activeGroupId;
    if (!targetGroupId) return { entityKind: query.entityKind, items: [] };
    const members = await supabase
      .from("group_members")
      .select("*")
      .eq("group_id", targetGroupId)
      .order("joined_at", { ascending: true })
      .limit(HELPER_LIMITS.ENTITY_LIMIT);
    const limited = members.slice(0, HELPER_LIMITS.ENTITY_LIMIT);
    const uniqueUserIds = Array.from(
      new Set(limited.map((member) => member.user_id)),
    );
    const users =
      uniqueUserIds.length > 0
        ? await supabase
            .from(USERS_TABLE.USERS)
            .select(COMMON_DB_SELECT.ALL)
            .in(USERS_COLUMN.ID, uniqueUserIds)
        : [];
    const userById = new Map(users.map((user) => [user.id, user]));
    return {
      entityKind: query.entityKind,
      items: limited.map((member) => {
        const profile = userById.get(member.user_id);
        const fullName = profile?.full_name?.trim() ?? "";
        const email = profile?.email?.trim() ?? "";
        const label =
          fullName.length > 0
            ? fullName
            : email.length > 0
              ? email
              : member.user_id;
        return {
          id: member.user_id,
          label,
          detail: member.role,
        };
      }),
    };
  }

  if (query.entityKind === HELPER_ENTITY_KIND.EXPENSES) {
    let expensesQuery = supabase
      .from(EXPENSE_TABLE.EXPENSES)
      .select("*")
      .is("deleted_at", null);

    const requestedGroupId = (query.groupId ?? context.activeGroupId)?.trim();
    if (requestedGroupId && requestedGroupId !== ALL_GROUPS_VALUE) {
      expensesQuery = expensesQuery.eq("group_id", requestedGroupId);
    }

    const searchQuery = query.search?.trim();
    if (searchQuery) {
      expensesQuery = expensesQuery.ilike("description", `%${searchQuery}%`);
    }

    const expenses = await expensesQuery
      .order("expense_date", { ascending: false })
      .limit(HELPER_LIMITS.ENTITY_LIMIT);

    return {
      entityKind: query.entityKind,
      items: expenses
        .slice(0, HELPER_LIMITS.ENTITY_LIMIT)
        .map((expense) => ({
          id: expense.id,
          label: expense.description,
          detail: String(expense.amount_cents),
        })),
    };
  }

  if (query.entityKind === HELPER_ENTITY_KIND.SETTLEMENTS) {
    const targetGroupId = query.groupId ?? context.activeGroupId;
    if (!targetGroupId) return { entityKind: query.entityKind, items: [] };
    let settlementsQuery = supabase
      .from("settlements")
      .select("*")
      .eq("group_id", targetGroupId)
      .order("settled_at", { ascending: false });

    if (context.cycleSlug && isValidCycleSlug(context.cycleSlug)) {
      const [yearStr, monthStr] = context.cycleSlug.split("-");
      const year = Number.parseInt(yearStr, 10);
      const monthIdx = Number.parseInt(monthStr, 10) - 1;
      const startIso = new Date(
        Date.UTC(year, monthIdx, 1, 0, 0, 0, 0),
      ).toISOString();
      const endIso = new Date(
        Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0),
      ).toISOString();
      settlementsQuery = settlementsQuery
        .gte("settled_at", startIso)
        .lt("settled_at", endIso);
    }

    const settlements = await settlementsQuery.limit(
      HELPER_LIMITS.ENTITY_LIMIT,
    );
    return {
      entityKind: query.entityKind,
      items: settlements
        .slice(0, HELPER_LIMITS.ENTITY_LIMIT)
        .map((settlement) => ({
          id: settlement.id,
          label: settlement.status,
          detail: String(settlement.amount_cents),
        })),
    };
  }

  const handles = await supabase
    .from("settlement_handles")
    .select("*")
    .eq("user_id", context.userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(HELPER_LIMITS.ENTITY_LIMIT);
  return {
    entityKind: query.entityKind,
    items: handles.slice(0, HELPER_LIMITS.ENTITY_LIMIT).map((handle) => ({
      id: handle.id,
      label: handle.handle,
      detail: handle.provider,
    })),
  };
}

async function generateReply(
  input: HelperGenerateReplyRequest,
  resolveEntities: (
    query: HelperEntityLookupRequest,
  ) => Promise<HelperEntityLookupOutput>,
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<HelperChatOutput> {
  const apiKey = process.env[HELPER_GEMINI_CONFIG.API_KEY_ENV]?.trim();
  if (!apiKey) throw new AiServiceUnavailableError();

  const model = process.env[HELPER_GEMINI_CONFIG.MODEL_ENV]?.trim() || HELPER_GEMINI_CONFIG.DEFAULT_MODEL;
  const endpointUrl = `${HELPER_GEMINI_CONFIG.API_BASE}/${encodeURIComponent(model)}${HELPER_GEMINI_CONFIG.GENERATE_CONTENT_SUFFIX}`;
  const headers: Record<string, string> = {
    [HELPER_GEMINI_CONFIG.CONTENT_TYPE_HEADER]: HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON,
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
      role: turn.role === HELPER_CHAT_ROLE.ASSISTANT ? HELPER_GEMINI_CONFIG.ROLE_MODEL : HELPER_GEMINI_CONFIG.ROLE_USER,
      parts: [{ text: turn.content }],
    })),
    { role: HELPER_GEMINI_CONFIG.ROLE_USER, parts: [{ text: request.message }] },
  ];

  const fencePattern = new RegExp(HELPER_INTENT_PATTERN_SOURCE.JSON_FENCE, HELPER_REGEX_FLAGS.CASE_INSENSITIVE);
  const entityKinds = new Set<string>(Object.values(HELPER_ENTITY_KIND));
  const pageIds = new Set<string>(Object.values(HELPER_PAGE_ID));

  const makeExplanation = (message: string, followUpChips: string[] = [...pageEntry.quickChips]): HelperChatOutput => ({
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

  const runRound = async (contents: Array<{ role: string; parts: Array<object> }>, round: number): Promise<HelperChatOutput> => {
    if (round >= HELPER_LIMITS.MAX_TOOL_ROUNDS) {
      return makeExplanation(HELPER_MESSAGES.TOOL_LOOP_LIMIT_FALLBACK);
    }

    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      tools: [{
        functionDeclarations: [{
          name: HELPER_GEMINI_CONFIG.TOOL_NAME,
          description: HELPER_GEMINI_CONFIG.TOOL_DESCRIPTION,
          parameters: {
            type: HELPER_GEMINI_CONFIG.PARAM_TYPE_OBJECT,
            properties: {
              entityKind: { type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING, enum: Object.values(HELPER_ENTITY_KIND) },
              groupId: { type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING },
              search: { type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING },
            },
            required: [HELPER_GEMINI_CONFIG.ENTITY_KIND_FIELD],
          },
        }],
      }],
      generationConfig: { temperature: HELPER_LIMITS.DEFAULT_TEMPERATURE },
    });

    let response: Response;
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
      throw new AiServiceUnavailableError({ cause: err instanceof Error ? err.name : String(err) });
    }

    if (!response || !response.ok) {
      throw new AiServiceUnavailableError({ upstreamStatus: response ? response.status : 0 });
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch (err) {
      throw new AiServiceUnavailableError({ cause: err instanceof Error ? err.name : String(err) });
    }

    const candidates = rawJson && typeof rawJson === "object" ? (rawJson as { candidates?: unknown }).candidates : undefined;
    if (!Array.isArray(candidates) || candidates.length === 0) throw new AiServiceUnavailableError();

    const firstCandidate = candidates[0] as { content?: { parts?: unknown } };
    const parts = Array.isArray(firstCandidate?.content?.parts) ? (firstCandidate.content.parts as Array<{ text?: string; functionCall?: { name: string; args?: Record<string, unknown> } }>) : [];
    if (parts.length === 0) throw new AiServiceUnavailableError();

    const toolPart = parts.find((part) => part.functionCall?.name === HELPER_GEMINI_CONFIG.TOOL_NAME);
    if (toolPart?.functionCall) {
      const args = toolPart.functionCall.args ?? {};
      const rawKind = typeof args.entityKind === "string" ? args.entityKind : HELPER_GEMINI_CONFIG.EMPTY_STRING;
      const entityKind: HelperEntityLookupKind = entityKinds.has(rawKind)
        ? (rawKind as HelperEntityLookupKind)
        : HELPER_ENTITY_KIND.GROUPS;
      const query: HelperEntityLookupRequest = {
        entityKind,
        ...(typeof args.groupId === "string" && args.groupId.trim().length > 0 ? { groupId: args.groupId.trim() } : {}),
        ...(typeof args.search === "string" && args.search.trim().length > 0 ? { search: args.search.trim() } : {}),
      };
      const lookupResult = await resolveEntities(query);
      return runRound(
        [
          ...contents,
          { role: HELPER_GEMINI_CONFIG.ROLE_MODEL, parts: [toolPart] },
          {
            role: HELPER_GEMINI_CONFIG.ROLE_USER,
            parts: [{
              functionResponse: {
                name: HELPER_GEMINI_CONFIG.TOOL_NAME,
                response: {
                  entityKind: lookupResult.entityKind,
                  items: lookupResult.items.slice(0, HELPER_LIMITS.ENTITY_LIMIT),
                },
              },
            }],
          },
        ],
        round + 1,
      );
    }

    const text = parts
      .map((p) => (typeof p.text === "string" ? p.text : HELPER_GEMINI_CONFIG.EMPTY_STRING))
      .join(HELPER_GEMINI_CONFIG.EMPTY_STRING)
      .trim();
    if (text.length === 0) throw new AiServiceUnavailableError();

    const fenced = text.match(fencePattern);
    const jsonCandidate = fenced ? fenced[1].trim() : text;
    let structured: Record<string, unknown> | null = null;
    if (jsonCandidate.startsWith(HELPER_GEMINI_CONFIG.OPEN_BRACE) && jsonCandidate.endsWith(HELPER_GEMINI_CONFIG.CLOSE_BRACE)) {
      try {
        const parsedObj: unknown = JSON.parse(jsonCandidate);
        if (parsedObj && typeof parsedObj === "object" && !Array.isArray(parsedObj)) {
          structured = parsedObj as Record<string, unknown>;
        }
      } catch (err) {
        if (!(err instanceof SyntaxError)) throw err;
      }
    }

    if (!structured) return makeExplanation(text);

    const replyMessage =
      typeof structured.message === "string" && structured.message.trim().length > 0
        ? structured.message.trim()
        : HELPER_MESSAGES.DEFAULT_EXPLANATION;
    const rawChips = Array.isArray(structured.followUpChips)
      ? structured.followUpChips
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
          .slice(0, HELPER_LIMITS.MAX_FOLLOW_UP_CHIPS)
      : [];
    const followUpChips = rawChips.length > 0 ? rawChips : [...pageEntry.quickChips];

    if (
      structured.kind === HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL &&
      typeof structured.redirectPageId === "string" &&
      pageIds.has(structured.redirectPageId)
    ) {
      const targetPageId = structured.redirectPageId as HelperPageId;
      const reason =
        typeof structured.redirectReason === "string" && structured.redirectReason.trim().length > 0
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

    if (structured.kind === HELPER_RESPONSE_KIND.ACTION_PROPOSAL && typeof structured.actionType === "string") {
      if (isAllowlistedHelperActionType(structured.actionType)) {
        const entry = HELPER_ACTION_REGISTRY[structured.actionType];
        if (entry.requiresAdmin && snapshot.currentUserRole === MEMBER_ROLE.MEMBER) {
          return makeExplanation(HELPER_MESSAGES.ADMIN_ROLE_DECLINE, followUpChips);
        }
        if (entry.blockedWhenArchived && snapshot.activeGroupStatus === GROUP_STATUS.ARCHIVED) {
          return makeExplanation(HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE, followUpChips);
        }
        if (entry.blockedWhenLocked && snapshot.isCycleLocked) {
          const isExpenses = snapshot.pageId === HELPER_PAGE_ID.EXPENSES;
          return makeExplanation(
            isExpenses ? HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE : HELPER_MESSAGES.LOCKED_CYCLE_DECLINE,
            isExpenses ? [HELPER_MESSAGES.LOCKED_CHIP_ADJUST, HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN] : followUpChips,
          );
        }
      }

      const previewFields: Array<{ label: string; value: string }> = Array.isArray(structured.previewFields)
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
        const actionProposal: NonNullable<HelperChatOutput["actionProposal"]> = {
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
        return makeRedirect(validation.redirectProposal.reason, followUpChips, validation.redirectProposal);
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
  resolveEntityLookup,
};
