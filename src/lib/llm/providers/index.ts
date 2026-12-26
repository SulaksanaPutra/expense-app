import { createGeminiProvider } from "@/lib/llm/providers/gemini";
import { createGroqProvider } from "@/lib/llm/providers/groq";
import type {
  LlmEnvConfig,
  LlmProvider,
  LlmProviderEnvSettings,
  ProviderName,
} from "@/lib/llm/types";
import { LLM_PROVIDER_ID } from "@/types";

export { createGeminiProvider, createGroqProvider };

export type LlmProviderFactory = (
  settings: LlmProviderEnvSettings,
) => LlmProvider;

export const PROVIDER_FACTORIES: Record<ProviderName, LlmProviderFactory> = {
  [LLM_PROVIDER_ID.GEMINI]: createGeminiProvider,
  [LLM_PROVIDER_ID.GROQ]: createGroqProvider,
};

export function createProviderRegistry(
  config: LlmEnvConfig,
): Record<ProviderName, LlmProvider> {
  return {
    [LLM_PROVIDER_ID.GEMINI]: PROVIDER_FACTORIES[LLM_PROVIDER_ID.GEMINI](
      config.gemini,
    ),
    [LLM_PROVIDER_ID.GROQ]: PROVIDER_FACTORIES[LLM_PROVIDER_ID.GROQ](
      config.groq,
    ),
  };
}
