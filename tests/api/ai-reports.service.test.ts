import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiServiceUnavailableError } from "@/lib/errors";

const mockGenerateContent = vi.fn();
const mockGoogleGenAIConstructor = vi.fn();

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: mockGenerateContent,
    };
    constructor(options: { apiKey: string }) {
      mockGoogleGenAIConstructor(options);
    }
  },
  Type: {
    OBJECT: "OBJECT",
    STRING: "STRING",
  },
}));

import { aiReportsService } from "@/services/ai-reports.service";

const ALICE_UUID = "11111111-1111-4111-8111-111111111111";
const ALICE_2_UUID = "22222222-2222-4222-8222-222222222222";
const GROUP_UUID = "33333333-3333-4333-8333-333333333333";
const HALLUCINATED_UUID = "99999999-9999-4999-8999-999999999999";

describe("aiReportsService (#239)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-gemini-key";
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("fails fast with AiServiceUnavailableError when GEMINI_API_KEY is missing or blank", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show utilities spend" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    process.env.GEMINI_API_KEY = "   ";
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show utilities spend" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    expect(mockGoogleGenAIConstructor).not.toHaveBeenCalled();
  });

  it("defaults to gemini-2.5-flash and respects GEMINI_MODEL override", async () => {
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Created a monthly category spend report.",
        suggestedName: "Monthly Category Spend",
        suggestedDescription: "Total spend grouped by category.",
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: ["category"],
          metrics: ["SUM_AMOUNT", "COUNT"],
          filters: { categories: ["Food"] },
          sort: { field: "SUM_AMOUNT", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Food spend by category" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("READY");
    expect(result.spec?.dataset).toBe("EXPENSE_REPORTS");
    expect(result.spec?.groupBy).toEqual(["category"]);
    expect(result.spec?.filters.categories).toEqual(["Food"]);
    expect(mockGenerateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-2.5-flash",
        config: expect.objectContaining({
          thinkingConfig: { thinkingBudget: 0 },
        }),
      }),
    );

    process.env.GEMINI_MODEL = "gemini-2.5-pro";
    await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Food spend by category" }],
      resolveEntities: vi.fn(),
    });
    expect(mockGenerateContent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        model: "gemini-2.5-pro",
        config: expect.objectContaining({
          thinkingConfig: { thinkingBudget: 0 },
        }),
      }),
    );

    process.env.GEMINI_MODEL = "gemini-2.0-flash";
    await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Food spend by category" }],
      resolveEntities: vi.fn(),
    });
    const lastCallConfig = (
      mockGenerateContent.mock.calls.at(-1)?.[0] as {
        config?: Record<string, unknown>;
      }
    )?.config;
    expect(lastCallConfig?.thinkingConfig).toBeUndefined();
  });

  it("runs a bounded resolve_entities loop and attaches verified entity UUIDs", async () => {
    const resolveEntities = vi
      .fn()
      .mockResolvedValueOnce([{ id: ALICE_UUID, name: "Alice Chen" }])
      .mockResolvedValueOnce([{ id: GROUP_UUID, name: "Apt 4B Shared" }]);

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: "resolve_entities",
            args: { entityType: "USER", query: "Alice" },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    name: "resolve_entities",
                    args: { entityType: "USER", query: "Alice" },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: "resolve_entities",
            args: { entityType: "GROUP", query: "Apt 4B" },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    name: "resolve_entities",
                    args: { entityType: "GROUP", query: "Apt 4B" },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: "READY",
          assistantMessage: "Showing Alice Chen's expenses in Apt 4B Shared.",
          suggestedName: "Alice Expenses in Apt 4B",
          suggestedDescription: "Filtered to Alice Chen.",
          spec: {
            schemaVersion: 1,
            dataset: "EXPENSE_REPORTS",
            timeWindow: "TRAILING_3_CYCLES",
            groupBy: ["category"],
            metrics: ["SUM_AMOUNT"],
            filters: { paidByIds: [ALICE_UUID] },
            sort: { field: "SUM_AMOUNT", direction: "DESC" },
          },
          scopeOverride: { groupId: GROUP_UUID, cycleSlug: "2026-04" },
        }),
      });

    const result = await aiReportsService.interpretQuickChatPrompt({
      messages: [
        {
          role: "user",
          content: "What did Alice pay in Apt 4B last 3 months?",
        },
      ],
      resolveEntities,
    });

    expect(resolveEntities).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("READY");
    expect(result.spec?.filters.paidByIds).toEqual([ALICE_UUID]);
    expect(result.scopeOverride).toEqual({
      groupId: GROUP_UUID,
      cycleSlug: "2026-04",
    });
    expect(result.resolvedEntities).toEqual([
      { entityType: "USER", id: ALICE_UUID, label: "Alice Chen" },
      { entityType: "GROUP", id: GROUP_UUID, label: "Apt 4B Shared" },
    ]);
  });

  it("enforces hard cap after 3 resolve_entities tool rounds", async () => {
    const resolveEntities = vi
      .fn()
      .mockResolvedValue([{ id: ALICE_UUID, name: "Alice Chen" }]);

    mockGenerateContent.mockResolvedValue({
      functionCalls: [
        {
          name: "resolve_entities",
          args: { entityType: "USER", query: "Alice" },
        },
      ],
    });

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Keep resolving Alice" }],
        resolveEntities,
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    expect(resolveEntities).toHaveBeenCalledTimes(3);
    expect(mockGenerateContent).toHaveBeenCalledTimes(4);
  });

  it("uses strictly server-side resolveEntities candidates on CLARIFY and ignores hallucinated LLM candidates", async () => {
    const ambiguousResolve = vi.fn().mockResolvedValue([
      { id: ALICE_UUID, name: "Alice Chen" },
      { id: ALICE_2_UUID, name: "Alice Park" },
    ]);

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: "resolve_entities",
            args: { entityType: "USER", query: "Alice" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: "CLARIFY",
          assistantMessage: "Which Alice did you mean?",
          suggestedName: null,
          suggestedDescription: null,
          spec: null,
          scopeOverride: null,
          clarificationCandidates: [
            { entityType: "USER", id: HALLUCINATED_UUID, label: "Fake Alice" },
          ],
        }),
      });

    const ambiguousResult = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show Alice's expenses" }],
      resolveEntities: ambiguousResolve,
    });

    expect(ambiguousResult.status).toBe("CLARIFY");
    expect(ambiguousResult.spec).toBeNull();
    expect(ambiguousResult.clarificationCandidates).toEqual([
      { entityType: "USER", id: ALICE_UUID, label: "Alice Chen" },
      { entityType: "USER", id: ALICE_2_UUID, label: "Alice Park" },
    ]);

    const unmatchedResolve = vi.fn().mockResolvedValue([]);
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: "resolve_entities",
            args: { entityType: "USER", query: "Zelda" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: "READY",
          assistantMessage: "I could not find Zelda.",
          suggestedName: null,
          suggestedDescription: null,
          spec: {
            schemaVersion: 1,
            dataset: "EXPENSE_REPORTS",
            timeWindow: "SINGLE_CYCLE",
            groupBy: [],
            metrics: ["SUM_AMOUNT"],
            filters: { paidByIds: [HALLUCINATED_UUID] },
            sort: { field: "expense_date", direction: "DESC" },
          },
          scopeOverride: null,
        }),
      });

    const unmatchedResult = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show Zelda's expenses" }],
      resolveEntities: unmatchedResolve,
    });

    expect(unmatchedResult.status).toBe("CLARIFY");
    expect(unmatchedResult.spec).toBeNull();
    expect(unmatchedResult.clarificationCandidates).toEqual([]);
  });

  it("downgrades READY to CLARIFY with null spec when paidByIds contains an unverified or hallucinated ID without tool calls", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Here are Bob's expenses.",
        suggestedName: "Bob Spend",
        suggestedDescription: null,
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: [],
          metrics: ["SUM_AMOUNT"],
          filters: { paidByIds: [HALLUCINATED_UUID] },
          sort: { field: "expense_date", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show Bob's expenses" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("CLARIFY");
    expect(result.spec).toBeNull();
  });

  it("normalizes mismatched sort.field for grouped vs ungrouped specs and bounds search/categories filters", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Grouped report",
        suggestedName: "Grouped",
        suggestedDescription: null,
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: ["category"],
          metrics: ["SUM_AMOUNT"],
          filters: {
            categories: Array.from(
              { length: 60 },
              (_, i) => `Cat-${i}-${"x".repeat(120)}`,
            ),
            search: "s".repeat(250),
          },
          sort: { field: "expense_date", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const grouped = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Grouped report" }],
      resolveEntities: vi.fn(),
    });

    expect(grouped.status).toBe("READY");
    expect(grouped.spec?.sort.field).toBe("SUM_AMOUNT");
    expect(grouped.spec?.filters.search).toHaveLength(200);
    expect(grouped.spec?.filters.categories).toHaveLength(50);
    expect(grouped.spec?.filters.categories?.[0]).toHaveLength(100);

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Itemized report",
        suggestedName: "Itemized",
        suggestedDescription: null,
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: [],
          metrics: ["SUM_AMOUNT"],
          filters: {},
          sort: { field: "SUM_AMOUNT", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const ungrouped = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Itemized report" }],
      resolveEntities: vi.fn(),
    });

    expect(ungrouped.status).toBe("READY");
    expect(ungrouped.spec?.sort.field).toBe("expense_date");
  });

  it("throws AiServiceUnavailableError when status is READY with null spec, unknown tool is called, or resolveEntities throws", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Done!",
        suggestedName: "Broken Report",
        suggestedDescription: null,
        spec: null,
        scopeOverride: null,
      }),
    });

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show expenses" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: [{ name: "run_raw_sql", args: { sql: "SELECT 1" } }],
    });

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Run SQL" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: [
        {
          name: "resolve_entities",
          args: { entityType: "USER", query: "Alice" },
        },
      ],
    });

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Find Alice" }],
        resolveEntities: vi
          .fn()
          .mockRejectedValueOnce(new Error("db exploded")),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);
  });

  it("returns UNSUPPORTED for non-expense requests such as balances or settlements", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "UNSUPPORTED",
        assistantMessage:
          "AI Reports v1 supports expense reporting only and cannot query net balances or settlements yet.",
        suggestedName: null,
        suggestedDescription: null,
        spec: null,
        scopeOverride: null,
      }),
    });

    const result = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: "user", content: "Who owes me money right now?" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("UNSUPPORTED");
    expect(result.spec).toBeNull();
    expect(result.assistantMessage).toContain("expense reporting");
  });

  it("emits non-PII usage/latency telemetry on success and failure, and sets responseMimeType on final synthesis turn", async () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);
    const resolveEntities = vi
      .fn()
      .mockResolvedValue([{ id: ALICE_UUID, name: "Alice SecretName" }]);

    const toolCallResponse = {
      functionCalls: [
        {
          name: "resolve_entities",
          args: { entityType: "USER", query: "Alice SecretName" },
        },
      ],
    };

    mockGenerateContent
      .mockResolvedValueOnce(toolCallResponse)
      .mockResolvedValueOnce(toolCallResponse)
      .mockResolvedValueOnce(toolCallResponse)
      .mockResolvedValueOnce({
        usageMetadata: {
          promptTokenCount: 310,
          candidatesTokenCount: 88,
          totalTokenCount: 398,
        },
        text: JSON.stringify({
          status: "READY",
          assistantMessage: "Built report.",
          suggestedName: "Alice Spend",
          suggestedDescription: null,
          spec: {
            schemaVersion: 1,
            dataset: "EXPENSE_REPORTS",
            timeWindow: "SINGLE_CYCLE",
            groupBy: ["category"],
            metrics: ["SUM_AMOUNT"],
            filters: { paidByIds: [ALICE_UUID] },
            sort: { field: "SUM_AMOUNT", direction: "DESC" },
          },
          scopeOverride: null,
        }),
      });

    await aiReportsService.interpretBuilderPrompt({
      messages: [
        { role: "user", content: "Private prompt about Alice SecretName" },
      ],
      resolveEntities,
    });

    const finalTurnCall = mockGenerateContent.mock.calls[3]?.[0] as {
      config?: { responseMimeType?: string; tools?: unknown };
    };
    expect(finalTurnCall.config?.responseMimeType).toBe("application/json");
    expect(finalTurnCall.config?.tools).toBeUndefined();

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const rawLog = String(stdoutSpy.mock.calls[0]?.[0] ?? "").trim();
    expect(rawLog).not.toContain("Private prompt");
    expect(rawLog).not.toContain("Alice SecretName");
    const parsed = JSON.parse(rawLog) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      event: "ai_report_interpretation",
      mode: "BUILDER",
      status: "READY",
      toolRounds: 3,
      promptTokens: 310,
      candidateTokens: 88,
      totalTokens: 398,
    });
    expect(typeof parsed.durationMs).toBe("number");

    stdoutSpy.mockClear();
    const upstreamErr = Object.assign(
      new Error("upstream down key=test-gemini-key"),
      { status: 400, cause: { code: "BAD_REQ" } },
    );
    mockGenerateContent.mockRejectedValueOnce(upstreamErr);
    await expect(
      aiReportsService.interpretQuickChatPrompt({
        messages: [{ role: "user", content: "Sensitive query text" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const errorLog = String(stdoutSpy.mock.calls[0]?.[0] ?? "").trim();
    expect(errorLog).not.toContain("Sensitive query text");
    expect(errorLog).not.toContain("test-gemini-key");
    expect(JSON.parse(errorLog)).toMatchObject({
      event: "ai_report_interpretation",
      mode: "QUICK_CHAT",
      status: "ERROR",
      reason: "UPSTREAM_ERROR",
      upstreamStatus: 400,
      causeCode: "BAD_REQ",
      errorMessage: "upstream down key=[REDACTED]",
      toolRounds: 0,
      promptTokens: null,
      candidateTokens: null,
      totalTokens: null,
    });
    stdoutSpy.mockRestore();
  });

  it("extracts balanced JSON object from surrounding prose on non-JSON-mode rounds", async () => {
    const payload = {
      status: "CLARIFY",
      assistantMessage: "Here is my reply {with braces} for you.",
      suggestedName: null,
      suggestedDescription: null,
      spec: null,
      scopeOverride: null,
    };
    mockGenerateContent.mockResolvedValueOnce({
      text: `Sure! Here is the structured response:\n${JSON.stringify(payload)}\nLet me know if you need changes.`,
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Help me build a report" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("CLARIFY");
    expect(result.assistantMessage).toBe(
      "Here is my reply {with braces} for you.",
    );
  });

  it("parallelizes resolveEntities tool calls within a round and synthesizes missing model turn to guard orphaned functionResponse", async () => {
    let startedCount = 0;
    let releaseBoth!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseBoth = resolve;
    });

    const resolveEntities = vi.fn(
      async ({ entityType }: { entityType: string }) => {
        startedCount += 1;
        if (startedCount === 2) {
          releaseBoth();
        }
        await gate;
        return entityType === "USER"
          ? [{ id: ALICE_UUID, name: "Alice Chen" }]
          : [{ id: GROUP_UUID, name: "Apt 4B" }];
      },
    );

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: "resolve_entities",
            args: { entityType: "USER", query: "Alice" },
          },
          {
            name: "resolve_entities",
            args: { entityType: "GROUP", query: "Apt 4B" },
          },
        ],
        // Intentionally omit candidates[0].content to test orphaned functionResponse guard
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: "READY",
          assistantMessage: "Found both entities.",
          suggestedName: "Alice in Apt 4B",
          suggestedDescription: null,
          spec: {
            schemaVersion: 1,
            dataset: "EXPENSE_REPORTS",
            timeWindow: "SINGLE_CYCLE",
            groupBy: ["category"],
            metrics: ["SUM_AMOUNT"],
            filters: { paidByIds: [ALICE_UUID] },
            sort: { field: "SUM_AMOUNT", direction: "DESC" },
          },
          scopeOverride: { groupId: GROUP_UUID },
        }),
      });

    const result = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: "user", content: "Alice in Apt 4B" }],
      resolveEntities,
    });

    expect(startedCount).toBe(2);
    expect(resolveEntities).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("READY");

    const secondCallContents = (
      mockGenerateContent.mock.calls[1]?.[0] as {
        contents: Array<{
          role: string;
          parts: Array<Record<string, unknown>>;
        }>;
      }
    ).contents;
    // Expected: [user prompt, synthesized model functionCall turn, user functionResponse turn]
    expect(secondCallContents[1]?.role).toBe("model");
    expect(secondCallContents[1]?.parts).toHaveLength(2);
    expect(secondCallContents[1]?.parts[0]).toHaveProperty("functionCall");
    expect(secondCallContents[2]?.role).toBe("user");
    expect(secondCallContents[2]?.parts).toHaveLength(2);
    expect(secondCallContents[2]?.parts[0]).toHaveProperty("functionResponse");
  });

  it("retries transient 503/429 errors with backoff and never retries 400 errors", async () => {
    vi.useFakeTimers();
    const transient503 = Object.assign(new Error("Service unavailable"), {
      status: 503,
    });
    const transient429 = Object.assign(new Error("Too many requests"), {
      status: 429,
    });

    mockGenerateContent
      .mockRejectedValueOnce(transient503)
      .mockRejectedValueOnce(transient429)
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: "UNSUPPORTED",
          assistantMessage: "Recovered after retries.",
          suggestedName: null,
          suggestedDescription: null,
          spec: null,
          scopeOverride: null,
        }),
      });

    const pending = aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Retry test" }],
      resolveEntities: vi.fn(),
    });
    await vi.runAllTimersAsync();
    const recovered = await pending;

    expect(recovered.status).toBe("UNSUPPORTED");
    expect(recovered.assistantMessage).toBe("Recovered after retries.");
    expect(mockGenerateContent).toHaveBeenCalledTimes(3);

    mockGenerateContent.mockClear();
    const nonRetryable400 = Object.assign(new Error("Invalid argument"), {
      status: 400,
    });
    mockGenerateContent.mockRejectedValueOnce(nonRetryable400);

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Bad request test" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it("aborts and throws AiServiceUnavailableError when the 35s timeout is exceeded", async () => {
    vi.useFakeTimers();
    let capturedSignal: AbortSignal | undefined;
    mockGenerateContent.mockImplementationOnce(
      (req: { config?: { abortSignal?: AbortSignal } }) => {
        capturedSignal = req.config?.abortSignal;
        return new Promise(() => {});
      },
    );

    const pending = aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Slow request" }],
      resolveEntities: vi.fn(),
    });

    const assertion = expect(pending).rejects.toThrow(
      AiServiceUnavailableError,
    );
    await vi.advanceTimersByTimeAsync(35_000);
    await assertion;
    expect(capturedSignal?.aborted).toBe(true);
  });
});
