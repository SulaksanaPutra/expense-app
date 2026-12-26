import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import { parseLlmEnvConfig } from "@/lib/llm/config";
import type {
  LlmEnvConfig,
  LlmMessage,
  LlmProvider,
  LlmRequest,
  LlmResponse,
  LlmStreamOptions,
  ProviderName,
} from "@/lib/llm/types";
import { LLM_PART_KIND, LLM_PROVIDER_ID, LLM_ROLE } from "@/types";

describe("LLM env config parsing (Parse, Don't Validate)", () => {
  it("parses comma-separated models, provider order, and trimmed API keys", () => {
    const config: LlmEnvConfig = parseLlmEnvConfig({
      GEMINI_API_KEY: "  gem-key-123  ",
      GEMINI_MODELS:
        "gemini-3.5-flash-lite, gemini-3.1-flash-lite , gemini-3.5-flash-lite",
      GROQ_API_KEY: "gsk_abc",
      GROQ_MODELS: "llama-3.3-70b-versatile,mixtral-8x7b-32768",
      LLM_PROVIDERS: "groq, gemini, groq",
    });

    expect(config.providers).toEqual(["groq", "gemini"]);
    expect(config.gemini).toEqual({
      apiKey: "gem-key-123",
      models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    });
    expect(config.groq).toEqual({
      apiKey: "gsk_abc",
      models: ["llama-3.3-70b-versatile", "mixtral-8x7b-32768"],
    });
  });

  it("applies defaults when env vars are missing or blank", () => {
    const parsed = parseLlmEnvConfig({
      GEMINI_API_KEY: "   ",
      GEMINI_MODELS: "",
      GROQ_API_KEY: undefined,
      GROQ_MODELS: "  ",
      LLM_PROVIDERS: "",
    });

    expect(parsed.providers).toEqual([
      LLM_PROVIDER_ID.GEMINI,
      LLM_PROVIDER_ID.GROQ,
    ]);
    expect(parsed.gemini.apiKey).toBeUndefined();
    expect(parsed.gemini.models).toEqual(["gemini-2.5-flash"]);
    expect(parsed.groq.apiKey).toBeUndefined();
    expect(parsed.groq.models).toEqual(["llama-3.3-70b-versatile"]);
  });

  it("rejects unsupported providers in LLM_PROVIDERS", () => {
    expect(() =>
      parseLlmEnvConfig({
        LLM_PROVIDERS: "groq,openai",
      }),
    ).toThrow(ValidationError);
  });

  it("exposes vendor-agnostic contracts for providers and messages", () => {
    const providerName: ProviderName = LLM_PROVIDER_ID.GROQ;
    const message: LlmMessage = {
      role: LLM_ROLE.USER,
      parts: [{ kind: LLM_PART_KIND.TEXT, text: "Split $20" }],
    };
    const request: LlmRequest = {
      systemInstruction: "Be concise.",
      messages: [message],
    };
    const streamOptions: LlmStreamOptions = {
      timeoutMs: 5000,
    };
    const mockProvider: LlmProvider = {
      name: providerName,
      async complete(): Promise<LlmResponse> {
        return {
          text: "ok",
          toolCalls: [],
          assistantMessage: null,
          provider: providerName,
        };
      },
      async *stream(): AsyncIterable<LlmResponse> {
        yield {
          text: "ok",
          toolCalls: [],
          assistantMessage: null,
          provider: providerName,
        };
      },
    };

    expect(request.messages).toHaveLength(1);
    expect(streamOptions.timeoutMs).toBe(5000);
    expect(mockProvider.name).toBe("groq");
  });
});
