import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
  type Schema,
} from "@google/genai";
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
  GEMINI_ROTATION_CONFIG,
  LLM_ERROR_REASON,
  LLM_PART_KIND,
  LLM_PROVIDER_ID,
  LLM_RESPONSE_FORMAT,
  LLM_ROLE,
  LLM_RUNTIME_CONFIG,
  LLM_SCHEMA_TYPE,
  LLM_STREAM_FINISH_REASON,
  type LlmSchemaType,
} from "@/types";

const GEMINI_SCHEMA_TYPE_MAP: Record<LlmSchemaType, Type> = {
  [LLM_SCHEMA_TYPE.OBJECT]: Type.OBJECT,
  [LLM_SCHEMA_TYPE.STRING]: Type.STRING,
  [LLM_SCHEMA_TYPE.NUMBER]: Type.NUMBER,
  [LLM_SCHEMA_TYPE.INTEGER]: Type.INTEGER,
  [LLM_SCHEMA_TYPE.BOOLEAN]: Type.BOOLEAN,
  [LLM_SCHEMA_TYPE.ARRAY]: Type.ARRAY,
};

function toGeminiLlmResponse(
  response: GenerateContentResponse,
  model: string,
): LlmResponse {
  const rawContent = response.candidates?.[0]?.content;
  const partSignatures: Array<string | undefined> = [];
  if (rawContent && Array.isArray(rawContent.parts)) {
    for (const part of rawContent.parts) {
      if (part.functionCall?.name) {
        partSignatures.push(
          typeof part.thoughtSignature === "string" &&
            part.thoughtSignature.length > 0
            ? part.thoughtSignature
            : undefined,
        );
      }
    }
  }

  const toolCalls = (response.functionCalls ?? [])
    .filter(
      (call): call is { name: string; args?: Record<string, unknown> } =>
        typeof call.name === "string" && call.name.length > 0,
    )
    .map((call, index) => {
      const sig = partSignatures[index];
      return {
        name: call.name,
        args: (call.args ?? {}) as Record<string, unknown>,
        ...(sig ? { thoughtSignature: sig } : {}),
      };
    });

  let assistantMessage: LlmResponse["assistantMessage"] = null;
  if (
    rawContent &&
    Array.isArray(rawContent.parts) &&
    rawContent.parts.length > 0
  ) {
    const parts: NonNullable<LlmResponse["assistantMessage"]>["parts"] = [];
    for (const part of rawContent.parts) {
      if (typeof part.text === "string") {
        parts.push({ kind: LLM_PART_KIND.TEXT, text: part.text });
      } else if (part.functionCall?.name) {
        const sig =
          typeof part.thoughtSignature === "string" &&
          part.thoughtSignature.length > 0
            ? part.thoughtSignature
            : undefined;
        parts.push({
          kind: LLM_PART_KIND.TOOL_CALL,
          name: part.functionCall.name,
          args: (part.functionCall.args ?? {}) as Record<string, unknown>,
          ...(sig ? { thoughtSignature: sig } : {}),
        });
      } else if (part.functionResponse?.name) {
        parts.push({
          kind: LLM_PART_KIND.TOOL_RESULT,
          name: part.functionResponse.name,
          response: (part.functionResponse.response ?? {}) as Record<
            string,
            unknown
          >,
        });
      }
    }
    if (parts.length > 0) {
      assistantMessage = {
        role: rawContent.role === "model" ? LLM_ROLE.ASSISTANT : LLM_ROLE.USER,
        parts,
      };
    }
  }

  const usageMetadata = response.usageMetadata;
  const usage = usageMetadata
    ? {
        ...(typeof usageMetadata.promptTokenCount === "number"
          ? { promptTokens: usageMetadata.promptTokenCount }
          : {}),
        ...(typeof usageMetadata.candidatesTokenCount === "number"
          ? { completionTokens: usageMetadata.candidatesTokenCount }
          : {}),
        ...(typeof usageMetadata.totalTokenCount === "number"
          ? { totalTokens: usageMetadata.totalTokenCount }
          : {}),
      }
    : undefined;

  return {
    text: typeof response.text === "string" ? response.text : null,
    toolCalls,
    assistantMessage,
    ...(usage ? { usage } : {}),
    model,
    provider: LLM_PROVIDER_ID.GEMINI,
    finishReason:
      toolCalls.length > 0
        ? LLM_STREAM_FINISH_REASON.TOOL_CALLS
        : LLM_STREAM_FINISH_REASON.STOP,
  };
}

function buildGeminiPayload(
  request: LlmRequest,
  model: string,
  abortSignal: AbortSignal,
): { contents: Content[]; config: Record<string, unknown> } {
  const supportsThinkingBudget = model.startsWith(
    LLM_RUNTIME_CONFIG.THINKING_DISABLED_MODEL_PREFIX,
  );
  const contents: Content[] = request.messages.map((message) => ({
    role: message.role === LLM_ROLE.ASSISTANT ? "model" : "user",
    parts: message.parts.map((part): Part => {
      switch (part.kind) {
        case LLM_PART_KIND.TEXT:
          return { text: part.text };
        case LLM_PART_KIND.TOOL_CALL: {
          const thoughtSignature =
            part.thoughtSignature ??
            (!supportsThinkingBudget
              ? LLM_RUNTIME_CONFIG.SKIP_THOUGHT_SIGNATURE_VALIDATOR
              : undefined);
          return {
            functionCall: { name: part.name, args: part.args },
            ...(thoughtSignature ? { thoughtSignature } : {}),
          };
        }
        case LLM_PART_KIND.TOOL_RESULT:
          return {
            functionResponse: { name: part.name, response: part.response },
          };
      }
    }),
  }));

  const functionDeclarations: FunctionDeclaration[] = (request.tools ?? []).map(
    (tool) => {
      const properties: Record<string, Schema> = {};
      for (const [key, prop] of Object.entries(tool.parameters.properties)) {
        properties[key] = {
          type: GEMINI_SCHEMA_TYPE_MAP[prop.type],
          ...(prop.description ? { description: prop.description } : {}),
          ...(prop.enum ? { enum: [...prop.enum] } : {}),
        };
      }
      return {
        name: tool.name,
        description: tool.description,
        parameters: {
          type: GEMINI_SCHEMA_TYPE_MAP[tool.parameters.type],
          properties,
          ...(tool.parameters.required
            ? { required: [...tool.parameters.required] }
            : {}),
        },
      };
    },
  );

  const thinkingBudget = !supportsThinkingBudget
    ? undefined
    : typeof request.thinkingBudget === "number" &&
        Number.isFinite(request.thinkingBudget)
      ? Math.max(
          LLM_RUNTIME_CONFIG.MIN_THINKING_BUDGET,
          Math.trunc(request.thinkingBudget),
        )
      : LLM_RUNTIME_CONFIG.MIN_THINKING_BUDGET;

  const temperature =
    typeof request.temperature === "number" &&
    Number.isFinite(request.temperature)
      ? Math.min(
          LLM_RUNTIME_CONFIG.MAX_TEMPERATURE,
          Math.max(LLM_RUNTIME_CONFIG.MIN_TEMPERATURE, request.temperature),
        )
      : undefined;

  return {
    contents,
    config: {
      systemInstruction: request.systemInstruction,
      ...(functionDeclarations.length > 0
        ? { tools: [{ functionDeclarations }] }
        : {}),
      ...(request.responseFormat === LLM_RESPONSE_FORMAT.JSON
        ? { responseMimeType: LLM_RUNTIME_CONFIG.RESPONSE_MIME_TYPE_JSON }
        : {}),
      ...(temperature !== undefined ? { temperature } : {}),
      ...(thinkingBudget !== undefined
        ? { thinkingConfig: { thinkingBudget } }
        : {}),
      abortSignal,
    },
  };
}

export function createGeminiProvider(
  settings: LlmProviderEnvSettings,
): LlmProvider {
  const models =
    settings.models.length > 0
      ? settings.models
      : [GEMINI_ROTATION_CONFIG.DEFAULT_MODEL];

  const getClient = (): GoogleGenAI => {
    const apiKey = settings.apiKey?.trim();
    if (!apiKey) {
      throw new AiServiceUnavailableError({
        reason: LLM_ERROR_REASON.MISSING_API_KEY,
      });
    }
    return new GoogleGenAI({ apiKey });
  };

  return {
    name: LLM_PROVIDER_ID.GEMINI,

    async complete(request: LlmRequest): Promise<LlmResponse> {
      const client = getClient();
      return runProviderCompleteWithFallback(
        models,
        request,
        async (model, attemptSignal) => {
          const { contents, config } = buildGeminiPayload(
            request,
            model,
            attemptSignal,
          );
          const response = await client.models.generateContent({
            model,
            contents,
            config,
          });
          if (!response) {
            throw new AiServiceUnavailableError({
              reason: LLM_ERROR_REASON.INVALID_RESPONSE,
              upstreamStatus: 0,
            });
          }
          return toGeminiLlmResponse(response, model);
        },
      );
    },

    async *stream(
      request: LlmRequest,
      options?: LlmStreamOptions,
    ): AsyncIterable<LlmResponse> {
      const client = getClient();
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
          const { contents, config } = buildGeminiPayload(
            request,
            model,
            attemptSignal,
          );
          const responseStream = await client.models.generateContentStream({
            model,
            contents,
            config,
          });
          for await (const chunk of responseStream) {
            emittedChunk = true;
            const mapped = toGeminiLlmResponse(chunk, model);
            if (options?.onChunk) {
              await options.onChunk(mapped);
            }
            yield mapped;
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
