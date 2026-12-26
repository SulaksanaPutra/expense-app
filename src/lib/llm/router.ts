import { AiServiceUnavailableError } from "@/lib/errors";
import { parseLlmEnvConfig } from "@/lib/llm/config";
import { createProviderRegistry } from "@/lib/llm/providers";
import type {
  LlmEnvConfig,
  LlmProvider,
  LlmRequest,
  LlmResponse,
  LlmStreamOptions,
  ProviderName,
} from "@/lib/llm/types";
import {
  LLM_ERROR_REASON,
  LLM_EXECUTION_STRATEGY,
  LLM_PROVIDER_ID,
} from "@/types";

function resolveProviderOrder(
  request: LlmRequest,
  config: LlmEnvConfig,
): readonly ProviderName[] {
  const overridePrimary = request.execution?.primaryProvider;
  const overrideFallbacks = request.execution?.fallbackProviders;
  const strategy =
    request.execution?.strategy ?? LLM_EXECUTION_STRATEGY.PRIMARY_WITH_FALLBACK;

  let requested: readonly ProviderName[];
  if (overridePrimary) {
    requested =
      strategy === LLM_EXECUTION_STRATEGY.SINGLE_PROVIDER
        ? [overridePrimary]
        : [
            overridePrimary,
            ...(overrideFallbacks ??
              config.providers.filter((p) => p !== overridePrimary)),
          ];
  } else if (strategy === LLM_EXECUTION_STRATEGY.SINGLE_PROVIDER) {
    const first = config.providers[0];
    requested = first ? [first] : [];
  } else {
    requested = config.providers;
  }

  const unique: ProviderName[] = [];
  for (const name of requested) {
    if (!unique.includes(name)) {
      unique.push(name);
    }
  }

  const configured = unique.filter((name) =>
    name === LLM_PROVIDER_ID.GEMINI
      ? Boolean(config.gemini.apiKey)
      : Boolean(config.groq.apiKey),
  );
  if (configured.length === 0) {
    throw new AiServiceUnavailableError({
      reason: LLM_ERROR_REASON.MISSING_API_KEY,
    });
  }
  return configured;
}

export function createLlmRouter(
  env: Record<string, string | undefined> = process.env,
): LlmProvider {
  return {
    async complete(request: LlmRequest): Promise<LlmResponse> {
      if (request.signal?.aborted) {
        throw new AiServiceUnavailableError({
          reason: LLM_ERROR_REASON.TIMEOUT,
        });
      }

      const config = parseLlmEnvConfig(env);
      const order = resolveProviderOrder(request, config);
      const registry = createProviderRegistry(config);
      const attemptedProviders: ProviderName[] = [];
      let lastError: unknown = null;

      for (const providerName of order) {
        attemptedProviders.push(providerName);
        try {
          const response = await registry[providerName].complete(request);
          return {
            ...response,
            attemptedProviders: [...attemptedProviders],
          };
        } catch (err) {
          lastError = err;
          if (request.signal?.aborted) {
            throw err;
          }
          console.warn(
            `[llm:router] Provider "${providerName}" failed, falling back if another provider is available.`,
            err instanceof Error ? err.name : String(err),
          );
        }
      }

      if (lastError instanceof Error) {
        throw lastError;
      }
      throw new AiServiceUnavailableError({
        reason: LLM_ERROR_REASON.UPSTREAM_ERROR,
      });
    },

    async *stream(
      request: LlmRequest,
      options?: LlmStreamOptions,
    ): AsyncIterable<LlmResponse> {
      const parentSignal = options?.signal ?? request.signal;
      if (parentSignal?.aborted) {
        throw new AiServiceUnavailableError({
          reason: LLM_ERROR_REASON.TIMEOUT,
        });
      }

      const config = parseLlmEnvConfig(env);
      const order = resolveProviderOrder(request, config);
      const registry = createProviderRegistry(config);
      const attemptedProviders: ProviderName[] = [];
      let lastError: unknown = null;

      for (const providerName of order) {
        attemptedProviders.push(providerName);
        let emitted = false;
        try {
          for await (const chunk of registry[providerName].stream(
            request,
            options,
          )) {
            emitted = true;
            yield {
              ...chunk,
              attemptedProviders: [...attemptedProviders],
            };
          }
          return;
        } catch (err) {
          lastError = err;
          if (emitted || parentSignal?.aborted) {
            throw err;
          }
          console.warn(
            `[llm:router] Stream provider "${providerName}" failed before first chunk, falling back if another provider is available.`,
            err instanceof Error ? err.name : String(err),
          );
        }
      }

      if (lastError instanceof Error) {
        throw lastError;
      }
      throw new AiServiceUnavailableError({
        reason: LLM_ERROR_REASON.UPSTREAM_ERROR,
      });
    },
  };
}
