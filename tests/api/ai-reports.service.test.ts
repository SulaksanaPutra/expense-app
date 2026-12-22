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
import { AI_GEMINI_CONFIG } from "@/types";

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
    delete process.env.GEMINI_MODELS;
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
      expect.objectContaining({ model: "gemini-2.5-flash" }),
    );

    process.env.GEMINI_MODEL = "gemini-2.5-pro";
    await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Food spend by category" }],
      resolveEntities: vi.fn(),
    });
    expect(mockGenerateContent).toHaveBeenLastCalledWith(
      expect.objectContaining({ model: "gemini-2.5-pro" }),
    );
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

  it("clears unresolved entity entries when a later round resolves to a single exact match", async () => {
    const resolveEntities = vi
      .fn()
      .mockResolvedValueOnce([
        { id: ALICE_UUID, name: "Alice Chen" },
        { id: ALICE_2_UUID, name: "Alice Park" },
      ])
      .mockResolvedValueOnce([{ id: ALICE_UUID, name: "Alice Chen" }]);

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
        functionCalls: [
          {
            name: "resolve_entities",
            args: { entityType: "USER", query: "Alice Chen" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: "READY",
          assistantMessage: "Showing Alice Chen's expenses.",
          suggestedName: "Alice Chen Spend",
          suggestedDescription: "Filtered to Alice Chen.",
          spec: {
            schemaVersion: 1,
            dataset: "EXPENSE_REPORTS",
            timeWindow: "SINGLE_CYCLE",
            groupBy: [],
            metrics: ["SUM_AMOUNT"],
            filters: { paidByIds: [ALICE_UUID] },
            sort: { field: "expense_date", direction: "DESC" },
          },
          scopeOverride: null,
        }),
      });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show Alice Chen's expenses" }],
      resolveEntities,
    });

    expect(resolveEntities).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("READY");
    expect(result.spec?.filters.paidByIds).toEqual([ALICE_UUID]);
    expect(result.resolvedEntities).toEqual([
      { entityType: "USER", id: ALICE_UUID, label: "Alice Chen" },
    ]);
    expect(result.clarificationCandidates).toEqual([]);
  });

  it("deduplicates unresolved candidates across keys when remaining in CLARIFY", async () => {
    const resolveEntities = vi
      .fn()
      .mockResolvedValueOnce([
        { id: ALICE_UUID, name: "Alice Chen" },
        { id: ALICE_2_UUID, name: "Alice Park" },
      ])
      .mockResolvedValueOnce([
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
          {
            name: "resolve_entities",
            args: { entityType: "USER", query: "Ali" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: "READY",
          assistantMessage: "Which Alice?",
          suggestedName: null,
          suggestedDescription: null,
          spec: {
            schemaVersion: 1,
            dataset: "EXPENSE_REPORTS",
            timeWindow: "SINGLE_CYCLE",
            groupBy: [],
            metrics: ["SUM_AMOUNT"],
            filters: {},
            sort: { field: "expense_date", direction: "DESC" },
          },
          scopeOverride: null,
        }),
      });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show Alice's expenses" }],
      resolveEntities,
    });

    expect(result.status).toBe("CLARIFY");
    expect(result.assistantMessage).toBe(
      AI_GEMINI_CONFIG.CLARIFY_DOWNGRADE_MESSAGE,
    );
    expect(result.spec).toBeNull();
    expect(result.clarificationCandidates).toEqual([
      { entityType: "USER", id: ALICE_UUID, label: "Alice Chen" },
      { entityType: "USER", id: ALICE_2_UUID, label: "Alice Park" },
    ]);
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
    expect(ambiguousResult.assistantMessage).toBe("Which Alice did you mean?");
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
    expect(unmatchedResult.assistantMessage).toBe(
      AI_GEMINI_CONFIG.CLARIFY_DOWNGRADE_MESSAGE,
    );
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
    expect(result.assistantMessage).toBe(
      AI_GEMINI_CONFIG.CLARIFY_DOWNGRADE_MESSAGE,
    );
    expect(result.spec).toBeNull();
  });

  it("does not pre-seed verifiedUserIds from unauthorized currentSpec.filters.paidByIds", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Here are the filtered expenses.",
        suggestedName: "Injected Spend",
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

    const unauthorizedResult = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Keep current filter" }],
      currentSpec: {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "SINGLE_CYCLE",
        groupBy: [],
        metrics: ["SUM_AMOUNT"],
        filters: { paidByIds: [HALLUCINATED_UUID] },
        filterControls: [],
        sort: { field: "expense_date", direction: "DESC" },
      },
      allowedUserIds: new Set([ALICE_UUID]),
      resolveEntities: vi.fn(),
    });

    expect(unauthorizedResult.status).toBe("CLARIFY");
    expect(unauthorizedResult.assistantMessage).toBe(
      AI_GEMINI_CONFIG.CLARIFY_DOWNGRADE_MESSAGE,
    );
    expect(unauthorizedResult.spec).toBeNull();

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Here are Alice's expenses.",
        suggestedName: "Alice Spend",
        suggestedDescription: null,
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: [],
          metrics: ["SUM_AMOUNT"],
          filters: { paidByIds: [ALICE_UUID] },
          sort: { field: "expense_date", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const allowedResult = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Sort by date ascending" }],
      currentSpec: {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "SINGLE_CYCLE",
        groupBy: [],
        metrics: ["SUM_AMOUNT"],
        filters: { paidByIds: [ALICE_UUID] },
        filterControls: [],
        sort: { field: "expense_date", direction: "DESC" },
      },
      allowedUserIds: new Set([ALICE_UUID]),
      resolveEntities: vi.fn(),
    });

    expect(allowedResult.status).toBe("READY");
    expect(allowedResult.assistantMessage).toBe("Here are Alice's expenses.");
    expect(allowedResult.spec?.filters.paidByIds).toEqual([ALICE_UUID]);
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
    expect(grouped.spec?.filters.categories?.[0]).toHaveLength(80);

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
    mockGenerateContent.mockRejectedValueOnce(new Error("upstream down"));
    await expect(
      aiReportsService.interpretQuickChatPrompt({
        messages: [{ role: "user", content: "Sensitive query text" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const errorLog = String(stdoutSpy.mock.calls[0]?.[0] ?? "").trim();
    expect(errorLog).not.toContain("Sensitive query text");
    expect(JSON.parse(errorLog)).toMatchObject({
      event: "ai_report_interpretation",
      mode: "QUICK_CHAT",
      status: "ERROR",
      toolRounds: 0,
      promptTokens: null,
      candidateTokens: null,
      totalTokens: null,
    });
    stdoutSpy.mockRestore();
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

  it("rotates across GEMINI_MODELS and falls back to the next model on 429", async () => {
    process.env.GEMINI_MODELS = "model-primary:15,model-secondary:5";
    const triedModels: string[] = [];

    mockGenerateContent.mockImplementation(async (req: { model: string }) => {
      triedModels.push(req.model);
      if (triedModels.length === 1) {
        throw Object.assign(new Error("429 RESOURCE_EXHAUSTED"), {
          status: 429,
        });
      }
      return {
        text: JSON.stringify({
          status: "UNSUPPORTED",
          assistantMessage: "Handled on fallback model.",
          suggestedName: null,
          suggestedDescription: null,
          spec: null,
          scopeOverride: null,
        }),
      };
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show net balances" }],
      resolveEntities: vi.fn(),
    });

    expect(triedModels).toEqual(["model-primary", "model-secondary"]);
    expect(result.assistantMessage).toBe("Handled on fallback model.");
  });

  it("uses a fresh AbortController per attempt so a model 1 timeout falls back cleanly to model 2", async () => {
    vi.useFakeTimers();
    process.env.GEMINI_MODELS = "model-timeout-1:15,model-timeout-2:5";
    const triedModels: string[] = [];
    const capturedSignals: Array<AbortSignal | undefined> = [];

    mockGenerateContent.mockImplementation(
      (req: { model: string; config?: { abortSignal?: AbortSignal } }) => {
        triedModels.push(req.model);
        capturedSignals.push(req.config?.abortSignal);
        if (triedModels.length === 1) {
          return new Promise(() => {});
        }
        return Promise.resolve({
          text: JSON.stringify({
            status: "UNSUPPORTED",
            assistantMessage: "Fallback succeeded after timeout.",
            suggestedName: null,
            suggestedDescription: null,
            spec: null,
            scopeOverride: null,
          }),
        });
      },
    );

    const pending = aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show net balances" }],
      resolveEntities: vi.fn(),
    });

    await vi.advanceTimersByTimeAsync(17_500);
    const result = await pending;

    expect(triedModels).toEqual(["model-timeout-1", "model-timeout-2"]);
    expect(capturedSignals[0]?.aborted).toBe(true);
    expect(capturedSignals[1]?.aborted).toBe(false);
    expect(result.assistantMessage).toBe("Fallback succeeded after timeout.");
  });

  it("truncates an 81-char category to 80 chars while preserving an 80-char category", async () => {
    const exact80 = "a".repeat(80);
    const over81 = "b".repeat(81);

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Boundary test",
        suggestedName: "Boundary",
        suggestedDescription: null,
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: [],
          metrics: ["SUM_AMOUNT"],
          filters: { categories: [exact80, over81] },
          sort: { field: "expense_date", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Boundary test" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("READY");
    expect(result.spec?.filters.categories).toEqual([exact80, "b".repeat(80)]);
  });

  it.each([502, 504])(
    "falls back cleanly to model 2 with a non-aborted signal on HTTP %i",
    async (status) => {
      process.env.GEMINI_MODELS = `model-${status}-1:15,model-${status}-2:5`;
      const triedModels: string[] = [];
      const capturedSignals: Array<AbortSignal | undefined> = [];

      mockGenerateContent.mockImplementation(
        async (req: {
          model: string;
          config?: { abortSignal?: AbortSignal };
        }) => {
          triedModels.push(req.model);
          capturedSignals.push(req.config?.abortSignal);
          if (triedModels.length === 1) {
            throw Object.assign(new Error(`HTTP ${status}`), { status });
          }
          return {
            text: JSON.stringify({
              status: "UNSUPPORTED",
              assistantMessage: `Fallback succeeded after ${status}.`,
              suggestedName: null,
              suggestedDescription: null,
              spec: null,
              scopeOverride: null,
            }),
          };
        },
      );

      const result = await aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show net balances" }],
        resolveEntities: vi.fn(),
      });

      expect(triedModels).toEqual([`model-${status}-1`, `model-${status}-2`]);
      expect(capturedSignals[0]?.aborted).toBe(false);
      expect(capturedSignals[1]?.aborted).toBe(false);
      expect(result.assistantMessage).toBe(
        `Fallback succeeded after ${status}.`,
      );
    },
  );

  it("short-circuits immediately without calling Gemini when parent signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show spend" }],
        resolveEntities: vi.fn(),
        signal: controller.signal,
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("aborts in-flight attempt and prevents fallback model calls when parent signal aborts", async () => {
    process.env.GEMINI_MODELS = "model-abort-1:15,model-abort-2:5";
    const controller = new AbortController();
    const triedModels: string[] = [];
    let capturedSignal: AbortSignal | undefined;

    mockGenerateContent.mockImplementation(
      (req: { model: string; config?: { abortSignal?: AbortSignal } }) => {
        triedModels.push(req.model);
        capturedSignal = req.config?.abortSignal;
        controller.abort();
        return new Promise(() => {});
      },
    );

    await expect(
      aiReportsService.interpretQuickChatPrompt({
        messages: [{ role: "user", content: "Show spend" }],
        resolveEntities: vi.fn(),
        signal: controller.signal,
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    expect(triedModels).toEqual(["model-abort-1"]);
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("prevents fallback model calls when parent signal aborts on a retryable HTTP 429 error", async () => {
    process.env.GEMINI_MODELS = "model-abort-429-1:15,model-abort-429-2:5";
    const controller = new AbortController();
    const triedModels: string[] = [];

    mockGenerateContent.mockImplementation(async (req: { model: string }) => {
      triedModels.push(req.model);
      controller.abort();
      throw Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 });
    });

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show spend" }],
        resolveEntities: vi.fn(),
        signal: controller.signal,
      }),
    ).rejects.toThrow(AiServiceUnavailableError);

    expect(triedModels).toEqual(["model-abort-429-1"]);
  });
});
