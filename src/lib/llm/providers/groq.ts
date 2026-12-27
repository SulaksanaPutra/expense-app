import { AiServiceUnavailableError } from "@/lib/errors";
import {
  mapProviderAttemptError,
  runProviderCompleteWithFallback,
  selectCandidateModels,
} from "@/lib/llm/providers/shared";
import type {
  LlmProvider,
  LlmProviderEnvSettings,
  LlmRequest,
  LlmResponse,
  LlmStreamOptions,
} from "@/lib/llm/types";
import {
  LLM_ERROR_REASON,
  LLM_PART_KIND,
  LLM_PROVIDER_ID,
  LLM_RESPONSE_FORMAT,
  LLM_ROLE,
  LLM_RUNTIME_CONFIG,
  LLM_STREAM_FINISH_REASON,
  type LlmStreamFinishReason,
} from "@/types";

function parseGroqResponse(
  raw: Record<string, unknown>,
  model: string,
): LlmResponse {
  const choices = Array.isArray(raw.choices)
    ? (raw.choices as Array<Record<string, unknown>>)
    : [];
  const first = choices[0] ?? {};
  const msg = (first.message ?? first.delta ?? {}) as Record<string, unknown>;
  const text = typeof msg.content === "string" ? msg.content : null;
  const rawToolCalls = Array.isArray(msg.tool_calls)
    ? (msg.tool_calls as Array<Record<string, unknown>>)
    : [];
  const toolCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  for (const tc of rawToolCalls) {
    const fn = tc.function as
      | { name?: unknown; arguments?: unknown }
      | undefined;
    if (typeof fn?.name !== "string" || !fn.name) continue;
    let parsedArgs: Record<string, unknown> = {};
    if (typeof fn.arguments === "string" && fn.arguments.trim().length > 0) {
      const parsed: unknown = JSON.parse(fn.arguments);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        parsedArgs = parsed as Record<string, unknown>;
      }
    }
    toolCalls.push({ name: fn.name, args: parsedArgs });
  }

  const rawUsage = raw.usage as
    | {
        prompt_tokens?: unknown;
        completion_tokens?: unknown;
        total_tokens?: unknown;
      }
    | undefined;
  const finishReason: LlmStreamFinishReason =
    toolCalls.length > 0
      ? LLM_STREAM_FINISH_REASON.TOOL_CALLS
      : first.finish_reason === "length"
        ? LLM_STREAM_FINISH_REASON.LENGTH
        : LLM_STREAM_FINISH_REASON.STOP;

  const assistantParts: NonNullable<LlmResponse["assistantMessage"]>["parts"] =
    [
      ...(text ? [{ kind: LLM_PART_KIND.TEXT, text }] : []),
      ...toolCalls.map((c) => ({
        kind: LLM_PART_KIND.TOOL_CALL,
        name: c.name,
        args: c.args,
      })),
    ];

  return {
    text,
    toolCalls,
    assistantMessage:
      assistantParts.length > 0
        ? { role: LLM_ROLE.ASSISTANT, parts: assistantParts }
        : null,
    ...(rawUsage
      ? {
          usage: {
            ...(typeof rawUsage.prompt_tokens === "number"
              ? { promptTokens: rawUsage.prompt_tokens }
              : {}),
            ...(typeof rawUsage.completion_tokens === "number"
              ? { completionTokens: rawUsage.completion_tokens }
              : {}),
            ...(typeof rawUsage.total_tokens === "number"
              ? { totalTokens: rawUsage.total_tokens }
              : {}),
          },
        }
      : {}),
    model,
    provider: LLM_PROVIDER_ID.GROQ,
    finishReason,
  };
}

function buildGroqRequestBody(
  request: LlmRequest,
  model: string,
  stream: boolean,
): string {
  const messages: Array<Record<string, unknown>> = [
    { role: LLM_ROLE.SYSTEM, content: request.systemInstruction },
  ];
  let toolCallSeq = 0;
  const pendingToolCallIds: string[] = [];
  for (const msg of request.messages) {
    const textParts: string[] = [];
    const toolCalls: Array<{
      id: string;
      type: "function";
      function: { name: string; arguments: string };
    }> = [];
    for (const part of msg.parts) {
      if (part.kind === LLM_PART_KIND.TEXT) {
        textParts.push(part.text);
      } else if (part.kind === LLM_PART_KIND.TOOL_CALL) {
        const callId = `call_${part.name}_${toolCallSeq}`;
        toolCallSeq += 1;
        pendingToolCallIds.push(callId);
        toolCalls.push({
          id: callId,
          type: "function",
          function: {
            name: part.name,
            arguments: JSON.stringify(part.args),
          },
        });
      } else if (part.kind === LLM_PART_KIND.TOOL_RESULT) {
        const callId = pendingToolCallIds.shift() ?? `call_${part.name}_0`;
        messages.push({
          role: LLM_ROLE.TOOL,
          tool_call_id: callId,
          name: part.name,
          content: JSON.stringify(part.response),
        });
      }
    }
    if (
      msg.role === LLM_ROLE.ASSISTANT &&
      (textParts.length > 0 || toolCalls.length > 0)
    ) {
      messages.push({
        role: LLM_ROLE.ASSISTANT,
        content: textParts.length > 0 ? textParts.join("\n") : null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
    } else if (textParts.length > 0) {
      messages.push({ role: LLM_ROLE.USER, content: textParts.join("\n") });
    }
  }

  const tools = (request.tools ?? []).map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  const temperature =
    typeof request.temperature === "number" &&
    Number.isFinite(request.temperature)
      ? Math.min(
          LLM_RUNTIME_CONFIG.MAX_TEMPERATURE,
          Math.max(LLM_RUNTIME_CONFIG.MIN_TEMPERATURE, request.temperature),
        )
      : undefined;

  return JSON.stringify({
    model,
    messages,
    stream,
    ...(tools.length > 0 ? { tools } : {}),
    ...(request.responseFormat === LLM_RESPONSE_FORMAT.JSON
      ? { response_format: { type: "json_object" } }
      : {}),
    ...(temperature !== undefined ? { temperature } : {}),
  });
}

export function createGroqProvider(
  settings: LlmProviderEnvSettings,
): LlmProvider {
  const models =
    settings.models.length > 0
      ? settings.models
      : [LLM_RUNTIME_CONFIG.GROQ_DEFAULT_MODEL];

  const getApiKey = (): string => {
    const apiKey = settings.apiKey?.trim();
    if (!apiKey) {
      throw new AiServiceUnavailableError({
        reason: LLM_ERROR_REASON.MISSING_API_KEY,
      });
    }
    return apiKey;
  };

  return {
    name: LLM_PROVIDER_ID.GROQ,

    async complete(request: LlmRequest): Promise<LlmResponse> {
      const apiKey = getApiKey();
      return runProviderCompleteWithFallback(
        models,
        request,
        async (model, attemptSignal) => {
          const res = await fetch(LLM_RUNTIME_CONFIG.GROQ_API_URL, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": LLM_RUNTIME_CONFIG.RESPONSE_MIME_TYPE_JSON,
            },
            body: buildGroqRequestBody(request, model, false),
            signal: attemptSignal,
          });
          if (!res.ok) {
            throw Object.assign(new Error(`HTTP_${res.status}`), {
              status: res.status,
            });
          }
          return parseGroqResponse(
            (await res.json()) as Record<string, unknown>,
            model,
          );
        },
      );
    },

    async *stream(
      request: LlmRequest,
      options?: LlmStreamOptions,
    ): AsyncIterable<LlmResponse> {
      const apiKey = getApiKey();
      const parentSignal = options?.signal ?? request.signal;
      if (parentSignal?.aborted) {
        throw new AiServiceUnavailableError({
          reason: LLM_ERROR_REASON.TIMEOUT,
        });
      }

      const candidates = selectCandidateModels(models, request);
      const effectiveTimeout =
        options?.timeoutMs ??
        request.timeoutMs ??
        LLM_RUNTIME_CONFIG.DEFAULT_TIMEOUT_MS;
      let lastError: AiServiceUnavailableError | null = null;
      for (const model of candidates) {
        const timeoutSignal = AbortSignal.timeout(
          Math.min(
            LLM_RUNTIME_CONFIG.MAX_TIMEOUT_MS,
            Math.max(1, Math.trunc(effectiveTimeout)),
          ),
        );
        const attemptSignal = parentSignal
          ? AbortSignal.any([parentSignal, timeoutSignal])
          : timeoutSignal;
        let emittedChunk = false;
        try {
          const res = await fetch(LLM_RUNTIME_CONFIG.GROQ_API_URL, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": LLM_RUNTIME_CONFIG.RESPONSE_MIME_TYPE_JSON,
            },
            body: buildGroqRequestBody(request, model, true),
            signal: attemptSignal,
          });
          if (!res.ok || !res.body) {
            throw Object.assign(new Error(`HTTP_${res.status}`), {
              status: res.status,
            });
          }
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
              emittedChunk = true;
              const mapped = parseGroqResponse(
                JSON.parse(payload) as Record<string, unknown>,
                model,
              );
              if (options?.onChunk) {
                await options.onChunk(mapped);
              }
              yield mapped;
            }
          }
          return;
        } catch (err) {
          lastError = mapProviderAttemptError(err, parentSignal, attemptSignal);
          if (emittedChunk || parentSignal?.aborted) {
            throw lastError;
          }
        }
      }

      throw (
        lastError ??
        new AiServiceUnavailableError({
          reason: LLM_ERROR_REASON.UPSTREAM_ERROR,
        })
      );
    },
  };
}
