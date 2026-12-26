import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LLM_ERROR_REASON,
  LLM_EXECUTION_STRATEGY,
  LLM_PART_KIND,
  LLM_PROVIDER_ID,
  LLM_RESPONSE_FORMAT,
  LLM_ROLE,
  LLM_SCHEMA_TYPE,
  LLM_STREAM_FINISH_REASON,
} from "@/types";

const mockGenerateContent = vi.fn();
const mockGenerateContentStream = vi.fn();
const mockGoogleGenAICtor = vi.fn();

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: mockGenerateContent,
      generateContentStream: mockGenerateContentStream,
    };

    constructor(opts: unknown) {
      mockGoogleGenAICtor(opts);
    }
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

describe("lib/api/llm", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    process.env.GEMINI_API_KEY = "test-gemini-key";
    delete process.env.GEMINI_MODELS;
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env = { ...originalEnv };
  });

  it("reports configuration status via isLlmConfigured and health via getLlmHealthSnapshot", async () => {
    const { isLlmConfigured, getLlmHealthSnapshot } = await import(
      "@/lib/llm/provider"
    );

    expect(isLlmConfigured()).toBe(true);
    process.env.GEMINI_API_KEY = "   ";
    expect(isLlmConfigured()).toBe(false);
    delete process.env.GEMINI_API_KEY;
    expect(isLlmConfigured()).toBe(false);

    process.env.GEMINI_MODELS = "model-alpha:10,model-beta:5";
    const health = getLlmHealthSnapshot(1_000);
    expect(health.totalModels).toBe(2);
    expect(health.availableModels).toBe(2);
    expect(health.isAnyModelAvailable).toBe(true);
    expect(health.models.map((m) => m.model)).toEqual([
      "model-alpha",
      "model-beta",
    ]);
  });

  it("parses boundary inputs and rejects missing API key or empty systemInstruction/messages", async () => {
    const { createLlmProvider } = await import("@/lib/llm/provider");
    const provider = createLlmProvider();

    await expect(
      provider.complete({
        systemInstruction: "   ",
        messages: [
          {
            role: LLM_ROLE.USER,
            parts: [{ kind: LLM_PART_KIND.TEXT, text: "hi" }],
          },
        ],
      }),
    ).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.INVALID_RESPONSE },
    });

    await expect(
      provider.complete({
        systemInstruction: "You are a helper.",
        messages: [],
      }),
    ).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.INVALID_RESPONSE },
    });

    delete process.env.GEMINI_API_KEY;
    await expect(
      provider.complete({
        systemInstruction: "You are a helper.",
        messages: [
          {
            role: LLM_ROLE.USER,
            parts: [{ kind: LLM_PART_KIND.TEXT, text: "hi" }],
          },
        ],
      }),
    ).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.MISSING_API_KEY },
    });
    expect(mockGoogleGenAICtor).not.toHaveBeenCalled();
  });

  it("translates generic tools, messages, and responseFormat into Gemini SDK payloads and maps output", async () => {
    const { createLlmProvider } = await import("@/lib/llm/provider");
    const provider = createLlmProvider();

    mockGenerateContent.mockResolvedValueOnce({
      text: '{"ok":true}',
      functionCalls: [{ name: "lookup", args: { query: "alice" } }],
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ functionCall: { name: "lookup", args: { query: "alice" } } }],
          },
        },
      ],
      usageMetadata: {
        promptTokenCount: 12,
        candidatesTokenCount: 8,
        totalTokenCount: 20,
      },
    });

    const out = await provider.complete({
      systemInstruction: "System prompt",
      messages: [
        {
          role: LLM_ROLE.USER,
          parts: [{ kind: LLM_PART_KIND.TEXT, text: "Find Alice" }],
        },
        {
          role: LLM_ROLE.ASSISTANT,
          parts: [
            {
              kind: LLM_PART_KIND.TOOL_CALL,
              name: "lookup",
              args: { query: "alice" },
            },
          ],
        },
        {
          role: LLM_ROLE.USER,
          parts: [
            {
              kind: LLM_PART_KIND.TOOL_RESULT,
              name: "lookup",
              response: { found: 1 },
            },
          ],
        },
      ],
      tools: [
        {
          name: "lookup",
          description: "Lookup entity",
          parameters: {
            type: LLM_SCHEMA_TYPE.OBJECT,
            properties: {
              query: {
                type: LLM_SCHEMA_TYPE.STRING,
                description: "Search text",
                enum: ["alice", "bob"],
              },
            },
            required: ["query"],
          },
        },
      ],
      responseFormat: LLM_RESPONSE_FORMAT.JSON,
      temperature: 0.2,
    });

    expect(mockGoogleGenAICtor).toHaveBeenCalledWith({
      apiKey: "test-gemini-key",
    });
    expect(mockGenerateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-2.5-flash",
        contents: [
          { role: "user", parts: [{ text: "Find Alice" }] },
          {
            role: "model",
            parts: [{ functionCall: { name: "lookup", args: { query: "alice" } } }],
          },
          {
            role: "user",
            parts: [{ functionResponse: { name: "lookup", response: { found: 1 } } }],
          },
        ],
        config: expect.objectContaining({
          systemInstruction: "System prompt",
          responseMimeType: "application/json",
          temperature: 0.2,
          thinkingConfig: { thinkingBudget: 0 },
        }),
      }),
    );
    expect(out).toEqual({
      text: '{"ok":true}',
      toolCalls: [{ name: "lookup", args: { query: "alice" } }],
      assistantMessage: {
        role: LLM_ROLE.ASSISTANT,
        parts: [
          {
            kind: LLM_PART_KIND.TOOL_CALL,
            name: "lookup",
            args: { query: "alice" },
          },
        ],
      },
      usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
      model: "gemini-2.5-flash",
      provider: LLM_PROVIDER_ID.GEMINI,
      finishReason: LLM_STREAM_FINISH_REASON.TOOL_CALLS,
      attemptedProviders: [LLM_PROVIDER_ID.GEMINI],
    });
  });

  it("rotates models, marks cooldown on retryable 429, and falls back to healthy model", async () => {
    process.env.GEMINI_MODELS = "model-a:10,model-b:5";
    const { createLlmProvider, isModelInCooldown } = await import(
      "@/lib/llm/provider"
    );
    const provider = createLlmProvider();

    const rateLimitErr = Object.assign(new Error("Too Many Requests"), {
      status: 429,
    });
    mockGenerateContent.mockRejectedValueOnce(rateLimitErr);
    mockGenerateContent.mockResolvedValueOnce({
      text: "recovered",
      functionCalls: [],
      candidates: [{ content: { role: "model", parts: [{ text: "recovered" }] } }],
    });

    const out = await provider.complete({
      systemInstruction: "System",
      messages: [
        {
          role: LLM_ROLE.USER,
          parts: [{ kind: LLM_PART_KIND.TEXT, text: "Hello" }],
        },
      ],
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(mockGenerateContent.mock.calls[0]?.[0]?.model).toBe("model-a");
    expect(mockGenerateContent.mock.calls[1]?.[0]?.model).toBe("model-b");
    expect(isModelInCooldown("model-a")).toBe(true);
    expect(isModelInCooldown("model-b")).toBe(false);
    expect(out.text).toBe("recovered");
    expect(out.model).toBe("model-b");
  });

  it("throws ALL_MODELS_COOLING_DOWN when all models are in cooldown unless allowCoolingDownFallback is set", async () => {
    process.env.GEMINI_MODELS = "model-x:10";
    const { createLlmProvider, markModelCooldown } = await import(
      "@/lib/llm/provider"
    );
    markModelCooldown("model-x");
    const provider = createLlmProvider();

    await expect(
      provider.complete({
        systemInstruction: "System",
        messages: [
          {
            role: LLM_ROLE.USER,
            parts: [{ kind: LLM_PART_KIND.TEXT, text: "Hello" }],
          },
        ],
      }),
    ).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.ALL_MODELS_COOLING_DOWN },
    });
    expect(mockGenerateContent).not.toHaveBeenCalled();

    mockGenerateContent.mockResolvedValueOnce({
      text: "fallback-ok",
      functionCalls: [],
    });
    const out = await provider.complete({
      systemInstruction: "System",
      messages: [
        {
          role: LLM_ROLE.USER,
          parts: [{ kind: LLM_PART_KIND.TEXT, text: "Hello" }],
        },
      ],
      allowCoolingDownFallback: true,
    });
    expect(out.text).toBe("fallback-ok");
  });

  it("streams chunks via stream() and falls back on retryable error before first chunk", async () => {
    process.env.GEMINI_MODELS = "stream-a:10,stream-b:5";
    const { createLlmProvider, isModelInCooldown } = await import(
      "@/lib/llm/provider"
    );
    const provider = createLlmProvider();

    mockGenerateContentStream.mockRejectedValueOnce(
      Object.assign(new Error("Service Unavailable"), { status: 503 }),
    );
    mockGenerateContentStream.mockResolvedValueOnce(
      (async function* () {
        yield { text: "Hello " };
        yield { text: "world" };
      })(),
    );

    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      systemInstruction: "System",
      messages: [
        {
          role: LLM_ROLE.USER,
          parts: [{ kind: LLM_PART_KIND.TEXT, text: "Stream" }],
        },
      ],
    })) {
      if (chunk.text) chunks.push(chunk.text);
    }

    expect(chunks).toEqual(["Hello ", "world"]);
    expect(isModelInCooldown("stream-a")).toBe(true);
    expect(isModelInCooldown("stream-b")).toBe(false);
  });

  it("maps non-retryable 4xx status and parent signal aborts to AiServiceUnavailableError", async () => {
    const { createLlmProvider } = await import("@/lib/llm/provider");
    const { AiServiceUnavailableError } = await import("@/lib/errors");
    const provider = createLlmProvider();

    mockGenerateContent.mockRejectedValueOnce(
      Object.assign(new Error("Bad Request"), { status: 400 }),
    );
    await expect(
      provider.complete({
        systemInstruction: "System",
        messages: [
          {
            role: LLM_ROLE.USER,
            parts: [{ kind: LLM_PART_KIND.TEXT, text: "Bad" }],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);

    const controller = new AbortController();
    controller.abort();
    await expect(
      provider.complete({
        systemInstruction: "System",
        messages: [
          {
            role: LLM_ROLE.USER,
            parts: [{ kind: LLM_PART_KIND.TEXT, text: "Aborted" }],
          },
        ],
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.TIMEOUT },
    });
  });

  it("executes Groq REST driver and supports Gemini-to-Groq multi-provider fallback", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.GEMINI_MODELS = "gemini-primary:10";
    process.env.GROQ_MODELS = "llama-3.3-70b-versatile:10";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: { content: "Groq fallback ok", tool_calls: [] },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    mockGenerateContent.mockRejectedValueOnce(
      Object.assign(new Error("Rate limited"), { status: 429 }),
    );

    const { createLlmProvider } = await import("@/lib/llm/provider");
    const provider = createLlmProvider();
    const out = await provider.complete({
      systemInstruction: "System",
      messages: [
        {
          role: LLM_ROLE.USER,
          parts: [{ kind: LLM_PART_KIND.TEXT, text: "Fallback test" }],
        },
      ],
      execution: {
        strategy: LLM_EXECUTION_STRATEGY.PRIMARY_WITH_FALLBACK,
        primaryProvider: LLM_PROVIDER_ID.GEMINI,
        fallbackProviders: [LLM_PROVIDER_ID.GROQ],
      },
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(out.provider).toBe(LLM_PROVIDER_ID.GROQ);
    expect(out.text).toBe("Groq fallback ok");
    expect(out.attemptedProviders).toEqual([
      LLM_PROVIDER_ID.GEMINI,
      LLM_PROVIDER_ID.GROQ,
    ]);
    fetchSpy.mockRestore();
  });

  it("supports dual-key loading, Groq as primary provider via env, and Groq-to-Gemini fallback", async () => {
    delete process.env.GEMINI_API_KEY;
    process.env.GROQ_API_KEY = "test-groq-only";
    process.env.LLM_PRIMARY_PROVIDER = "groq";

    const { isLlmConfigured, getLlmHealthSnapshot, createLlmProvider } =
      await import("@/lib/llm/provider");

    expect(isLlmConfigured()).toBe(true);
    const groqOnlyHealth = getLlmHealthSnapshot(1_000);
    expect(groqOnlyHealth.providers?.gemini?.configured).toBe(false);
    expect(groqOnlyHealth.providers?.groq?.configured).toBe(true);

    process.env.GEMINI_API_KEY = "test-gemini-key";
    const dualHealth = getLlmHealthSnapshot(1_000);
    expect(dualHealth.providers?.gemini?.configured).toBe(true);
    expect(dualHealth.providers?.groq?.configured).toBe(true);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("Service Unavailable", { status: 503 }),
      );
    mockGenerateContent.mockResolvedValueOnce({
      text: "Gemini fallback ok",
      functionCalls: [],
    });

    const provider = createLlmProvider();
    const out = await provider.complete({
      systemInstruction: "System",
      messages: [
        {
          role: LLM_ROLE.USER,
          parts: [{ kind: LLM_PART_KIND.TEXT, text: "Groq primary test" }],
        },
      ],
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(out.provider).toBe(LLM_PROVIDER_ID.GEMINI);
    expect(out.text).toBe("Gemini fallback ok");
    expect(out.attemptedProviders).toEqual([
      LLM_PROVIDER_ID.GROQ,
      LLM_PROVIDER_ID.GEMINI,
    ]);
    fetchSpy.mockRestore();
  });

  it("respects SINGLE_PROVIDER execution strategy without falling back to secondary provider", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.GEMINI_MODELS = "gemini-only:10";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    mockGenerateContent.mockRejectedValueOnce(
      Object.assign(new Error("Rate limited"), { status: 429 }),
    );

    const { createLlmProvider } = await import("@/lib/llm/provider");
    const provider = createLlmProvider();
    await expect(
      provider.complete({
        systemInstruction: "System",
        messages: [
          {
            role: LLM_ROLE.USER,
            parts: [{ kind: LLM_PART_KIND.TEXT, text: "Single provider" }],
          },
        ],
        execution: {
          strategy: LLM_EXECUTION_STRATEGY.SINGLE_PROVIDER,
          primaryProvider: LLM_PROVIDER_ID.GEMINI,
        },
      }),
    ).rejects.toMatchObject({
      details: { reason: LLM_ERROR_REASON.RATE_LIMITED },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
