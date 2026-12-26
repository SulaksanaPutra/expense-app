import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
  type Schema,
} from "@google/genai";
import type {
  LlmGenerateOutput,
  LlmGenerateRequest,
  LlmMessageRequest,
  LlmRouterHealthOutput,
} from "@/dto/service-internals";
import { AiServiceUnavailableError } from "@/lib/errors";
import type { LlmProvider } from "@/lib/llm/types";
import {
  COMMON_RUNTIME,
  GEMINI_ROTATION_CONFIG,
  LLM_ERROR_REASON,
  LLM_EXECUTION_STRATEGY,
  LLM_PART_KIND,
  LLM_PROVIDER_ID,
  LLM_RESPONSE_FORMAT,
  LLM_ROLE,
  LLM_RUNTIME_CONFIG,
  LLM_SCHEMA_TYPE,
  LLM_STREAM_FINISH_REASON,
  type LlmExecutionStrategy,
  type LlmProviderId,
  type LlmResponseFormat,
  type LlmSchemaType,
  type LlmStreamFinishReason,
} from "@/types";

export type { LlmProvider };

interface ParsedModelEntry {
  readonly model: string;
  readonly weight: number;
}

interface ParsedMultiProviderConfig {
  readonly primaryProvider: LlmProviderId;
  readonly providers: Record<
    LlmProviderId,
    { readonly apiKey: string | null; readonly pool: readonly ParsedModelEntry[] }
  >;
}

interface ParsedLlmGenerateOptions {
  readonly systemInstruction: string;
  readonly messages: readonly LlmMessageRequest[];
  readonly tools: NonNullable<LlmGenerateRequest["tools"]>;
  readonly responseFormat: LlmResponseFormat;
  readonly temperature?: number;
  readonly thinkingBudget?: number;
  readonly timeoutMs: number;
  readonly maxAttempts: number;
  readonly allowCoolingDownFallback: boolean;
  readonly strategy: LlmExecutionStrategy;
  readonly primaryProvider?: LlmProviderId;
  readonly fallbackProviders?: readonly LlmProviderId[];
  readonly preferredModel?: string;
  readonly signal?: AbortSignal;
}

const currentWeights = new Map<string, number>();
const cooldownUntilByModel = new Map<string, number>();
let lastPoolSignature = "";

function parseModelPoolEntries(
  rawModels: string | undefined,
  fallbackModel: string | undefined,
  defaultModel: string,
): ParsedModelEntry[] {
  const seen = new Set<string>();
  const pool: ParsedModelEntry[] = [];

  if (typeof rawModels === "string" && rawModels.trim().length > 0) {
    for (const rawPart of rawModels.split(GEMINI_ROTATION_CONFIG.ENTRY_SEPARATOR)) {
      const trimmed = rawPart.trim();
      if (!trimmed) continue;
      const sepIndex = trimmed.lastIndexOf(GEMINI_ROTATION_CONFIG.WEIGHT_SEPARATOR);
      let modelName = trimmed;
      let weight: number = GEMINI_ROTATION_CONFIG.DEFAULT_WEIGHT;
      if (sepIndex > 0) {
        const candidateModel = trimmed.slice(0, sepIndex).trim();
        const candidateWeight = Number(trimmed.slice(sepIndex + 1).trim());
        if (candidateModel && Number.isFinite(candidateWeight)) {
          modelName = candidateModel;
          weight = Math.min(GEMINI_ROTATION_CONFIG.MAX_WEIGHT, Math.max(GEMINI_ROTATION_CONFIG.MIN_WEIGHT, Math.trunc(candidateWeight)));
        }
      }
      if (!modelName || seen.has(modelName)) continue;
      seen.add(modelName);
      pool.push({ model: modelName, weight });
    }
  }
  if (pool.length === 0) {
    const trimmedFallback = fallbackModel?.trim();
    pool.push({ model: trimmedFallback && trimmedFallback.length > 0 ? trimmedFallback : defaultModel, weight: GEMINI_ROTATION_CONFIG.DEFAULT_WEIGHT });
  }
  return pool;
}

function parseMultiProviderEnvConfig(): ParsedMultiProviderConfig {
  const rawPrimary = process.env[LLM_RUNTIME_CONFIG.PRIMARY_PROVIDER_ENV]?.trim().toLowerCase();
  return {
    primaryProvider: rawPrimary === LLM_PROVIDER_ID.GROQ ? LLM_PROVIDER_ID.GROQ : LLM_PROVIDER_ID.GEMINI,
    providers: {
      [LLM_PROVIDER_ID.GEMINI]: {
        apiKey: process.env[LLM_RUNTIME_CONFIG.API_KEY_ENV]?.trim() || null,
        pool: parseModelPoolEntries(process.env[GEMINI_ROTATION_CONFIG.MODELS_ENV], process.env[GEMINI_ROTATION_CONFIG.MODEL_ENV], GEMINI_ROTATION_CONFIG.DEFAULT_MODEL),
      },
      [LLM_PROVIDER_ID.GROQ]: {
        apiKey: process.env[LLM_RUNTIME_CONFIG.GROQ_API_KEY_ENV]?.trim() || null,
        pool: parseModelPoolEntries(process.env[LLM_RUNTIME_CONFIG.GROQ_MODELS_ENV], process.env[LLM_RUNTIME_CONFIG.GROQ_MODEL_ENV], LLM_RUNTIME_CONFIG.GROQ_DEFAULT_MODEL),
      },
    },
  };
}

function orderModelPool(pool: readonly ParsedModelEntry[], now: number = Date.now()): string[] {
  const signature = pool.map((e) => `${e.model}:${e.weight}`).join(",");
  if (signature !== lastPoolSignature) {
    currentWeights.clear();
    lastPoolSignature = signature;
  }
  const available = pool.filter((entry) => !isModelInCooldown(entry.model, now));
  if (available.length > 0) {
    const first = available[0];
    if (!first) return [GEMINI_ROTATION_CONFIG.DEFAULT_MODEL];
    let primary = first;
    if (available.length > 1) {
      let totalWeight = 0;
      let bestWeight = Number.NEGATIVE_INFINITY;
      for (const entry of available) {
        totalWeight += entry.weight;
        const nextWeight = (currentWeights.get(entry.model) ?? 0) + entry.weight;
        currentWeights.set(entry.model, nextWeight);
        if (nextWeight > bestWeight) {
          bestWeight = nextWeight;
          primary = entry;
        }
      }
      currentWeights.set(primary.model, bestWeight - totalWeight);
    }
    return [primary.model, ...available.filter((e) => e.model !== primary.model).map((e) => e.model)];
  }
  return [...pool]
    .sort((a, b) => (cooldownUntilByModel.get(a.model) ?? 0) - (cooldownUntilByModel.get(b.model) ?? 0))
    .map((entry) => entry.model);
}

export function selectModelOrder(now: number = Date.now()): string[] {
  return orderModelPool(parseMultiProviderEnvConfig().providers[LLM_PROVIDER_ID.GEMINI].pool, now);
}

export function markModelCooldown(model: string, now: number = Date.now()): void {
  cooldownUntilByModel.set(model, now + GEMINI_ROTATION_CONFIG.COOLDOWN_MS);
}

export function isModelInCooldown(model: string, now: number = Date.now()): boolean {
  return (cooldownUntilByModel.get(model) ?? 0) > now;
}

export function isRetryableGeminiStatus(status: number): boolean {
  return (
    status === GEMINI_ROTATION_CONFIG.HTTP_TOO_MANY_REQUESTS ||
    status === GEMINI_ROTATION_CONFIG.HTTP_INTERNAL_SERVER_ERROR ||
    status === GEMINI_ROTATION_CONFIG.HTTP_BAD_GATEWAY ||
    status === GEMINI_ROTATION_CONFIG.HTTP_SERVICE_UNAVAILABLE ||
    status === GEMINI_ROTATION_CONFIG.HTTP_GATEWAY_TIMEOUT
  );
}

export function createAttemptSignal(
  timeoutMs: number = GEMINI_ROTATION_CONFIG.DEFAULT_ATTEMPT_TIMEOUT_MS,
  parentSignal?: AbortSignal,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return parentSignal ? AbortSignal.any([parentSignal, timeoutSignal]) : timeoutSignal;
}

export function getRouterHealthSnapshot(now: number = Date.now()): LlmRouterHealthOutput {
  const pool = parseMultiProviderEnvConfig().providers[LLM_PROVIDER_ID.GEMINI].pool;
  const models = pool.map((entry) => {
    const cooldownRemainingMs = Math.max(0, (cooldownUntilByModel.get(entry.model) ?? 0) - now);
    return { model: entry.model, inCooldown: cooldownRemainingMs > 0, cooldownRemainingMs };
  });
  const coolingDownModels = models.filter((entry) => entry.inCooldown).length;
  const availableModels = models.length - coolingDownModels;
  const isAnyModelAvailable = availableModels > 0;
  const nextAvailableInMs = isAnyModelAvailable
    ? 0
    : models.reduce((min, e) => (e.cooldownRemainingMs < min ? e.cooldownRemainingMs : min), Number.POSITIVE_INFINITY);

  return {
    totalModels: models.length,
    availableModels,
    coolingDownModels,
    isAnyModelAvailable,
    nextAvailableInMs: Number.isFinite(nextAvailableInMs) ? nextAvailableInMs : 0,
    models,
  };
}

function parseLlmGenerateOptions(input: LlmGenerateRequest): ParsedLlmGenerateOptions {
  const systemInstruction = input.systemInstruction.trim();
  if (systemInstruction.length === 0 || !Array.isArray(input.messages) || input.messages.length === 0) {
    throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.INVALID_RESPONSE });
  }
  if (typeof input.timeoutMs === "number" && (!Number.isFinite(input.timeoutMs) || input.timeoutMs <= 0)) {
    throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
  }
  const rawTimeout = input.timeoutMs ?? LLM_RUNTIME_CONFIG.DEFAULT_TIMEOUT_MS;
  const timeoutMs = Number.isFinite(rawTimeout) ? Math.min(LLM_RUNTIME_CONFIG.MAX_TIMEOUT_MS, Math.trunc(rawTimeout)) : LLM_RUNTIME_CONFIG.DEFAULT_TIMEOUT_MS;
  const rawMaxAttempts = input.routing?.maxAttempts ?? input.maxAttempts ?? LLM_RUNTIME_CONFIG.DEFAULT_MAX_ATTEMPTS;
  const maxAttempts = Number.isFinite(rawMaxAttempts)
    ? Math.min(LLM_RUNTIME_CONFIG.MAX_MAX_ATTEMPTS, Math.max(LLM_RUNTIME_CONFIG.MIN_MAX_ATTEMPTS, Math.trunc(rawMaxAttempts)))
    : LLM_RUNTIME_CONFIG.DEFAULT_MAX_ATTEMPTS;
  const temperature =
    typeof input.temperature === "number" && Number.isFinite(input.temperature)
      ? Math.min(LLM_RUNTIME_CONFIG.MAX_TEMPERATURE, Math.max(LLM_RUNTIME_CONFIG.MIN_TEMPERATURE, input.temperature))
      : undefined;
  const thinkingBudget =
    typeof input.thinkingBudget === "number" && Number.isFinite(input.thinkingBudget)
      ? Math.max(LLM_RUNTIME_CONFIG.MIN_THINKING_BUDGET, Math.trunc(input.thinkingBudget))
      : undefined;
  return {
    systemInstruction,
    messages: input.messages,
    tools: input.tools ?? [],
    responseFormat: input.responseFormat ?? LLM_RESPONSE_FORMAT.TEXT,
    ...(temperature !== undefined ? { temperature } : {}),
    ...(thinkingBudget !== undefined ? { thinkingBudget } : {}),
    timeoutMs,
    maxAttempts,
    allowCoolingDownFallback: Boolean(input.routing?.allowCoolingDownFallback ?? input.allowCoolingDownFallback),
    strategy: input.execution?.strategy ?? LLM_EXECUTION_STRATEGY.PRIMARY_WITH_FALLBACK,
    ...(input.execution?.primaryProvider ? { primaryProvider: input.execution.primaryProvider } : {}),
    ...(input.execution?.fallbackProviders ? { fallbackProviders: input.execution.fallbackProviders } : {}),
    ...(input.routing?.preferredModel ? { preferredModel: input.routing.preferredModel } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  };
}

function mapSchemaType(schemaType: LlmSchemaType): Type {
  switch (schemaType) {
    case LLM_SCHEMA_TYPE.OBJECT: return Type.OBJECT;
    case LLM_SCHEMA_TYPE.STRING: return Type.STRING;
    case LLM_SCHEMA_TYPE.NUMBER: return Type.NUMBER;
    case LLM_SCHEMA_TYPE.INTEGER: return Type.INTEGER;
    case LLM_SCHEMA_TYPE.BOOLEAN: return Type.BOOLEAN;
    case LLM_SCHEMA_TYPE.ARRAY: return Type.ARRAY;
  }
}

function toLlmGenerateOutput(response: GenerateContentResponse, model: string): LlmGenerateOutput {
  const toolCalls = (response.functionCalls ?? [])
    .filter((call): call is { name: string; args?: Record<string, unknown> } => typeof call.name === "string" && call.name.length > 0)
    .map((call) => ({ name: call.name, args: (call.args ?? {}) as Record<string, unknown> }));

  const rawContent = response.candidates?.[0]?.content;
  let assistantMessage: LlmMessageRequest | null = null;
  if (rawContent && Array.isArray(rawContent.parts) && rawContent.parts.length > 0) {
    const parts: LlmMessageRequest["parts"] = [];
    for (const part of rawContent.parts) {
      if (typeof part.text === "string") {
        parts.push({ kind: LLM_PART_KIND.TEXT, text: part.text });
      } else if (part.functionCall?.name) {
        parts.push({ kind: LLM_PART_KIND.TOOL_CALL, name: part.functionCall.name, args: (part.functionCall.args ?? {}) as Record<string, unknown> });
      } else if (part.functionResponse?.name) {
        parts.push({ kind: LLM_PART_KIND.TOOL_RESULT, name: part.functionResponse.name, response: (part.functionResponse.response ?? {}) as Record<string, unknown> });
      }
    }
    if (parts.length > 0) {
      assistantMessage = { role: rawContent.role === "model" ? LLM_ROLE.ASSISTANT : LLM_ROLE.USER, parts };
    }
  }

  const usageMetadata = response.usageMetadata;
  const usage = usageMetadata
    ? {
        ...(typeof usageMetadata.promptTokenCount === "number" ? { promptTokens: usageMetadata.promptTokenCount } : {}),
        ...(typeof usageMetadata.candidatesTokenCount === "number" ? { completionTokens: usageMetadata.candidatesTokenCount } : {}),
        ...(typeof usageMetadata.totalTokenCount === "number" ? { totalTokens: usageMetadata.totalTokenCount } : {}),
      }
    : undefined;

  return {
    text: typeof response.text === "string" ? response.text : null,
    toolCalls,
    assistantMessage,
    ...(usage ? { usage } : {}),
    model,
    provider: LLM_PROVIDER_ID.GEMINI,
    finishReason: toolCalls.length > 0 ? LLM_STREAM_FINISH_REASON.TOOL_CALLS : LLM_STREAM_FINISH_REASON.STOP,
  };
}

function parseGroqChoice(raw: Record<string, unknown>, model: string): LlmGenerateOutput {
  const choices = Array.isArray(raw.choices) ? (raw.choices as Array<Record<string, unknown>>) : [];
  const first = choices[0] ?? {};
  const msg = (first.message ?? first.delta ?? {}) as Record<string, unknown>;
  const text = typeof msg.content === "string" ? msg.content : null;
  const rawToolCalls = Array.isArray(msg.tool_calls) ? (msg.tool_calls as Array<Record<string, unknown>>) : [];
  const toolCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  for (const tc of rawToolCalls) {
    const fn = tc.function as { name?: unknown; arguments?: unknown } | undefined;
    if (typeof fn?.name !== "string" || !fn.name) continue;
    let parsedArgs: Record<string, unknown> = {};
    if (typeof fn.arguments === "string" && fn.arguments.trim().length > 0) {
      const parsed: unknown = JSON.parse(fn.arguments);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) parsedArgs = parsed as Record<string, unknown>;
    }
    toolCalls.push({ name: fn.name, args: parsedArgs });
  }
  const rawUsage = raw.usage as { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown } | undefined;
  const finishReason: LlmStreamFinishReason =
    toolCalls.length > 0 ? LLM_STREAM_FINISH_REASON.TOOL_CALLS : first.finish_reason === "length" ? LLM_STREAM_FINISH_REASON.LENGTH : LLM_STREAM_FINISH_REASON.STOP;
  const assistantParts: LlmMessageRequest["parts"] = [
    ...(text ? [{ kind: LLM_PART_KIND.TEXT, text }] : []),
    ...toolCalls.map((c) => ({ kind: LLM_PART_KIND.TOOL_CALL, name: c.name, args: c.args })),
  ];
  return {
    text,
    toolCalls,
    assistantMessage: assistantParts.length > 0 ? { role: LLM_ROLE.ASSISTANT, parts: assistantParts } : null,
    ...(rawUsage ? {
      usage: {
        ...(typeof rawUsage.prompt_tokens === "number" ? { promptTokens: rawUsage.prompt_tokens } : {}),
        ...(typeof rawUsage.completion_tokens === "number" ? { completionTokens: rawUsage.completion_tokens } : {}),
        ...(typeof rawUsage.total_tokens === "number" ? { totalTokens: rawUsage.total_tokens } : {}),
      },
    } : {}),
    model,
    provider: LLM_PROVIDER_ID.GROQ,
    finishReason,
  };
}

function extractUpstreamStatus(err: unknown): number {
  if (!err || typeof err !== "object") return 0;
  const record = err as { status?: unknown; code?: unknown };
  if (typeof record.status === "number" && Number.isFinite(record.status)) return record.status;
  if (typeof record.code === "number" && Number.isFinite(record.code)) return record.code;
  return 0;
}

function isRetryableError(err: unknown, status: number): boolean {
  if (status > 0 && isRetryableGeminiStatus(status)) return true;
  if (err && typeof err === "object") {
    const message = (err as { message?: unknown }).message;
    if (typeof message === "string") {
      return (
        message.includes(String(GEMINI_ROTATION_CONFIG.HTTP_TOO_MANY_REQUESTS)) ||
        message.includes(GEMINI_ROTATION_CONFIG.RESOURCE_EXHAUSTED_TOKEN)
      );
    }
  }
  return false;
}

function mapAttemptError(
  err: unknown,
  parentSignal: AbortSignal | undefined,
  attemptSignal: AbortSignal,
): AiServiceUnavailableError {
  if (err instanceof AiServiceUnavailableError) return err;
  if (parentSignal?.aborted) {
    return new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT, cause: err instanceof Error ? err.name : String(err) });
  }
  if (
    attemptSignal.aborted &&
    err instanceof Error &&
    (err.name === COMMON_RUNTIME.TIMEOUT_ERROR || err.name === COMMON_RUNTIME.ABORT_ERROR)
  ) {
    return new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT, cause: err.name });
  }
  const status = extractUpstreamStatus(err);
  if (status === GEMINI_ROTATION_CONFIG.HTTP_TOO_MANY_REQUESTS) {
    return new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.RATE_LIMITED, upstreamStatus: status });
  }
  return new AiServiceUnavailableError({
    reason: LLM_ERROR_REASON.UPSTREAM_ERROR,
    ...(status > 0 ? { upstreamStatus: status } : { cause: err instanceof Error ? err.name : String(err) }),
  });
}

function resolveProviderChain(
  options: ParsedLlmGenerateOptions,
  envConfig: ParsedMultiProviderConfig,
): LlmProviderId[] {
  const primary = options.primaryProvider ?? envConfig.primaryProvider;
  const defaultFallbacks: LlmProviderId[] =
    primary === LLM_PROVIDER_ID.GEMINI ? [LLM_PROVIDER_ID.GROQ] : [LLM_PROVIDER_ID.GEMINI];
  const requested =
    options.strategy === LLM_EXECUTION_STRATEGY.SINGLE_PROVIDER
      ? [primary]
      : [primary, ...(options.fallbackProviders ?? defaultFallbacks)];

  const unique: LlmProviderId[] = [];
  for (const id of requested) {
    if (!unique.includes(id)) unique.push(id);
  }
  const configured = unique.filter((id) => Boolean(envConfig.providers[id].apiKey));
  if (configured.length === 0) {
    throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.MISSING_API_KEY });
  }
  return configured;
}

export function isLlmConfigured(): boolean {
  const config = parseMultiProviderEnvConfig();
  return Boolean(
    config.providers[LLM_PROVIDER_ID.GEMINI].apiKey ||
      config.providers[LLM_PROVIDER_ID.GROQ].apiKey,
  );
}

export function getLlmHealthSnapshot(now: number = Date.now()): LlmRouterHealthOutput {
  const config = parseMultiProviderEnvConfig();
  const base = getRouterHealthSnapshot(now);
  const groqAvailable = config.providers[LLM_PROVIDER_ID.GROQ].pool.filter(
    (entry) => !isModelInCooldown(entry.model, now),
  ).length;
  return {
    ...base,
    providers: {
      [LLM_PROVIDER_ID.GEMINI]: {
        configured: Boolean(config.providers[LLM_PROVIDER_ID.GEMINI].apiKey),
        availableModels: base.availableModels,
      },
      [LLM_PROVIDER_ID.GROQ]: {
        configured: Boolean(config.providers[LLM_PROVIDER_ID.GROQ].apiKey),
        availableModels: groqAvailable,
      },
    },
  };
}

async function runModelCompleteLoop(
  candidates: readonly string[],
  options: ParsedLlmGenerateOptions,
  executeModel: (model: string, attemptSignal: AbortSignal) => Promise<LlmGenerateOutput>,
): Promise<LlmGenerateOutput> {
  const deadlineMs = Date.now() + options.timeoutMs;
  const attemptComplete = async (index: number): Promise<LlmGenerateOutput> => {
    if (options.signal?.aborted) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
    const model = candidates[index];
    if (!model) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.UPSTREAM_ERROR });
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
    const attemptTimeoutMs = Math.max(1, Math.min(remainingMs, Math.ceil(remainingMs / (candidates.length - index))));
    const attemptController = new AbortController();
    const attemptSignal = createAttemptSignal(attemptTimeoutMs, options.signal ? AbortSignal.any([attemptController.signal, options.signal]) : attemptController.signal);
    let modelTimer: ReturnType<typeof setTimeout> | null = null;
    let onParentAbort: (() => void) | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        modelTimer = setTimeout(() => { attemptController.abort(); reject(new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT })); }, attemptTimeoutMs);
        if (options.signal) {
          onParentAbort = (): void => { attemptController.abort(); reject(new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT })); };
          if (options.signal.aborted) onParentAbort();
          else options.signal.addEventListener(COMMON_RUNTIME.ABORT_EVENT, onParentAbort, { once: true });
        }
      });
      return await Promise.race([executeModel(model, attemptSignal), timeoutPromise]);
    } catch (err) {
      const mappedError = mapAttemptError(err, options.signal, attemptSignal);
      if (options.signal?.aborted) throw mappedError;
      const status = extractUpstreamStatus(err);
      const isTimeout = mappedError.details?.reason === LLM_ERROR_REASON.TIMEOUT;
      const retryable = isTimeout || isRetryableError(err, status);
      if (retryable) markModelCooldown(model);
      if (!retryable || index >= candidates.length - 1) throw mappedError;
      if (!isTimeout) {
        const delayMs = LLM_RUNTIME_CONFIG.RETRY_BASE_DELAY_MS * 2 ** index + Math.floor(Math.random() * LLM_RUNTIME_CONFIG.RETRY_JITTER_MS);
        if (deadlineMs - Date.now() <= delayMs) throw mappedError;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      return attemptComplete(index + 1);
    } finally {
      if (modelTimer !== null) clearTimeout(modelTimer);
      if (options.signal && onParentAbort) options.signal.removeEventListener(COMMON_RUNTIME.ABORT_EVENT, onParentAbort);
    }
  };
  return attemptComplete(0);
}

async function* runModelStreamLoop(
  candidates: readonly string[],
  options: ParsedLlmGenerateOptions,
  executeStream: (model: string, attemptSignal: AbortSignal) => AsyncIterable<LlmGenerateOutput>,
): AsyncIterable<LlmGenerateOutput> {
  const deadlineMs = Date.now() + options.timeoutMs;
  const attemptStream = async function* (index: number): AsyncIterable<LlmGenerateOutput> {
    if (options.signal?.aborted) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
    const model = candidates[index];
    if (!model) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.UPSTREAM_ERROR });
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
    const attemptSignal = createAttemptSignal(remainingMs, options.signal);
    let emittedChunk = false;
    try {
      for await (const chunk of executeStream(model, attemptSignal)) { emittedChunk = true; yield chunk; }
    } catch (err) {
      const mappedError = mapAttemptError(err, options.signal, attemptSignal);
      if (options.signal?.aborted) throw mappedError;
      const status = extractUpstreamStatus(err);
      const isTimeout = mappedError.details?.reason === LLM_ERROR_REASON.TIMEOUT;
      const retryable = !emittedChunk && (isTimeout || isRetryableError(err, status));
      if (retryable) markModelCooldown(model);
      if (!retryable || index >= candidates.length - 1) throw mappedError;
      if (!isTimeout) {
        const delayMs = LLM_RUNTIME_CONFIG.RETRY_BASE_DELAY_MS * 2 ** index + Math.floor(Math.random() * LLM_RUNTIME_CONFIG.RETRY_JITTER_MS);
        if (deadlineMs - Date.now() <= delayMs) throw mappedError;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      yield* attemptStream(index + 1);
    }
  };
  yield* attemptStream(0);
}

export function createLlmProvider(): LlmProvider {
  const buildDriver = (
    id: LlmProviderId,
    options: ParsedLlmGenerateOptions,
    envConfig: ParsedMultiProviderConfig,
  ): LlmProvider => {
    const runtime = envConfig.providers[id];
    if (!runtime.apiKey) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.MISSING_API_KEY });
    const apiKey = runtime.apiKey;
    const ordered = id === LLM_PROVIDER_ID.GEMINI ? selectModelOrder() : orderModelPool(runtime.pool);
    const withPreferred = options.preferredModel && ordered.includes(options.preferredModel) ? [options.preferredModel, ...ordered.filter((m) => m !== options.preferredModel)] : ordered;
    const available = withPreferred.filter((model) => !isModelInCooldown(model));
    const selected = available.length > 0 ? available : options.allowCoolingDownFallback ? withPreferred : [];
    if (selected.length === 0) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.ALL_MODELS_COOLING_DOWN });
    const candidates = selected.slice(0, options.maxAttempts);

    if (id === LLM_PROVIDER_ID.GROQ) {
      const groqMessages: Array<Record<string, unknown>> = [{ role: LLM_ROLE.SYSTEM, content: options.systemInstruction }];
      for (const msg of options.messages) {
        const textParts: string[] = [];
        const toolCalls: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }> = [];
        for (const part of msg.parts) {
          if (part.kind === LLM_PART_KIND.TEXT) textParts.push(part.text);
          else if (part.kind === LLM_PART_KIND.TOOL_CALL) {
            toolCalls.push({ id: `call_${part.name}_${toolCalls.length}`, type: "function", function: { name: part.name, arguments: JSON.stringify(part.args) } });
          } else if (part.kind === LLM_PART_KIND.TOOL_RESULT) {
            groqMessages.push({ role: LLM_ROLE.TOOL, tool_call_id: `call_${part.name}_0`, name: part.name, content: JSON.stringify(part.response) });
          }
        }
        if (msg.role === LLM_ROLE.ASSISTANT && (textParts.length > 0 || toolCalls.length > 0)) {
          groqMessages.push({ role: LLM_ROLE.ASSISTANT, content: textParts.length > 0 ? textParts.join("\n") : null, ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}) });
        } else if (textParts.length > 0) {
          groqMessages.push({ role: LLM_ROLE.USER, content: textParts.join("\n") });
        }
      }
      const groqTools = options.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
      const buildBody = (model: string, stream: boolean): string =>
        JSON.stringify({
          model,
          messages: groqMessages,
          stream,
          ...(groqTools.length > 0 ? { tools: groqTools } : {}),
          ...(options.responseFormat === LLM_RESPONSE_FORMAT.JSON ? { response_format: { type: "json_object" } } : {}),
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        });

      return {
        complete: () =>
          runModelCompleteLoop(candidates, options, async (model, attemptSignal) => {
            const res = await fetch(LLM_RUNTIME_CONFIG.GROQ_API_URL, {
              method: "POST",
              headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": LLM_RUNTIME_CONFIG.RESPONSE_MIME_TYPE_JSON },
              body: buildBody(model, false),
              signal: attemptSignal,
            });
            if (!res.ok) throw Object.assign(new Error(`HTTP_${res.status}`), { status: res.status });
            return parseGroqChoice((await res.json()) as Record<string, unknown>, model);
          }),
        stream: () =>
          runModelStreamLoop(candidates, options, async function* (model, attemptSignal) {
            const res = await fetch(LLM_RUNTIME_CONFIG.GROQ_API_URL, {
              method: "POST",
              headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": LLM_RUNTIME_CONFIG.RESPONSE_MIME_TYPE_JSON },
              body: buildBody(model, true),
              signal: attemptSignal,
            });
            if (!res.ok || !res.body) throw Object.assign(new Error(`HTTP_${res.status}`), { status: res.status });
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload || payload === "[DONE]") continue;
                yield parseGroqChoice(JSON.parse(payload) as Record<string, unknown>, model);
              }
            }
          }),
      };
    }

    const client = new GoogleGenAI({ apiKey });
    const contents: Content[] = options.messages.map((message) => ({
      role: message.role === LLM_ROLE.ASSISTANT ? "model" : "user",
      parts: message.parts.map((part): Part => {
        switch (part.kind) {
          case LLM_PART_KIND.TEXT: return { text: part.text };
          case LLM_PART_KIND.TOOL_CALL: return { functionCall: { name: part.name, args: part.args } };
          case LLM_PART_KIND.TOOL_RESULT: return { functionResponse: { name: part.name, response: part.response } };
        }
      }),
    }));
    const functionDeclarations: FunctionDeclaration[] = options.tools.map((tool) => {
      const properties: Record<string, Schema> = {};
      for (const [key, prop] of Object.entries(tool.parameters.properties)) {
        properties[key] = {
          type: mapSchemaType(prop.type),
          ...(prop.description ? { description: prop.description } : {}),
          ...(prop.enum ? { enum: [...prop.enum] } : {}),
        };
      }
      return {
        name: tool.name,
        description: tool.description,
        parameters: {
          type: mapSchemaType(tool.parameters.type),
          properties,
          ...(tool.parameters.required ? { required: [...tool.parameters.required] } : {}),
        },
      };
    });
    const buildGeminiConfig = (model: string, abortSignal: AbortSignal): Record<string, unknown> => {
      const thinkingBudget =
        options.thinkingBudget !== undefined
          ? options.thinkingBudget
          : model.startsWith(LLM_RUNTIME_CONFIG.THINKING_DISABLED_MODEL_PREFIX)
            ? LLM_RUNTIME_CONFIG.MIN_THINKING_BUDGET
            : undefined;
      return {
        systemInstruction: options.systemInstruction,
        ...(functionDeclarations.length > 0 ? { tools: [{ functionDeclarations }] } : {}),
        ...(options.responseFormat === LLM_RESPONSE_FORMAT.JSON ? { responseMimeType: LLM_RUNTIME_CONFIG.RESPONSE_MIME_TYPE_JSON } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        ...(thinkingBudget !== undefined ? { thinkingConfig: { thinkingBudget } } : {}),
        abortSignal,
      };
    };

    return {
      complete: () =>
        runModelCompleteLoop(candidates, options, async (model, attemptSignal) => {
          const response = await client.models.generateContent({ model, contents, config: buildGeminiConfig(model, attemptSignal) });
          if (!response) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.INVALID_RESPONSE, upstreamStatus: 0 });
          return toLlmGenerateOutput(response, model);
        }),
      stream: () =>
        runModelStreamLoop(candidates, options, async function* (model, attemptSignal) {
          const responseStream = await client.models.generateContentStream({ model, contents, config: buildGeminiConfig(model, attemptSignal) });
          for await (const chunk of responseStream) yield toLlmGenerateOutput(chunk, model);
        }),
    };
  };

  return {
    async complete(request: LlmGenerateRequest): Promise<LlmGenerateOutput> {
      const options = parseLlmGenerateOptions(request);
      if (options.signal?.aborted) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
      const envConfig = parseMultiProviderEnvConfig();
      const chain = resolveProviderChain(options, envConfig);
      const attemptedProviders: LlmProviderId[] = [];

      const runProvider = async (index: number): Promise<LlmGenerateOutput> => {
        const providerId = chain[index];
        if (!providerId) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.UPSTREAM_ERROR });
        attemptedProviders.push(providerId);
        try {
          const output = await buildDriver(providerId, options, envConfig).complete(request);
          return { ...output, attemptedProviders: [...attemptedProviders] };
        } catch (err) {
          const reason = err instanceof AiServiceUnavailableError ? err.details?.reason : undefined;
          const canFallback =
            !options.signal?.aborted &&
            index < chain.length - 1 &&
            (reason === LLM_ERROR_REASON.TIMEOUT ||
              reason === LLM_ERROR_REASON.ALL_MODELS_COOLING_DOWN ||
              reason === LLM_ERROR_REASON.RATE_LIMITED ||
              reason === LLM_ERROR_REASON.UPSTREAM_ERROR);
          if (!canFallback) throw err;
          return runProvider(index + 1);
        }
      };
      return runProvider(0);
    },

    async *stream(request: LlmGenerateRequest): AsyncIterable<LlmGenerateOutput> {
      const options = parseLlmGenerateOptions(request);
      if (options.signal?.aborted) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
      const envConfig = parseMultiProviderEnvConfig();
      const chain = resolveProviderChain(options, envConfig);
      const attemptedProviders: LlmProviderId[] = [];

      const runStreamProvider = async function* (index: number): AsyncIterable<LlmGenerateOutput> {
        const providerId = chain[index];
        if (!providerId) throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.UPSTREAM_ERROR });
        attemptedProviders.push(providerId);
        let emitted = false;
        try {
          for await (const chunk of buildDriver(providerId, options, envConfig).stream(request)) {
            emitted = true;
            yield { ...chunk, attemptedProviders: [...attemptedProviders] };
          }
        } catch (err) {
          const reason = err instanceof AiServiceUnavailableError ? err.details?.reason : undefined;
          const canFallback =
            !emitted &&
            !options.signal?.aborted &&
            index < chain.length - 1 &&
            (reason === LLM_ERROR_REASON.TIMEOUT ||
              reason === LLM_ERROR_REASON.ALL_MODELS_COOLING_DOWN ||
              reason === LLM_ERROR_REASON.RATE_LIMITED ||
              reason === LLM_ERROR_REASON.UPSTREAM_ERROR);
          if (!canFallback) throw err;
          yield* runStreamProvider(index + 1);
        }
      };
      yield* runStreamProvider(0);
    },
  };
}
