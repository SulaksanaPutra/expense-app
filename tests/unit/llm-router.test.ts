import { afterEach, describe, expect, it, vi } from "vitest";
import { complete, stream } from "@/lib/llm";
import { createLlmRouter } from "@/lib/llm/router";
import type { LlmRequest, LlmResponse } from "@/lib/llm/types";
import {
  LLM_ERROR_REASON,
  LLM_EXECUTION_STRATEGY,
  LLM_PART_KIND,
  LLM_PROVIDER_ID,
  LLM_ROLE,
} from "@/types";

const generateContentMock = vi.fn();
const generateContentStreamMock = vi.fn();

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: generateContentMock,
      generateContentStream: generateContentStreamMock,
    };
  },
  Type: {
    OBJECT: "OBJECT",
    STRING: "STRING",
    NUMBER: "NUMBER",
    INTEGER: "INTEGER",
    BOOLEAN: "BOOLEAN",
    ARRAY: "ARRAY",
  },
}));

const SAMPLE_REQUEST: LlmRequest = {
  systemInstruction: "Be concise.",
  messages: [
    {
      role: LLM_ROLE.USER,
      parts: [{ kind: LLM_PART_KIND.TEXT, text: "Summarize" }],
    },
  ],
};

describe("LLM router inter-provider fallback & public facade", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    generateContentMock.mockReset();
    generateContentStreamMock.mockReset();
  });

  it("falls back from primary provider (groq) to next provider (gemini) in LLM_PROVIDERS", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("groq down", { status: 503 }),
    );
    generateContentMock.mockResolvedValue({
      text: "gemini-fallback-ok",
      functionCalls: [],
    });

    const router = createLlmRouter({
      LLM_PROVIDERS: "groq,gemini",
      GROQ_API_KEY: "gsk_123",
      GROQ_MODELS: "llama-3.3-70b-versatile",
      GEMINI_API_KEY: "gem_123",
      GEMINI_MODELS: "gemini-2.5-flash",
    });

    const result = await router.complete(SAMPLE_REQUEST);
    expect(result.text).toBe("gemini-fallback-ok");
    expect(result.provider).toBe("gemini");
    expect(result.attemptedProviders).toEqual(["groq", "gemini"]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("respects runtime execution provider overrides over LLM_PROVIDERS", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "groq-override-ok" } }],
        }),
        { status: 200 },
      ),
    );

    const router = createLlmRouter({
      LLM_PROVIDERS: "gemini,groq",
      GEMINI_API_KEY: "gem_123",
      GROQ_API_KEY: "gsk_123",
      GROQ_MODELS: "llama-router-override-test",
    });

    const result = await router.complete({
      ...SAMPLE_REQUEST,
      execution: {
        primaryProvider: LLM_PROVIDER_ID.GROQ,
        strategy: LLM_EXECUTION_STRATEGY.SINGLE_PROVIDER,
      },
    });

    expect(result.text).toBe("groq-override-ok");
    expect(result.provider).toBe("groq");
    expect(result.attemptedProviders).toEqual(["groq"]);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("throws MISSING_API_KEY when no configured provider has an API key", async () => {
    const router = createLlmRouter({
      LLM_PROVIDERS: "groq,gemini",
    });

    await expect(router.complete(SAMPLE_REQUEST)).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.MISSING_API_KEY },
    });
  });

  it("exposes complete and stream from the public facade src/lib/llm/index.ts", async () => {
    vi.stubEnv("LLM_PROVIDERS", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "gem_123");
    vi.stubEnv("GEMINI_MODELS", "gemini-2.5-flash");

    generateContentMock.mockResolvedValue({
      text: "facade-complete",
      functionCalls: [],
    });
    generateContentStreamMock.mockResolvedValue(
      (async function* () {
        yield { text: "facade-stream", functionCalls: [] };
      })(),
    );

    const completed = await complete(SAMPLE_REQUEST);
    expect(completed.text).toBe("facade-complete");

    const chunks: LlmResponse[] = [];
    for await (const chunk of stream(SAMPLE_REQUEST)) {
      chunks.push(chunk);
    }
    expect(chunks.map((c) => c.text)).toEqual(["facade-stream"]);
  });
});
