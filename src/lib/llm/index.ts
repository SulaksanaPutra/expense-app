import type { LlmRouterHealthOutput } from "@/dto/service-internals";
import { parseLlmEnvConfig } from "@/lib/llm/config";
import { isModelInCooldown } from "@/lib/llm/provider";
import { createLlmRouter } from "@/lib/llm/router";
import type {
  LlmMessage,
  LlmProvider,
  LlmRequest,
  LlmResponse,
  LlmStreamOptions,
  ProviderName,
} from "@/lib/llm/types";
import { LLM_PROVIDER_ID } from "@/types";

export type {
  LlmMessage,
  LlmProvider,
  LlmRequest,
  LlmResponse,
  LlmStreamOptions,
  ProviderName,
};

export function complete(request: LlmRequest): Promise<LlmResponse> {
  return createLlmRouter().complete(request);
}

export function stream(
  request: LlmRequest,
  options?: LlmStreamOptions,
): AsyncIterable<LlmResponse> {
  return createLlmRouter().stream(request, options);
}

export function isLlmConfigured(): boolean {
  const config = parseLlmEnvConfig();
  return Boolean(config.gemini.apiKey || config.groq.apiKey);
}

export function getLlmHealthSnapshot(
  now: number = Date.now(),
): LlmRouterHealthOutput {
  const config = parseLlmEnvConfig();
  const geminiConfigured = Boolean(config.gemini.apiKey);
  const groqConfigured = Boolean(config.groq.apiKey);
  const geminiModels = config.gemini.models.map((model) => ({
    model,
    inCooldown: isModelInCooldown(model, now),
  }));
  const groqModels = config.groq.models.map((model) => ({
    model,
    inCooldown: isModelInCooldown(model, now),
  }));
  const activeModels = [
    ...(geminiConfigured ? geminiModels : []),
    ...(groqConfigured ? groqModels : []),
  ];
  const models = activeModels.map((entry) => ({
    model: entry.model,
    inCooldown: entry.inCooldown,
    cooldownRemainingMs: 0,
  }));
  const availableModels = models.filter((entry) => !entry.inCooldown).length;
  return {
    totalModels: models.length,
    availableModels,
    coolingDownModels: models.length - availableModels,
    isAnyModelAvailable: availableModels > 0,
    nextAvailableInMs: 0,
    models,
    providers: {
      [LLM_PROVIDER_ID.GEMINI]: {
        configured: geminiConfigured,
        availableModels: geminiModels.filter((entry) => !entry.inCooldown)
          .length,
      },
      [LLM_PROVIDER_ID.GROQ]: {
        configured: groqConfigured,
        availableModels: groqModels.filter((entry) => !entry.inCooldown).length,
      },
    },
  };
}
