import type {
  LlmMessageRequest,
  LlmRequest,
  LlmResponse,
} from "@/dto/service-internals";
import type { ProviderName } from "@/types";

export type { LlmRequest, LlmResponse, ProviderName };

export type LlmMessage = LlmMessageRequest;

export interface LlmStreamOptions {
  readonly onChunk?: (chunk: LlmResponse) => void | Promise<void>;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface LlmProvider {
  readonly name?: ProviderName;
  complete(request: LlmRequest): Promise<LlmResponse>;
  stream(
    request: LlmRequest,
    options?: LlmStreamOptions,
  ): AsyncIterable<LlmResponse>;
}

export interface LlmProviderEnvSettings {
  readonly apiKey?: string;
  readonly models: readonly string[];
}

export interface LlmEnvConfig {
  readonly providers: readonly ProviderName[];
  readonly gemini: LlmProviderEnvSettings;
  readonly groq: LlmProviderEnvSettings;
}
