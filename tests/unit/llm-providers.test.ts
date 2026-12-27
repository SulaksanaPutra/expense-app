import { afterEach, describe, expect, it, vi } from "vitest";
import { AiServiceUnavailableError } from "@/lib/errors";
import {
  createGeminiProvider,
  createGroqProvider,
  createProviderRegistry,
  PROVIDER_FACTORIES,
} from "@/lib/llm/providers";
import type { LlmRequest, LlmResponse } from "@/lib/llm/types";
import { LLM_ERROR_REASON, LLM_PART_KIND, LLM_ROLE } from "@/types";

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
      parts: [{ kind: LLM_PART_KIND.TEXT, text: "Hello" }],
    },
  ],
};

describe("LLM individual provider drivers & intra-provider fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    generateContentMock.mockReset();
    generateContentStreamMock.mockReset();
  });

  it("Gemini driver retries sequentially across GEMINI_MODELS before succeeding", async () => {
    generateContentMock
      .mockRejectedValueOnce(Object.assign(new Error("429"), { status: 429 }))
      .mockResolvedValueOnce({ text: "from-second-model", functionCalls: [] });

    const driver = createGeminiProvider({
      apiKey: "gem-test",
      models: ["gemini-model-1", "gemini-model-2"],
    });

    const result = await driver.complete(SAMPLE_REQUEST);
    expect(result.text).toBe("from-second-model");
    expect(result.model).toBe("gemini-model-2");
    expect(result.provider).toBe("gemini");
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0]?.[0]?.model).toBe(
      "gemini-model-1",
    );
    expect(generateContentMock.mock.calls[1]?.[0]?.model).toBe(
      "gemini-model-2",
    );
  });

  it("Gemini driver only sends thinkingConfig for gemini-2.5-* models", async () => {
    generateContentMock
      .mockResolvedValueOnce({ text: "ok-35", functionCalls: [] })
      .mockResolvedValueOnce({ text: "ok-25", functionCalls: [] });

    const driver35 = createGeminiProvider({
      apiKey: "gem-test",
      models: ["gemini-3.5-flash-lite"],
    });
    await driver35.complete({ ...SAMPLE_REQUEST, thinkingBudget: 0 });
    expect(generateContentMock.mock.calls[0]?.[0]?.config?.thinkingConfig).toBeUndefined();

    const driver25 = createGeminiProvider({
      apiKey: "gem-test",
      models: ["gemini-2.5-flash"],
    });
    await driver25.complete({ ...SAMPLE_REQUEST, thinkingBudget: 0 });
    expect(generateContentMock.mock.calls[1]?.[0]?.config?.thinkingConfig).toEqual({
      thinkingBudget: 0,
    });
  });

  it("Gemini driver throws AiServiceUnavailableError after exhausting all models", async () => {
    generateContentMock.mockRejectedValue(
      Object.assign(new Error("503"), { status: 503 }),
    );

    const driver = createGeminiProvider({
      apiKey: "gem-test",
      models: ["gemini-a", "gemini-b"],
    });

    await expect(driver.complete(SAMPLE_REQUEST)).rejects.toThrow(
      AiServiceUnavailableError,
    );
    expect(generateContentMock).toHaveBeenCalledTimes(2);
  });

  it("Groq driver retries sequentially across GROQ_MODELS and invokes onChunk on stream", async () => {
    const encoder = new TextEncoder();
    const sseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n',
          ),
        );
        controller.close();
      },
    });

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limit", { status: 429 }))
      .mockResolvedValueOnce(new Response(sseBody, { status: 200 }));

    const driver = createGroqProvider({
      apiKey: "gsk-test",
      models: ["groq-m1", "groq-m2"],
    });

    const chunks: LlmResponse[] = [];
    for await (const chunk of driver.stream(SAMPLE_REQUEST, {
      onChunk: (c) => {
        chunks.push(c);
      },
    })) {
      expect(chunk.provider).toBe("groq");
    }

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe("hi");
    expect(chunks[0]?.model).toBe("groq-m2");
  });

  it("Groq driver throws MISSING_API_KEY when apiKey is absent", async () => {
    const driver = createGroqProvider({
      models: ["llama-3.3-70b-versatile"],
    });

    await expect(driver.complete(SAMPLE_REQUEST)).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.MISSING_API_KEY },
    });
  });

  it("exposes PROVIDER_FACTORIES and createProviderRegistry keyed by ProviderName", () => {
    expect(Object.keys(PROVIDER_FACTORIES).sort()).toEqual(["gemini", "groq"]);
    const registry = createProviderRegistry({
      providers: ["groq", "gemini"],
      gemini: { apiKey: "g1", models: ["gemini-2.5-flash"] },
      groq: { apiKey: "k1", models: ["llama-3.3-70b-versatile"] },
    });

    expect(registry.gemini.name).toBe("gemini");
    expect(registry.groq.name).toBe("groq");
  });
});
