import { GoogleGenAI, Type, type Content, type FunctionDeclaration } from "@google/genai";
import type { AiReportInterpretationOutput } from "@/dto/ai-reports";
import type { ReportSpecRequest } from "@/dto/report-templates";
import type { InterpretReportPromptRequest } from "@/dto/service-internals";
import { createAttemptSignal, isRetryableGeminiStatus, markModelCooldown, selectModelOrder } from "@/lib/api/gemini-model-router";
import { AiServiceUnavailableError } from "@/lib/errors";
import { REPORT_DATASET_REGISTRY, deriveReportColumns } from "@/lib/transform/report-dataset-registry";
import {
  AI_CHAT_MODE, AI_CHAT_STATUS, AI_ENTITY_RESOLUTION_STATUS, AI_GEMINI_CONFIG, AI_GEMINI_ROLE,
  AI_REPORT_LIMITS, AI_REPORT_SECURITY_DIRECTIVE, AI_SERVICE_ERROR_REASON, AI_TOOL_NAME, AI_TOOL_PARAM,
  COMMON_RUNTIME, GEMINI_ROTATION_CONFIG, REPORT_DATASET, REPORT_ENTITY_TYPE, REPORT_FILTER_CONTROL,
  REPORT_FILTER_KEYS, REPORT_GROUP_BY, REPORT_ICON, REPORT_ICON_COLOR, REPORT_METRIC, REPORT_SEARCHABLE_FIELD,
  REPORT_SORT_DIRECTION, REPORT_SORT_FIELD, REPORT_TEMPLATE_LIMITS, REPORT_TIME_WINDOW, SPLIT_METHOD,
  type AiChatStatus, type ReportEntityType, type ReportFilterControl, type ReportFilterKey,
  type ReportGroupBy, type ReportIcon, type ReportIconColor, type ReportMetric,
  type ReportSearchableField, type ReportSortDirection, type ReportSortField,
  type ReportTemplate, type ReportTimeWindow, type SplitMethod,
} from "@/types";

const MAX_TOOL_CALLS_PER_ROUND = 5;
const MAX_FILTER_CONTROLS = 10;
const CYCLE_SLUG_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JSON_FENCE_REGEX = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;
const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_CHARS_REGEX = /[\u0000-\u001f\u007f]+/g;
const SPEC_MUTATION_CLAIM_RE =
  /(?<!\b(?:not|never|haven't|have\s+not|cannot|can't|couldn't|didn't|did\s+not|won't|will\s+not)\s+)(?:\bi\s+(?:have\s+)?|\bi've\s+|^\s*)(?:added|removed|updated|changed|set|applied|included|enabled|disabled|modified)\b|\b(?:added|removed|updated|applied)\s+(?:the\s+)?(?:[a-z][a-z0-9_]*\s+){0,4}(?:filter|column|sorting|sort|metric|grouping|group)\b/i;
const SAFE_NULL_SPEC_MESSAGE =
  "I haven't changed your report yet. Please clarify which column, filter, or setting you'd like me to apply.";
const COLUMN_KEY_ALIASES: Readonly<Record<string, string>> = {
  paidby: "paidById", paid_by: "paidById", expense_date: "expenseDate", date: "expenseDate",
  amount: "amountCents", amount_cents: "amountCents", group_id: "groupId", group: "groupId",
  split_method: "splitMethod", is_locked: "isLocked", cycle_slug: "cycleSlug", cycle: "cycleSlug",
  sum_amount: "sumAmountCents", avg_amount: "avgAmountCents", max_expense_date: "maxExpenseDate",
};
const FILTER_KEY_ALIASES: Readonly<Record<string, ReportFilterKey>> = {
  date: "expenseDate", expense_date: "expenseDate", expensedate: "expenseDate",
  category: "categories", categories: "categories",
  paidby: "paidByIds", paid_by: "paidByIds", paidbyid: "paidByIds", paidbyids: "paidByIds", payer: "paidByIds",
  splitmethod: "splitMethods", split_method: "splitMethods", splitmethods: "splitMethods",
  is_locked: "isLocked", islocked: "isLocked", search: "search", description: "search",
};
const FILTER_CONTROL_ALIASES: Readonly<Record<string, ReportFilterControl>> = {
  date: REPORT_FILTER_CONTROL.DATE, single_date: REPORT_FILTER_CONTROL.DATE, date_picker: REPORT_FILTER_CONTROL.DATE,
  date_range: REPORT_FILTER_CONTROL.DATE_RANGE, daterange: REPORT_FILTER_CONTROL.DATE_RANGE, range: REPORT_FILTER_CONTROL.DATE_RANGE,
  category_multi_select: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT, multi_select: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
  member_select: REPORT_FILTER_CONTROL.MEMBER_SELECT, split_method_select: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
  boolean: REPORT_FILTER_CONTROL.BOOLEAN, toggle: REPORT_FILTER_CONTROL.BOOLEAN, search: REPORT_FILTER_CONTROL.SEARCH,
};
const DEFAULT_CONTROL_BY_KEY: Readonly<Record<ReportFilterKey, ReportFilterControl>> = {
  expenseDate: REPORT_FILTER_CONTROL.DATE_RANGE,
  categories: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
  paidByIds: REPORT_FILTER_CONTROL.MEMBER_SELECT,
  splitMethods: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
  isLocked: REPORT_FILTER_CONTROL.BOOLEAN,
  search: REPORT_FILTER_CONTROL.SEARCH,
};
const CLAIMED_FILTER_PATTERNS: ReadonlyArray<{ key: ReportFilterKey; pattern: RegExp }> = [
  { key: "expenseDate", pattern: /\b(?:expense\s+)?date\s+(?:range\s+)?filter|\bfilter\s+(?:by\s+)?(?:expense\s+)?date\b/i },
  { key: "categories", pattern: /\bcategor(?:y|ies)\s+filter|\bfilter\s+(?:by\s+)?categor(?:y|ies)\b/i },
  { key: "paidByIds", pattern: /\b(?:paid\s+by|payer)\s+filter|\bfilter\s+(?:by\s+)?(?:paid\s+by|payer)\b/i },
  { key: "splitMethods", pattern: /\bsplit\s+method\s+filter|\bfilter\s+(?:by\s+)?split\s+method\b/i },
  { key: "isLocked", pattern: /\b(?:lock(?:ed)?\s+status|locked)\s+filter|\bfilter\s+(?:by\s+)?lock/i },
  { key: "search", pattern: /\bsearch\s+filter|\bfilter\s+(?:by\s+)?search\b/i },
];
const VALID_TIME_WINDOWS: readonly string[] = Object.values(REPORT_TIME_WINDOW);
const VALID_GROUP_BYS: readonly string[] = Object.values(REPORT_GROUP_BY);
const VALID_METRICS: readonly string[] = Object.values(REPORT_METRIC);
const VALID_SORT_DIRECTIONS: readonly string[] = Object.values(REPORT_SORT_DIRECTION);
const VALID_SPLIT_METHODS: readonly string[] = Object.values(SPLIT_METHOD);
const VALID_FILTER_CONTROLS: readonly string[] = Object.values(REPORT_FILTER_CONTROL);
const VALID_SEARCHABLE_FIELDS: readonly string[] = Object.values(REPORT_SEARCHABLE_FIELD);
const VALID_STATUSES: readonly string[] = Object.values(AI_CHAT_STATUS);
const VALID_REPORT_ICONS: readonly string[] = Object.values(REPORT_ICON);
const VALID_REPORT_ICON_COLORS: readonly string[] = Object.values(REPORT_ICON_COLOR);
const GROUPED_SORT_FIELDS: readonly string[] = [
  REPORT_SORT_FIELD.SUM_AMOUNT, REPORT_SORT_FIELD.COUNT, REPORT_SORT_FIELD.AVG_AMOUNT,
  REPORT_SORT_FIELD.MAX_EXPENSE_DATE, REPORT_SORT_FIELD.CATEGORY, REPORT_SORT_FIELD.CYCLE_SLUG,
  REPORT_SORT_FIELD.SPLIT_METHOD, REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY,
];
const UNGROUPED_SORT_FIELDS: readonly string[] = [
  REPORT_SORT_FIELD.EXPENSE_DATE, REPORT_SORT_FIELD.AMOUNT_CENTS, REPORT_SORT_FIELD.CATEGORY,
  REPORT_SORT_FIELD.DESCRIPTION, REPORT_SORT_FIELD.CYCLE_SLUG, REPORT_SORT_FIELD.SPLIT_METHOD,
  REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY,
];
const RESOLVE_ENTITIES_TOOL: FunctionDeclaration = {
  name: AI_TOOL_NAME.RESOLVE_ENTITIES,
  description: AI_GEMINI_CONFIG.TOOL_DESCRIPTION,
  parameters: {
    type: Type.OBJECT,
    properties: {
      [AI_TOOL_PARAM.ENTITY_TYPE]: { type: Type.STRING, enum: [REPORT_ENTITY_TYPE.USER, REPORT_ENTITY_TYPE.GROUP] },
      [AI_TOOL_PARAM.QUERY]: { type: Type.STRING },
    },
    required: [AI_TOOL_PARAM.ENTITY_TYPE, AI_TOOL_PARAM.QUERY],
  },
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trimNonEmpty(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function filterStringArray(value: unknown, allowed?: readonly string[]): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const trimmed = trimNonEmpty(item);
    if (!trimmed || (allowed && !allowed.includes(trimmed))) continue;
    if (!result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}

function emitTelemetryEvent(payload: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

export async function interpretReportPrompt(
  input: InterpretReportPromptRequest & {
    resolveEntities: (input: { entityType: ReportEntityType; query: string }) => Promise<Array<{ id: string; name: string }>>;
    allowedUserIds?: ReadonlySet<string>;
    signal?: AbortSignal;
  },
): Promise<AiReportInterpretationOutput> {
  const startedAt = Date.now();
  let toolRounds = 0;
  let usage: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } | undefined;

  const throwIfClientAborted = (): void => {
    if (input.signal?.aborted) {
      throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT, cause: input.signal.reason });
    }
  };

  try {
    const apiKey = trimNonEmpty(process.env.GEMINI_API_KEY);
    if (!apiKey) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.MISSING_API_KEY });

    throwIfClientAborted();

    const deadlineMs = Date.now() + (input.timeoutMs ?? AI_GEMINI_CONFIG.DEFAULT_TIMEOUT_MS);
    const client = new GoogleGenAI({ apiKey });
    const dataset = REPORT_DATASET_REGISTRY[REPORT_DATASET.EXPENSE_REPORTS];
    const filterLabelsByKey = new Map<ReportFilterKey, string>(dataset.filters.map((f) => [f.key, f.label]));
    const instructionParts = [
      AI_GEMINI_CONFIG.SYSTEM_INSTRUCTION_PREFIX,
      AI_REPORT_SECURITY_DIRECTIVE,
      `${AI_GEMINI_CONFIG.MODE_LABEL}${input.mode}`,
      `${AI_GEMINI_CONFIG.CAPABILITIES_LABEL}${JSON.stringify({
        dataset: dataset.dataset,
        timeWindows: VALID_TIME_WINDOWS,
        allowedColumns: dataset.columns.map((c) => ({ key: c.key, label: c.label })),
        allowedGroupBy: dataset.allowedGroupBy,
        maxGroupByDimensions: REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS,
        allowedMetrics: dataset.allowedMetrics,
        allowedSortFields: dataset.allowedSortFields,
        sortDirections: VALID_SORT_DIRECTIONS,
        splitMethods: VALID_SPLIT_METHODS,
        allowedIcons: VALID_REPORT_ICONS,
        allowedIconColors: VALID_REPORT_ICON_COLORS,
        filters: dataset.filters.map((f) => ({ key: f.key, label: f.label, control: f.control })),
      })}`,
    ];
    if (input.anchorCycleSlug) instructionParts.push(`${AI_GEMINI_CONFIG.ANCHOR_CYCLE_LABEL}${input.anchorCycleSlug}`);
    if (input.currentSpec) instructionParts.push(`${AI_GEMINI_CONFIG.CURRENT_SPEC_LABEL}${JSON.stringify(input.currentSpec)}`);
    const systemInstruction = instructionParts.join(AI_GEMINI_CONFIG.NEWLINE);

    const contents: Content[] = input.messages.slice(-REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS).map((msg) => ({
      role: msg.role === AI_GEMINI_ROLE.ASSISTANT ? AI_GEMINI_ROLE.MODEL : AI_GEMINI_ROLE.USER,
      parts: [{ text: msg.content }],
    }));

    const verifiedUserIds = new Set<string>();
    if (input.allowedUserIds && input.currentSpec?.filters.paidByIds) {
      for (const id of input.currentSpec.filters.paidByIds) {
        if (input.allowedUserIds.has(id)) verifiedUserIds.add(id);
      }
    }
    const verifiedGroupIds = new Set<string>(input.activeGroupId ? [input.activeGroupId] : []);
    const resolvedEntities: AiReportInterpretationOutput["resolvedEntities"] = [];
    const unresolvedByKey = new Map<string, { entityType: ReportEntityType; candidates: AiReportInterpretationOutput["clarificationCandidates"] }>();

    for (let round = 0; round <= AI_GEMINI_CONFIG.MAX_TOOL_ROUNDS; round++) {
      throwIfClientAborted();
      const remainingForModel = Math.max(0, deadlineMs - Date.now());
      if (remainingForModel === 0) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT });
      const isFinalSynthesisTurn = round === AI_GEMINI_CONFIG.MAX_TOOL_ROUNDS;
      const candidateModels = selectModelOrder();
      let response: Awaited<ReturnType<typeof client.models.generateContent>> | undefined;
      for (let i = 0; i < candidateModels.length; i++) {
        throwIfClientAborted();
        const candidateModel = candidateModels[i];
        if (!candidateModel) continue;
        const remainingForAttempt = Math.max(0, deadlineMs - Date.now());
        if (remainingForAttempt === 0) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT });
        const attemptsLeft = candidateModels.length - i;
        const attemptTimeoutMs = Math.max(1, Math.min(remainingForAttempt, Math.ceil(remainingForAttempt / attemptsLeft)));
        const hasNextModel = i < candidateModels.length - 1;
        const attemptController = new AbortController();
        const parentSignal = input.signal ? AbortSignal.any([attemptController.signal, input.signal]) : attemptController.signal;
        const attemptSignal = createAttemptSignal(attemptTimeoutMs, parentSignal);
        const thinkingConfig = candidateModel.startsWith(AI_GEMINI_CONFIG.THINKING_DISABLED_MODEL_PREFIX) ? { thinkingBudget: 0 } : undefined;
        let modelTimer: ReturnType<typeof setTimeout> | null = null;
        let onParentAbort: (() => void) | null = null;
        try {
          const timeoutPromise = new Promise<never>((_, reject) => {
            modelTimer = setTimeout(() => {
              attemptController.abort();
              reject(new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT }));
            }, attemptTimeoutMs);
            if (input.signal) {
              onParentAbort = (): void => {
                attemptController.abort();
                reject(new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT, cause: input.signal?.reason }));
              };
              if (input.signal.aborted) onParentAbort();
              else input.signal.addEventListener(COMMON_RUNTIME.ABORT_EVENT, onParentAbort, { once: true });
            }
          });
          response = await Promise.race([
            client.models.generateContent({
              model: candidateModel,
              contents,
              config: isFinalSynthesisTurn
                ? { systemInstruction, responseMimeType: AI_GEMINI_CONFIG.RESPONSE_MIME_TYPE_JSON, ...(thinkingConfig ? { thinkingConfig } : {}), abortSignal: attemptSignal }
                : { systemInstruction, tools: [{ functionDeclarations: [RESOLVE_ENTITIES_TOOL] }], ...(thinkingConfig ? { thinkingConfig } : {}), abortSignal: attemptSignal },
            }),
            timeoutPromise,
          ]);
          break;
        } catch (err) {
          if (input.signal?.aborted) {
            if (err instanceof AiServiceUnavailableError) throw err;
            throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT, cause: err });
          }
          const isAttemptTimeout =
            (err instanceof AiServiceUnavailableError && isPlainRecord(err.details) && err.details.reason === AI_SERVICE_ERROR_REASON.TIMEOUT) ||
            (attemptSignal.aborted && err instanceof Error && (err.name === COMMON_RUNTIME.TIMEOUT_ERROR || err.name === COMMON_RUNTIME.ABORT_ERROR));
          if (isAttemptTimeout) {
            markModelCooldown(candidateModel);
            if (hasNextModel && deadlineMs - Date.now() > 0) continue;
            if (err instanceof AiServiceUnavailableError) throw err;
            throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT, cause: err });
          }
          if (err instanceof AiServiceUnavailableError) throw err;
          const record = err && typeof err === "object" ? (err as { status?: unknown; code?: unknown; message?: unknown }) : null;
          const isRetryable =
            record !== null &&
            ((typeof record.status === "number" && isRetryableGeminiStatus(record.status)) ||
              (typeof record.code === "number" && isRetryableGeminiStatus(record.code)) ||
              (typeof record.message === "string" &&
                (record.message.includes(String(GEMINI_ROTATION_CONFIG.HTTP_TOO_MANY_REQUESTS)) ||
                  record.message.includes(GEMINI_ROTATION_CONFIG.RESOURCE_EXHAUSTED_TOKEN))));
          if (isRetryable) {
            markModelCooldown(candidateModel);
            if (hasNextModel) {
              const remainingAfterError = Math.max(0, deadlineMs - Date.now());
              const backoffMs = Math.min(250 * 2 ** i, remainingAfterError);
              if (backoffMs > 0) await new Promise((resolve) => setTimeout(resolve, backoffMs));
              throwIfClientAborted();
              continue;
            }
          }
          throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.UPSTREAM_ERROR, cause: err });
        } finally {
          if (modelTimer !== null) clearTimeout(modelTimer);
          if (input.signal && onParentAbort) input.signal.removeEventListener(COMMON_RUNTIME.ABORT_EVENT, onParentAbort);
        }
      }
      if (!response) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.UPSTREAM_ERROR });
      if (response.usageMetadata) usage = response.usageMetadata;

      const calls = response.functionCalls ?? [];
      if (calls.length > 0) {
        throwIfClientAborted();
        if (round >= AI_GEMINI_CONFIG.MAX_TOOL_ROUNDS) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.MAX_TOOL_ROUNDS_EXCEEDED });
        const selectedCalls = calls.slice(0, MAX_TOOL_CALLS_PER_ROUND);
        for (const call of selectedCalls) {
          if (call.name !== AI_TOOL_NAME.RESOLVE_ENTITIES) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });
        }
        const remainingForTool = Math.max(0, deadlineMs - Date.now());
        if (remainingForTool === 0) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT });
        const toolController = new AbortController();
        toolRounds += 1;
        const modelContent = response.candidates?.[0]?.content;
        contents.push(modelContent ?? { role: AI_GEMINI_ROLE.MODEL, parts: selectedCalls.map((call) => ({ functionCall: { name: call.name, args: (call.args ?? {}) as Record<string, unknown> } })) });

        const resolvedCallResults = await Promise.all(
          selectedCalls.map(async (call) => {
            const args = (call.args ?? {}) as { entityType?: unknown; query?: unknown };
            const entityType: ReportEntityType = args.entityType === REPORT_ENTITY_TYPE.GROUP ? REPORT_ENTITY_TYPE.GROUP : REPORT_ENTITY_TYPE.USER;
            const query = trimNonEmpty(args.query) ?? AI_GEMINI_CONFIG.EMPTY;
            let toolTimer: ReturnType<typeof setTimeout> | null = null;
            try {
              const toolTimeout = new Promise<never>((_, reject) => {
                toolTimer = setTimeout(() => {
                  toolController.abort();
                  reject(new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.TIMEOUT }));
                }, remainingForTool);
              });
              const matches = await Promise.race([input.resolveEntities({ entityType, query }), toolTimeout]);
              return { callName: call.name, entityType, query, matches };
            } catch (err) {
              if (err instanceof AiServiceUnavailableError) throw err;
              throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.UPSTREAM_ERROR, cause: err });
            } finally {
              if (toolTimer !== null) clearTimeout(toolTimer);
            }
          }),
        );

        const responseParts = [];
        for (const { callName, entityType, query, matches } of resolvedCallResults) {
          const resolutionKey = `${entityType}:${query.trim().toLowerCase()}`;
          if (matches.length === 1) {
            const match = matches[0];
            if (entityType === REPORT_ENTITY_TYPE.USER) verifiedUserIds.add(match.id);
            else verifiedGroupIds.add(match.id);
            if (!resolvedEntities.some((i) => i.id === match.id && i.entityType === entityType)) {
              resolvedEntities.push({ entityType, id: match.id, label: match.name });
            }
            unresolvedByKey.delete(resolutionKey);
            for (const [key, entry] of unresolvedByKey.entries()) {
              if (entry.entityType === entityType && entry.candidates.some((c) => c.id === match.id)) unresolvedByKey.delete(key);
            }
          } else {
            unresolvedByKey.set(resolutionKey, {
              entityType,
              candidates: matches.map((c) => ({ entityType, id: c.id, label: c.name })),
            });
          }
          responseParts.push({
            functionResponse: {
              name: callName,
              response: {
                entityType,
                query,
                resolutionStatus: matches.length === 1 ? AI_ENTITY_RESOLUTION_STATUS.RESOLVED : matches.length === 0 ? AI_ENTITY_RESOLUTION_STATUS.NOT_FOUND : AI_ENTITY_RESOLUTION_STATUS.AMBIGUOUS,
                matches,
              },
            },
          });
        }

        if (responseParts.length === 0) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });
        contents.push({ role: AI_GEMINI_ROLE.USER, parts: responseParts });
        continue;
      }

      const trimmedText = trimNonEmpty(response.text);
      if (!trimmedText) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });
      const fenced = JSON_FENCE_REGEX.exec(trimmedText);
      const candidateJson = fenced ? fenced[1].trim() : trimmedText;
      let parsed: unknown;
      try {
        parsed = JSON.parse(candidateJson);
      } catch {
        if (isFinalSynthesisTurn) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });
        let extracted: string | null = null;
        const start = candidateJson.indexOf(AI_GEMINI_CONFIG.JSON_OPEN_BRACE);
        if (start !== -1) {
          let depth = 0;
          let inString = false;
          let escaped = false;
          for (let idx = start; idx < candidateJson.length; idx += 1) {
            const ch = candidateJson[idx];
            if (escaped) { escaped = false; continue; }
            if (inString) {
              if (ch === AI_GEMINI_CONFIG.JSON_ESCAPE) escaped = true;
              else if (ch === AI_GEMINI_CONFIG.JSON_QUOTE) inString = false;
              continue;
            }
            if (ch === AI_GEMINI_CONFIG.JSON_QUOTE) inString = true;
            else if (ch === AI_GEMINI_CONFIG.JSON_OPEN_BRACE) depth += 1;
            else if (ch === AI_GEMINI_CONFIG.JSON_CLOSE_BRACE) {
              depth -= 1;
              if (depth === 0) { extracted = candidateJson.slice(start, idx + 1); break; }
            }
          }
        }
        if (!extracted) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });
        try {
          parsed = JSON.parse(extracted);
        } catch {
          throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });
        }
      }
      if (!isPlainRecord(parsed)) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });

      const rawStatus = typeof parsed.status === "string" && VALID_STATUSES.includes(parsed.status) ? (parsed.status as AiChatStatus) : null;
      const assistantMessage = trimNonEmpty(parsed.assistantMessage);
      if (!rawStatus || !assistantMessage) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });

      let finalStatus: AiChatStatus = unresolvedByKey.size > 0 && rawStatus === AI_CHAT_STATUS.READY ? AI_CHAT_STATUS.CLARIFY : rawStatus;
      let spec: ReportSpecRequest | null = null;

      if (finalStatus === AI_CHAT_STATUS.READY) {
        if (!isPlainRecord(parsed.spec)) throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE });
        const rawSpec = parsed.spec;
        const rawFilters = isPlainRecord(rawSpec.filters) ? rawSpec.filters : {};
        const rawPaidByIds = filterStringArray(rawFilters.paidByIds);
        if (rawPaidByIds.some((id) => !UUID_REGEX.test(id) || !verifiedUserIds.has(id))) {
          finalStatus = AI_CHAT_STATUS.CLARIFY;
          spec = null;
        } else {
          const groupBy = filterStringArray(rawSpec.groupBy, VALID_GROUP_BYS).slice(0, REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS) as ReportGroupBy[];
          const rawMetrics = filterStringArray(rawSpec.metrics, VALID_METRICS).slice(0, AI_REPORT_LIMITS.MAX_METRICS) as ReportMetric[];
          const metrics: ReportMetric[] = rawMetrics.length > 0 ? rawMetrics : [REPORT_METRIC.SUM_AMOUNT];
          const rawSort = isPlainRecord(rawSpec.sort) ? rawSpec.sort : {};
          let allowedSortFields: Set<string>;
          let defaultSortField: ReportSortField;
          if (groupBy.length > 0) {
            allowedSortFields = new Set<string>([REPORT_SORT_FIELD.CURRENCY, ...metrics]);
            for (const dimension of groupBy) {
              if (GROUPED_SORT_FIELDS.includes(dimension)) allowedSortFields.add(dimension);
            }
            defaultSortField = metrics[0] as ReportSortField;
          } else {
            allowedSortFields = new Set<string>(UNGROUPED_SORT_FIELDS);
            defaultSortField = REPORT_SORT_FIELD.EXPENSE_DATE;
          }
          const rawSearch = trimNonEmpty(rawFilters.search);
          const search = rawSearch ? rawSearch.slice(0, AI_REPORT_LIMITS.MAX_SEARCH_LENGTH) : null;
          const categories: string[] = [];
          for (const rawCategory of filterStringArray(rawFilters.categories)) {
            const normalizedCategory = rawCategory.slice(0, AI_REPORT_LIMITS.MAX_CATEGORY_LENGTH).trim();
            if (normalizedCategory.length > 0 && !categories.includes(normalizedCategory)) {
              categories.push(normalizedCategory);
              if (categories.length >= AI_REPORT_LIMITS.MAX_CATEGORIES) break;
            }
          }
          const rawDate = trimNonEmpty(rawFilters.date);
          const date = rawDate && DATE_YYYY_MM_DD_REGEX.test(rawDate) ? rawDate : null;
          const rawDateFrom = trimNonEmpty(rawFilters.dateFrom);
          const dateFrom = rawDateFrom && DATE_YYYY_MM_DD_REGEX.test(rawDateFrom) ? rawDateFrom : null;
          const rawDateTo = trimNonEmpty(rawFilters.dateTo);
          const dateTo = rawDateTo && DATE_YYYY_MM_DD_REGEX.test(rawDateTo) ? rawDateTo : null;
          const rawFilterControls = Array.isArray(rawSpec.filterControls) ? rawSpec.filterControls : [];
          const filterControls: ReportTemplate["spec_json"]["filterControls"] = [];
          const seenControlKeys = new Set<string>();
          for (const rawCtrl of rawFilterControls) {
            if (!isPlainRecord(rawCtrl)) continue;
            const rawKeyStr = trimNonEmpty(rawCtrl.key);
            const mappedKey = rawKeyStr ? (FILTER_KEY_ALIASES[rawKeyStr.toLowerCase()] ?? rawKeyStr) : null;
            const key = mappedKey && (REPORT_FILTER_KEYS as readonly string[]).includes(mappedKey) ? (mappedKey as ReportFilterKey) : null;
            const rawControlStr = trimNonEmpty(rawCtrl.control) ?? trimNonEmpty(rawCtrl.type);
            const normalizedCtrlKey = rawControlStr ? rawControlStr.toLowerCase().replace(/[\s-]+/g, "_") : null;
            const control: ReportFilterControl | null = rawControlStr && VALID_FILTER_CONTROLS.includes(rawControlStr)
              ? (rawControlStr as ReportFilterControl)
              : normalizedCtrlKey && FILTER_CONTROL_ALIASES[normalizedCtrlKey]
                ? FILTER_CONTROL_ALIASES[normalizedCtrlKey]
                : key
                  ? DEFAULT_CONTROL_BY_KEY[key]
                  : null;
            const label = trimNonEmpty(rawCtrl.label) ?? (key ? (filterLabelsByKey.get(key) ?? null) : null);
            if (!key || !control || !label || seenControlKeys.has(key)) continue;
            seenControlKeys.add(key);
            const searchFields = control === REPORT_FILTER_CONTROL.SEARCH ? (filterStringArray(rawCtrl.searchFields, VALID_SEARCHABLE_FIELDS) as ReportSearchableField[]) : undefined;
            filterControls[filterControls.length] = { key, label: label.slice(0, 80), control, ...(searchFields && searchFields.length > 0 ? { searchFields } : {}) };
            if (filterControls.length >= MAX_FILTER_CONTROLS) break;
          }
          const latestUserText = input.messages.filter((m) => m.role === AI_GEMINI_ROLE.USER).at(-1)?.content ?? "";
          const addFilterContext = `${latestUserText} ${assistantMessage}`;
          if (/\b(?:add(?:ed)?|include(?:d)?|enable(?:d)?|show(?:ing)?)\b/i.test(addFilterContext) && !/\b(?:remove(?:d)?|hide|delete(?:d)?)\b/i.test(latestUserText)) {
            for (const entry of CLAIMED_FILTER_PATTERNS) {
              if (!seenControlKeys.has(entry.key) && entry.pattern.test(addFilterContext) && filterControls.length < MAX_FILTER_CONTROLS) {
                seenControlKeys.add(entry.key);
                const inferredControl = entry.key === "expenseDate" && /\b(?:single\s+date|exact\s+date)\b/i.test(addFilterContext)
                  ? REPORT_FILTER_CONTROL.DATE
                  : DEFAULT_CONTROL_BY_KEY[entry.key];
                filterControls[filterControls.length] = { key: entry.key, label: filterLabelsByKey.get(entry.key) ?? entry.key, control: inferredControl };
              }
            }
          }
          const validColumnKeys = new Set(
            deriveReportColumns({
              schemaVersion: 1,
              dataset: REPORT_DATASET.EXPENSE_REPORTS,
              timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
              groupBy,
              metrics,
              filters: {},
              filterControls: [],
              sort: { field: defaultSortField, direction: REPORT_SORT_DIRECTION.DESC },
            }).map((c) => c.key),
          );
          const rawColumns: string[] = [];
          for (const candidateCol of filterStringArray(rawSpec.columns)) {
            const canonicalCol = COLUMN_KEY_ALIASES[candidateCol.toLowerCase()] ?? candidateCol;
            if (validColumnKeys.has(canonicalCol) && !rawColumns.includes(canonicalCol)) {
              rawColumns.push(canonicalCol);
              if (rawColumns.length >= 20) break;
            }
          }
          spec = {
            schemaVersion: 1,
            dataset: REPORT_DATASET.EXPENSE_REPORTS,
            timeWindow: typeof rawSpec.timeWindow === "string" && VALID_TIME_WINDOWS.includes(rawSpec.timeWindow) ? (rawSpec.timeWindow as ReportTimeWindow) : REPORT_TIME_WINDOW.SINGLE_CYCLE,
            groupBy,
            metrics,
            ...(rawColumns.length > 0 ? { columns: rawColumns } : {}),
            filters: {
              ...(date ? { date } : {}),
              ...(dateFrom ? { dateFrom } : {}),
              ...(dateTo ? { dateTo } : {}),
              categories,
              paidByIds: rawPaidByIds,
              splitMethods: filterStringArray(rawFilters.splitMethods, VALID_SPLIT_METHODS) as SplitMethod[],
              isLocked: typeof rawFilters.isLocked === "boolean" ? rawFilters.isLocked : null,
              ...(search ? { search } : {}),
            },
            filterControls,
            sort: {
              field: typeof rawSort.field === "string" && allowedSortFields.has(rawSort.field) ? (rawSort.field as ReportSortField) : defaultSortField,
              direction: typeof rawSort.direction === "string" && VALID_SORT_DIRECTIONS.includes(rawSort.direction) ? (rawSort.direction as ReportSortDirection) : REPORT_SORT_DIRECTION.DESC,
            },
            icon: typeof rawSpec.icon === "string" && VALID_REPORT_ICONS.includes(rawSpec.icon) ? (rawSpec.icon as ReportIcon) : REPORT_ICON.BAR_CHART,
            iconColor: typeof rawSpec.iconColor === "string" && VALID_REPORT_ICON_COLORS.includes(rawSpec.iconColor) ? (rawSpec.iconColor as ReportIconColor) : REPORT_ICON_COLOR.BLUE,
          };
        }
      }

      let scopeOverride: AiReportInterpretationOutput["scopeOverride"] = null;
      if (finalStatus === AI_CHAT_STATUS.READY && input.mode === AI_CHAT_MODE.QUICK_CHAT && isPlainRecord(parsed.scopeOverride)) {
        const rawOverride = parsed.scopeOverride;
        const nextOverride: NonNullable<AiReportInterpretationOutput["scopeOverride"]> = {};
        if (typeof rawOverride.groupId === "string" && UUID_REGEX.test(rawOverride.groupId) && verifiedGroupIds.has(rawOverride.groupId)) nextOverride.groupId = rawOverride.groupId;
        if (typeof rawOverride.cycleSlug === "string" && CYCLE_SLUG_REGEX.test(rawOverride.cycleSlug)) nextOverride.cycleSlug = rawOverride.cycleSlug;
        if (nextOverride.groupId || nextOverride.cycleSlug) scopeOverride = nextOverride;
      }

      const clarificationCandidates: AiReportInterpretationOutput["clarificationCandidates"] = [];
      if (finalStatus === AI_CHAT_STATUS.CLARIFY) {
        for (const entry of unresolvedByKey.values()) {
          for (const candidate of entry.candidates) {
            if (!clarificationCandidates.some((i) => i.id === candidate.id && i.entityType === candidate.entityType)) clarificationCandidates.push(candidate);
          }
        }
      }
      const finalAssistantMessage =
        rawStatus === AI_CHAT_STATUS.READY && finalStatus === AI_CHAT_STATUS.CLARIFY
          ? AI_GEMINI_CONFIG.CLARIFY_DOWNGRADE_MESSAGE
          : spec === null && SPEC_MUTATION_CLAIM_RE.test(assistantMessage)
            ? SAFE_NULL_SPEC_MESSAGE
            : assistantMessage;
      const normalized: AiReportInterpretationOutput = {
        status: finalStatus,
        assistantMessage: finalAssistantMessage,
        suggestedName: trimNonEmpty(parsed.suggestedName),
        suggestedDescription: trimNonEmpty(parsed.suggestedDescription),
        spec,
        scopeOverride,
        resolvedEntities,
        clarificationCandidates,
      };
      emitTelemetryEvent({ event: AI_GEMINI_CONFIG.TELEMETRY_EVENT, mode: input.mode, status: normalized.status, toolRounds, durationMs: Math.max(0, Date.now() - startedAt), promptTokens: usage?.promptTokenCount ?? null, candidateTokens: usage?.candidatesTokenCount ?? null, totalTokens: usage?.totalTokenCount ?? null });
      return normalized;
    }
    throw new AiServiceUnavailableError({ reason: AI_SERVICE_ERROR_REASON.MAX_TOOL_ROUNDS_EXCEEDED });
  } catch (err) {
    const errRecord = isPlainRecord(err) ? err : null;
    const causeRecord = errRecord && isPlainRecord(errRecord.cause) ? errRecord.cause : null;
    const reason = err instanceof AiServiceUnavailableError && isPlainRecord(err.details) ? trimNonEmpty(err.details.reason) : null;
    const upstreamStatus = errRecord && typeof errRecord.status === "number" ? errRecord.status : errRecord && typeof errRecord.code === "number" ? errRecord.code : causeRecord && typeof causeRecord.status === "number" ? causeRecord.status : null;
    const causeCode = causeRecord && typeof causeRecord.code === "string" ? trimNonEmpty(causeRecord.code) : errRecord && typeof errRecord.code === "string" ? trimNonEmpty(errRecord.code) : null;
    const rawErrMessage = err instanceof Error ? err.message : errRecord && typeof errRecord.message === "string" ? errRecord.message : null;
    const errorMessage = rawErrMessage ? rawErrMessage.replace(CONTROL_CHARS_REGEX, AI_GEMINI_CONFIG.SPACE).trim().slice(0, AI_GEMINI_CONFIG.TELEMETRY_ERROR_MESSAGE_MAX_LENGTH) || null : null;
    emitTelemetryEvent({ event: AI_GEMINI_CONFIG.TELEMETRY_EVENT, mode: input.mode, status: AI_GEMINI_CONFIG.TELEMETRY_ERROR_STATUS, reason, upstreamStatus, causeCode, errorMessage, toolRounds, durationMs: Math.max(0, Date.now() - startedAt), promptTokens: usage?.promptTokenCount ?? null, candidateTokens: usage?.candidatesTokenCount ?? null, totalTokens: usage?.totalTokenCount ?? null });
    throw err;
  }
}
