import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiServiceUnavailableError } from "@/lib/errors";
import {
  AI_CHAT_MODE,
  AI_CHAT_STATUS,
  AI_ENTITY_RESOLUTION_STATUS,
  AI_GEMINI_CONFIG,
  AI_REPORT_LIMITS,
  AI_SERVICE_ERROR_REASON,
  AI_TOOL_NAME,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
} from "@/types";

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

const USER_1 = "11111111-1111-4111-8111-111111111111";
const USER_2 = "22222222-2222-4222-8222-222222222222";
const GROUP_1 = "33333333-3333-4333-8333-333333333333";
const GROUP_2 = "44444444-4444-4444-8444-444444444444";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env.GEMINI_API_KEY = "test-key";
  delete process.env.GEMINI_MODEL;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("aiReportsService mutation coverage", () => {
  it("handles immediate timeout (timeoutMs: 0), upstream errors, and emits telemetry on error and success", async () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show spend" }],
        timeoutMs: 0,
        resolveEntities: vi.fn(),
      }),
    ).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.TIMEOUT },
    });
    expect(stdoutSpy).toHaveBeenCalledWith(
      expect.stringContaining(AI_GEMINI_CONFIG.TELEMETRY_ERROR_STATUS),
    );

    mockGenerateContent.mockRejectedValueOnce(new Error("network down"));
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Show spend" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.UPSTREAM_ERROR },
    });

    // Model timeout via fake timers
    vi.useFakeTimers();
    mockGenerateContent.mockImplementationOnce(
      () => new Promise(() => undefined),
    );
    const pending = aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Slow" }],
      timeoutMs: 50,
      resolveEntities: vi.fn(),
    });
    const assertion = expect(pending).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.TIMEOUT },
    });
    await vi.advanceTimersByTimeAsync(60);
    await assertion;
  });

  it("handles tool call errors, unknown tool names, max 5 calls/round, deduped resolved/ambiguous entities, and MAX_TOOL_ROUNDS_EXCEEDED", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    // Unknown tool name -> INVALID_RESPONSE
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: [{ name: "evil_tool", args: {} }],
      candidates: [{ content: { role: "model", parts: [] } }],
    });
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "test" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.INVALID_RESPONSE },
    });

    // resolveEntities throws -> UPSTREAM_ERROR
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: [
        {
          name: AI_TOOL_NAME.RESOLVE_ENTITIES,
          args: { entityType: REPORT_ENTITY_TYPE.USER, query: "Alice" },
        },
      ],
      candidates: [{ content: { role: "model", parts: [] } }],
    });
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "test" }],
        resolveEntities: vi.fn().mockRejectedValue(new Error("db fail")),
      }),
    ).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.UPSTREAM_ERROR },
    });

    // >5 calls in one round are capped to 5, deduped resolvedEntities & unresolvedCandidates
    const resolver = vi
      .fn()
      .mockResolvedValueOnce([{ id: USER_1, name: "Alice" }])
      .mockResolvedValueOnce([{ id: USER_1, name: "Alice" }])
      .mockResolvedValueOnce([{ id: GROUP_1, name: "Home" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: USER_2, name: "Bob A" },
        { id: USER_2, name: "Bob A" },
      ]);

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: Array.from({ length: 6 }, (_, i) => ({
          name: AI_TOOL_NAME.RESOLVE_ENTITIES,
          args: {
            entityType:
              i === 2 ? REPORT_ENTITY_TYPE.GROUP : REPORT_ENTITY_TYPE.USER,
            query: `q${i}`,
          },
        })),
        candidates: [{ content: { role: "model", parts: [] } }],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 20,
          totalTokenCount: 30,
        },
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Needs clarification",
          spec: {},
        }),
      });

    const out = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show Alice and Bob" }],
      resolveEntities: resolver,
    });
    expect(resolver).toHaveBeenCalledTimes(5);
    expect(out.status).toBe(AI_CHAT_STATUS.CLARIFY);
    expect(out.spec).toBeNull();
    expect(out.resolvedEntities).toEqual([
      { entityType: REPORT_ENTITY_TYPE.USER, id: USER_1, label: "Alice" },
      { entityType: REPORT_ENTITY_TYPE.GROUP, id: GROUP_1, label: "Home" },
    ]);
    expect(out.clarificationCandidates).toEqual([
      { entityType: REPORT_ENTITY_TYPE.USER, id: USER_2, label: "Bob A" },
    ]);
    // Verify functionResponse resolutionStatus values
    const secondCallContents = mockGenerateContent.mock.calls[mockGenerateContent.mock.calls.length - 1]?.[0]
      .contents as Array<{
      role: string;
      parts: Array<{
        functionResponse?: { response: { resolutionStatus: string } };
      }>;
    }>;
    const statuses = secondCallContents[secondCallContents.length - 1]?.parts.map(
      (p) => p.functionResponse?.response.resolutionStatus,
    );
    expect(statuses).toEqual([
      AI_ENTITY_RESOLUTION_STATUS.RESOLVED,
      AI_ENTITY_RESOLUTION_STATUS.RESOLVED,
      AI_ENTITY_RESOLUTION_STATUS.RESOLVED,
      AI_ENTITY_RESOLUTION_STATUS.NOT_FOUND,
      AI_ENTITY_RESOLUTION_STATUS.AMBIGUOUS,
    ]);

    // Exhaust MAX_TOOL_ROUNDS -> final turn uses responseMimeType JSON; returning calls throws MAX_TOOL_ROUNDS_EXCEEDED
    for (let i = 0; i <= AI_GEMINI_CONFIG.MAX_TOOL_ROUNDS; i++) {
      mockGenerateContent.mockResolvedValueOnce({
        functionCalls: [
          {
            name: AI_TOOL_NAME.RESOLVE_ENTITIES,
            args: { entityType: REPORT_ENTITY_TYPE.USER, query: "Alice" },
          },
        ],
        candidates: [{ content: { role: "model", parts: [] } }],
      });
    }
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "loop" }],
        resolveEntities: vi.fn().mockResolvedValue([{ id: USER_1, name: "A" }]),
      }),
    ).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.MAX_TOOL_ROUNDS_EXCEEDED },
    });
    const finalTurnArgs =
      mockGenerateContent.mock.calls[mockGenerateContent.mock.calls.length - 1]?.[0];
    expect(finalTurnArgs.config.responseMimeType).toBe(
      AI_GEMINI_CONFIG.RESPONSE_MIME_TYPE_JSON,
    );
    expect(finalTurnArgs.config.tools).toBeUndefined();
  });

  it("normalizes grouped & ungrouped specs, caps categories/search/groupBy/metrics/kpis, and enforces quick-chat scopeOverride", async () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    // Invalid responses (empty text, bad JSON, array JSON, bad status, missing spec)
    for (const badText of [
      "   ",
      "{bad",
      "[1,2]",
      JSON.stringify({ status: "BOGUS", assistantMessage: "hi" }),
      JSON.stringify({ status: AI_CHAT_STATUS.READY, assistantMessage: "hi", spec: null }),
    ]) {
      mockGenerateContent.mockResolvedValueOnce({ text: badText });
      await expect(
        aiReportsService.interpretBuilderPrompt({
          messages: [{ role: "user", content: "test" }],
          resolveEntities: vi.fn(),
        }),
      ).rejects.toBeInstanceOf(AiServiceUnavailableError);
    }

    // Grouped spec with fenced JSON, >50 categories, long search, valid grouped sort, and QUICK_CHAT scopeOverride
    const manyCategories = Array.from(
      { length: AI_REPORT_LIMITS.MAX_CATEGORIES + 5 },
      (_, i) => `cat-${i}-${"a".repeat(120)}`,
    );
    const longSearch = "s".repeat(AI_REPORT_LIMITS.MAX_SEARCH_LENGTH + 20);

    mockGenerateContent.mockResolvedValueOnce({
      text:
        "```json\n" +
        JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "  Grouped report ready  ",
          suggestedName: "  Monthly By Category  ",
          suggestedDescription: "   ",
          spec: {
            timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
            groupBy: [
              REPORT_GROUP_BY.CATEGORY,
              REPORT_GROUP_BY.CYCLE_SLUG,
              REPORT_GROUP_BY.SPLIT_METHOD,
              REPORT_GROUP_BY.IS_LOCKED,
              "INVALID",
            ],
            metrics: [REPORT_METRIC.COUNT, "INVALID"],
            filters: {
              categories: manyCategories,
              paidByIds: [USER_1],
              splitMethods: [SPLIT_METHOD.EXACT, "BAD"],
              isLocked: true,
              search: longSearch,
            },
            sort: {
              field: REPORT_SORT_FIELD.CATEGORY,
              direction: REPORT_SORT_DIRECTION.ASC,
            },
            kpis: [
              REPORT_KPI_KEY.TOTAL_SPEND,
              REPORT_KPI_KEY.TOP_SPENDER,
              REPORT_KPI_KEY.LOCK_COVERAGE,
              "EXTRA",
            ],
          },
          scopeOverride: {
            groupId: GROUP_1,
            cycleSlug: "2026-09",
          },
        }) +
        "\n```",
      usageMetadata: {
        promptTokenCount: 100,
        candidatesTokenCount: 50,
        totalTokenCount: 150,
      },
    });

    const groupedOut = await aiReportsService.interpretQuickChatPrompt({
      messages: [
        { role: "assistant", content: "prev" },
        { role: "user", content: "group by category" },
      ],
      activeGroupId: GROUP_1,
      anchorCycleSlug: "2026-12",
      currentSpec: {
        schemaVersion: 1,
        dataset: REPORT_DATASET.EXPENSE_REPORTS,
        timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
        groupBy: [],
        metrics: [],
        filters: { paidByIds: [USER_1] },
        sort: {
          field: REPORT_SORT_FIELD.EXPENSE_DATE,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
        kpis: [],
      },
      resolveEntities: vi.fn(),
    });

    expect(groupedOut.status).toBe(AI_CHAT_STATUS.READY);
    expect(groupedOut.assistantMessage).toBe("Grouped report ready");
    expect(groupedOut.suggestedName).toBe("Monthly By Category");
    expect(groupedOut.suggestedDescription).toBeNull();
    expect(groupedOut.spec).toEqual({
      schemaVersion: 1,
      dataset: REPORT_DATASET.EXPENSE_REPORTS,
      timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
      groupBy: [
        REPORT_GROUP_BY.CATEGORY,
        REPORT_GROUP_BY.CYCLE_SLUG,
        REPORT_GROUP_BY.SPLIT_METHOD,
      ],
      metrics: [REPORT_METRIC.COUNT],
      filters: {
        categories: expect.any(Array),
        paidByIds: [USER_1],
        splitMethods: [SPLIT_METHOD.EXACT],
        isLocked: true,
        search: "s".repeat(AI_REPORT_LIMITS.MAX_SEARCH_LENGTH),
      },
      sort: {
        field: REPORT_SORT_FIELD.CATEGORY,
        direction: REPORT_SORT_DIRECTION.ASC,
      },
      kpis: [
        REPORT_KPI_KEY.TOTAL_SPEND,
        REPORT_KPI_KEY.TOP_SPENDER,
        REPORT_KPI_KEY.LOCK_COVERAGE,
      ],
    });
    expect(groupedOut.spec?.filters.categories).toHaveLength(
      AI_REPORT_LIMITS.MAX_CATEGORIES,
    );
    expect(groupedOut.spec?.filters.categories?.[0]).toHaveLength(
      AI_REPORT_LIMITS.MAX_CATEGORY_LENGTH,
    );
    expect(groupedOut.scopeOverride).toEqual({
      groupId: GROUP_1,
      cycleSlug: "2026-09",
    });

    const telemetryLine = stdoutSpy.mock.calls
      .map((c) => String(c[0]))
      .find((line) => line.includes(`"mode":"${AI_CHAT_MODE.QUICK_CHAT}"`));
    expect(telemetryLine).toContain('"totalTokens":150');

    // Ungrouped spec with invalid timeWindow/metrics/sort/isLocked + unverified scopeOverride ignored in BUILDER mode
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Ungrouped ready",
        spec: {
          timeWindow: "BAD_WINDOW",
          groupBy: [],
          metrics: [],
          filters: { isLocked: "not-bool", search: "   " },
          sort: { field: REPORT_SORT_FIELD.SUM_AMOUNT, direction: "SIDEWAYS" },
          kpis: [],
        },
        scopeOverride: {
          groupId: GROUP_2,
          cycleSlug: "2026-13",
        },
      }),
    });

    const ungroupedOut = await aiReportsService.interpretQuickChatPrompt({
      messages: Array.from(
        { length: REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS + 3 },
        (_, i) => ({ role: "user" as const, content: `m${i}` }),
      ),
      resolveEntities: vi.fn(),
    });
    expect(ungroupedOut.spec).toEqual({
      schemaVersion: 1,
      dataset: REPORT_DATASET.EXPENSE_REPORTS,
      timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
      groupBy: [],
      metrics: [REPORT_METRIC.SUM_AMOUNT],
      filters: {
        categories: [],
        paidByIds: [],
        splitMethods: [],
        isLocked: null,
      },
      sort: {
        field: REPORT_SORT_FIELD.EXPENSE_DATE,
        direction: REPORT_SORT_DIRECTION.DESC,
      },
      kpis: [],
    });
    expect(ungroupedOut.scopeOverride).toBeNull();
  });
});
