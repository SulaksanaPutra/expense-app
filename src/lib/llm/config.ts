import { ValidationError } from "@/lib/errors";
import type { LlmEnvConfig, ProviderName } from "@/lib/llm/types";
import {
  GEMINI_ROTATION_CONFIG,
  LLM_PROVIDER_ID,
  LLM_RUNTIME_CONFIG,
} from "@/types";

function parseCommaSeparatedList(raw: string | undefined): string[] {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const items: string[] = [];
  for (const part of raw.split(GEMINI_ROTATION_CONFIG.ENTRY_SEPARATOR)) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    items.push(trimmed);
  }
  return items;
}

function parseModelsList(
  raw: string | undefined,
  fallbackSingleModel: string | undefined,
  defaultModel: string,
): readonly string[] {
  const seen = new Set<string>();
  const models: string[] = [];
  for (const entry of parseCommaSeparatedList(raw)) {
    const sepIndex = entry.lastIndexOf(GEMINI_ROTATION_CONFIG.WEIGHT_SEPARATOR);
    const candidateModel =
      sepIndex > 0 ? entry.slice(0, sepIndex).trim() : entry;
    const candidateWeight =
      sepIndex > 0 ? Number(entry.slice(sepIndex + 1).trim()) : Number.NaN;
    const modelName =
      sepIndex > 0 && candidateModel && Number.isFinite(candidateWeight)
        ? candidateModel
        : entry;
    if (!modelName || seen.has(modelName)) continue;
    seen.add(modelName);
    models.push(modelName);
  }
  if (models.length > 0) return models;
  const trimmedFallback = fallbackSingleModel?.trim();
  return [
    trimmedFallback && trimmedFallback.length > 0
      ? trimmedFallback
      : defaultModel,
  ];
}

export function parseLlmEnvConfig(
  env: Record<string, string | undefined> = process.env,
): LlmEnvConfig {
  const rawGeminiKey = env[LLM_RUNTIME_CONFIG.API_KEY_ENV]?.trim();
  const geminiApiKey =
    rawGeminiKey && rawGeminiKey.length > 0 ? rawGeminiKey : undefined;
  const rawGroqKey = env[LLM_RUNTIME_CONFIG.GROQ_API_KEY_ENV]?.trim();
  const groqApiKey =
    rawGroqKey && rawGroqKey.length > 0 ? rawGroqKey : undefined;

  const providerEntries = parseCommaSeparatedList(
    env[LLM_RUNTIME_CONFIG.PROVIDERS_ENV],
  );
  const providers: ProviderName[] = [];
  for (const entry of providerEntries) {
    const normalized = entry.toLowerCase();
    const provider: ProviderName | null =
      normalized === LLM_PROVIDER_ID.GEMINI
        ? LLM_PROVIDER_ID.GEMINI
        : normalized === LLM_PROVIDER_ID.GROQ
          ? LLM_PROVIDER_ID.GROQ
          : null;
    if (!provider) {
      throw new ValidationError(`Unsupported LLM provider: ${entry}`, {
        formErrors: [],
        fieldErrors: {
          [LLM_RUNTIME_CONFIG.PROVIDERS_ENV]: [
            `Unsupported LLM provider: ${entry}`,
          ],
        },
      });
    }
    if (!providers.includes(provider)) {
      providers.push(provider);
    }
  }

  return {
    providers:
      providers.length > 0
        ? providers
        : [LLM_PROVIDER_ID.GEMINI, LLM_PROVIDER_ID.GROQ],
    gemini: {
      ...(geminiApiKey !== undefined ? { apiKey: geminiApiKey } : {}),
      models: parseModelsList(
        env[GEMINI_ROTATION_CONFIG.MODELS_ENV],
        env[GEMINI_ROTATION_CONFIG.MODEL_ENV],
        GEMINI_ROTATION_CONFIG.DEFAULT_MODEL,
      ),
    },
    groq: {
      ...(groqApiKey !== undefined ? { apiKey: groqApiKey } : {}),
      models: parseModelsList(
        env[LLM_RUNTIME_CONFIG.GROQ_MODELS_ENV],
        env[LLM_RUNTIME_CONFIG.GROQ_MODEL_ENV],
        LLM_RUNTIME_CONFIG.GROQ_DEFAULT_MODEL,
      ),
    },
  };
}
