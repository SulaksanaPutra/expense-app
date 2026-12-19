import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiServiceUnavailableError } from "@/lib/errors";
import {
  AI_CHAT_MODE,
  AI_CHAT_STATUS,
  AI_ENTITY_RESOLUTION_STATUS,
  AI_GEMINI_CONFIG,
  AI_GEMINI_ROLE,
  AI_REPORT_LIMITS,
  AI_TOOL_PARAM,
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
    const round1UsageTelemetry =
      vi
        .mocked(process.stdout.write)
        .mock.calls.map((c) => String(c[0]))
        .find(
          (line) =>
            line.includes('"status":"CLARIFY"') &&
            line.includes('"toolRounds":1'),
        ) ?? "";
    expect(round1UsageTelemetry).toContain('"totalTokens":30');
    // Verify functionResponse resolutionStatus values
    const secondCallContents = mockGenerateContent.mock.calls[
      mockGenerateContent.mock.calls.length - 1
    ]?.[0].contents as Array<{
      role: string;
      parts: Array<{
        functionResponse?: { response: { resolutionStatus: string } };
      }>;
    }>;
    const statuses = secondCallContents[
      secondCallContents.length - 1
    ]?.parts.map((p) => p.functionResponse?.response.resolutionStatus);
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
      mockGenerateContent.mock.calls[
        mockGenerateContent.mock.calls.length - 1
      ]?.[0];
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
      JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "hi",
        spec: null,
      }),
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
    const sliceCallArg = mockGenerateContent.mock.calls[
      mockGenerateContent.mock.calls.length - 1
    ]?.[0] as {
      contents: unknown[];
    };
    expect(sliceCallArg.contents).toHaveLength(
      REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS,
    );
  });

  it("passes apiKey, systemInstruction, RESOLVE_ENTITIES_TOOL, and role-mapped contents to GoogleGenAI and validates missing API key", async () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    delete process.env.GEMINI_API_KEY;
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "Hi" }],
        resolveEntities: vi.fn(),
      }),
    ).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.MISSING_API_KEY },
    });

    process.env.GEMINI_API_KEY = "  secret-key  ";
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Done",
        spec: {
          timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
          groupBy: [],
          metrics: [REPORT_METRIC.SUM_AMOUNT],
          filters: {
            categories: ["  Food  ", "   ", "Food"],
            paidByIds: [],
            splitMethods: [],
            isLocked: null,
          },
          sort: {
            field: REPORT_SORT_FIELD.AMOUNT_CENTS,
            direction: REPORT_SORT_DIRECTION.ASC,
          },
          kpis: [],
        },
        scopeOverride: {
          groupId: GROUP_1,
          cycleSlug: "2026-08",
        },
      }),
    });

    // In BUILDER mode, scopeOverride is always null even when valid
    const builderOut = await aiReportsService.interpretBuilderPrompt({
      messages: [
        { role: "assistant", content: "Hello" },
        { role: "user", content: "Sort by amount" },
      ],
      activeGroupId: GROUP_1,
      anchorCycleSlug: "2026-12",
      currentSpec: {
        schemaVersion: 1,
        dataset: REPORT_DATASET.EXPENSE_REPORTS,
        timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
        groupBy: [],
        metrics: [],
        filters: {},
        sort: {
          field: REPORT_SORT_FIELD.EXPENSE_DATE,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
        kpis: [],
      },
      resolveEntities: vi.fn(),
    });

    expect(mockGoogleGenAIConstructor).toHaveBeenCalledWith({
      apiKey: "secret-key",
    });
    const callArg = mockGenerateContent.mock.calls[0]?.[0] as {
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      config: {
        systemInstruction: string;
        tools: Array<{ functionDeclarations: Array<Record<string, unknown>> }>;
      };
    };
    expect(callArg.contents).toEqual([
      { role: AI_GEMINI_ROLE.MODEL, parts: [{ text: "Hello" }] },
      { role: AI_GEMINI_ROLE.USER, parts: [{ text: "Sort by amount" }] },
    ]);
    expect(callArg.config.systemInstruction).toContain(
      `${AI_GEMINI_CONFIG.MODE_LABEL}${AI_CHAT_MODE.BUILDER}`,
    );
    expect(callArg.config.systemInstruction).toContain(
      AI_GEMINI_CONFIG.CAPABILITIES_LABEL,
    );
    expect(callArg.config.systemInstruction).toContain('"filters":[{"key":');
    expect(callArg.config.systemInstruction).toContain(
      `${AI_GEMINI_CONFIG.ANCHOR_CYCLE_LABEL}2026-12`,
    );
    expect(callArg.config.systemInstruction).toContain(
      AI_GEMINI_CONFIG.CURRENT_SPEC_LABEL,
    );
    expect(callArg.config.tools).toEqual([
      {
        functionDeclarations: [
          expect.objectContaining({
            name: AI_TOOL_NAME.RESOLVE_ENTITIES,
            parameters: expect.objectContaining({
              properties: {
                [AI_TOOL_PARAM.ENTITY_TYPE]: expect.objectContaining({
                  enum: [REPORT_ENTITY_TYPE.USER, REPORT_ENTITY_TYPE.GROUP],
                }),
                [AI_TOOL_PARAM.QUERY]: { type: "STRING" },
              },
              required: [AI_TOOL_PARAM.ENTITY_TYPE, AI_TOOL_PARAM.QUERY],
            }),
          }),
        ],
      },
    ]);

    expect(builderOut.spec?.filters.categories).toEqual(["Food"]);
    expect(builderOut.spec?.sort.field).toBe(REPORT_SORT_FIELD.AMOUNT_CENTS);
    expect(builderOut.scopeOverride).toBeNull();
    expect(builderOut.clarificationCandidates).toEqual([]);

    // Telemetry durationMs must be >= 0 and < 60_000
    const telemetryStr = stdoutSpy.mock.calls
      .map((c) => String(c[0]))
      .find((line) => line.includes('"status":"READY"'));
    expect(telemetryStr).toBeDefined();
    const telemetryObj = JSON.parse(telemetryStr!) as { durationMs: number };
    expect(telemetryObj.durationMs).toBeGreaterThanOrEqual(0);
    expect(telemetryObj.durationMs).toBeLessThan(60_000);

    // Without anchorCycleSlug or currentSpec, instruction omits those lines
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.CLARIFY,
        assistantMessage: "Which group?",
        spec: null,
      }),
    });
    await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "hi" }],
      resolveEntities: vi.fn(),
    });
    const noCtxArg = mockGenerateContent.mock.calls[1]?.[0] as {
      config: { systemInstruction: string };
    };
    expect(noCtxArg.config.systemInstruction).not.toContain(
      AI_GEMINI_CONFIG.ANCHOR_CYCLE_LABEL,
    );
    expect(noCtxArg.config.systemInstruction).not.toContain(
      AI_GEMINI_CONFIG.CURRENT_SPEC_LABEL,
    );
  });

  it("enforces regex anchors, tool timeout, single-field scopeOverride, and same-id cross-entityType dedup", async () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    // Tool timeout fires when resolveEntities stalls past remaining budget
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: [
        {
          name: AI_TOOL_NAME.RESOLVE_ENTITIES,
          args: { entityType: REPORT_ENTITY_TYPE.USER, query: "SlowUser" },
        },
      ],
      candidates: [{ content: { role: "model", parts: [] } }],
    });
    const toolPending = aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "find SlowUser" }],
      timeoutMs: 50,
      resolveEntities: vi.fn(
        () => new Promise<Array<{ id: string; name: string }>>(() => undefined),
      ),
    });
    const toolAssert = expect(toolPending).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.TIMEOUT },
    });
    await vi.advanceTimersByTimeAsync(60);
    await toolAssert;
    expect(clearTimeoutSpy).toHaveBeenCalled();

    const errTelemetryStr = stdoutSpy.mock.calls
      .map((c) => String(c[0]))
      .find((line) => line.includes('"status":"ERROR"'));
    const errTelemetry = JSON.parse(errTelemetryStr!) as { durationMs: number };
    expect(errTelemetry.durationMs).toBeGreaterThanOrEqual(0);
    expect(errTelemetry.durationMs).toBeLessThan(60_000);
    vi.useRealTimers();

    // Same UUID resolved as both USER and GROUP is NOT collapsed by dedup;
    // bare ``` fence without "json" tag works; cycleSlug-only scopeOverride is accepted;
    // prefix/suffix UUIDs and cycleSlugs are rejected by regex anchors.
    const sharedId = USER_1;
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: AI_TOOL_NAME.RESOLVE_ENTITIES,
            args: { entityType: REPORT_ENTITY_TYPE.USER, query: "Shared" },
          },
          {
            name: AI_TOOL_NAME.RESOLVE_ENTITIES,
            args: { entityType: REPORT_ENTITY_TYPE.GROUP, query: "Shared" },
          },
        ],
        candidates: [null],
      })
      .mockResolvedValueOnce({
        text: [
          "```",
          JSON.stringify({
            status: AI_CHAT_STATUS.READY,
            assistantMessage: "Cycle only override",
            spec: {
              timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
              groupBy: [REPORT_GROUP_BY.PAID_BY],
              metrics: [REPORT_METRIC.SUM_AMOUNT],
              filters: {
                paidByIds: [sharedId],
              },
              sort: {
                field: REPORT_SORT_FIELD.SUM_AMOUNT,
                direction: REPORT_SORT_DIRECTION.DESC,
              },
              kpis: [],
            },
            scopeOverride: {
              groupId: `x${GROUP_1}`,
              cycleSlug: "2026-07",
            },
          }),
          "```",
        ].join("\n"),
      });

    const crossTypeOut = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: "user", content: "Shared" }],
      resolveEntities: vi
        .fn()
        .mockResolvedValue([{ id: sharedId, name: "Shared" }]),
    });
    expect(crossTypeOut.resolvedEntities).toEqual([
      { entityType: REPORT_ENTITY_TYPE.USER, id: sharedId, label: "Shared" },
      { entityType: REPORT_ENTITY_TYPE.GROUP, id: sharedId, label: "Shared" },
    ]);
    expect(crossTypeOut.spec?.filters.paidByIds).toEqual([sharedId]);
    expect(crossTypeOut.scopeOverride).toEqual({ cycleSlug: "2026-07" });

    // Prefix/suffix invalid cycleSlugs and prefixed fence are rejected
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Bad slugs",
        spec: {
          timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
          groupBy: [],
          metrics: [REPORT_METRIC.SUM_AMOUNT],
          filters: {},
          sort: {
            field: REPORT_SORT_FIELD.EXPENSE_DATE,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
          kpis: [],
        },
        scopeOverride: {
          groupId: `${GROUP_1}x`,
          cycleSlug: "x2026-07",
        },
      }),
    });
    const badSlug1 = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: "user", content: "test" }],
      activeGroupId: GROUP_1,
      resolveEntities: vi.fn(),
    });
    expect(badSlug1.scopeOverride).toBeNull();

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Bad slug suffix",
        spec: {
          timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
          groupBy: [],
          metrics: [REPORT_METRIC.SUM_AMOUNT],
          filters: {},
          sort: {
            field: REPORT_SORT_FIELD.EXPENSE_DATE,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
          kpis: [],
        },
        scopeOverride: {
          cycleSlug: "2026-07x",
        },
      }),
    });
    const badSlug2 = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: "user", content: "test" }],
      resolveEntities: vi.fn(),
    });
    expect(badSlug2.scopeOverride).toBeNull();

    // Prefix/suffix invalid UUIDs in paidByIds are dropped by UUID_REGEX anchors
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Bad uuid anchors",
        spec: {
          timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
          groupBy: [],
          metrics: [REPORT_METRIC.SUM_AMOUNT],
          filters: {
            paidByIds: [`x${USER_1}`, `${USER_1}x`],
          },
          sort: {
            field: REPORT_SORT_FIELD.EXPENSE_DATE,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
          kpis: [],
        },
      }),
    });
    const badUuidOut = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "test" }],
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
    expect(badUuidOut.status).toBe(AI_CHAT_STATUS.CLARIFY);
    expect(badUuidOut.spec).toBeNull();

    // Group-only scopeOverride (no cycleSlug) is accepted
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Group only override",
        spec: {
          timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
          groupBy: [],
          metrics: [REPORT_METRIC.SUM_AMOUNT],
          filters: {},
          sort: {
            field: REPORT_SORT_FIELD.EXPENSE_DATE,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
          kpis: [],
        },
        scopeOverride: {
          groupId: GROUP_1,
        },
      }),
    });
    const groupOnlyOut = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: "user", content: "test" }],
      activeGroupId: GROUP_1,
      resolveEntities: vi.fn(),
    });
    expect(groupOnlyOut.scopeOverride).toEqual({ groupId: GROUP_1 });

    // CLARIFY response with scopeOverride ignores scopeOverride
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.CLARIFY,
        assistantMessage: "Please clarify",
        spec: null,
        scopeOverride: {
          groupId: GROUP_1,
          cycleSlug: "2026-07",
        },
      }),
    });
    const clarifyOverride = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: "user", content: "test" }],
      activeGroupId: GROUP_1,
      resolveEntities: vi.fn(),
    });
    expect(clarifyOverride.scopeOverride).toBeNull();

    // Prefixed or suffixed markdown fence is not treated as valid JSON
    for (const badFence of [
      'prefix ```json\n{"status":"CLARIFY","assistantMessage":"x"}\n```',
      '```json\n{"status":"CLARIFY","assistantMessage":"x"}\n``` suffix',
    ]) {
      mockGenerateContent.mockResolvedValueOnce({ text: badFence });
      await expect(
        aiReportsService.interpretBuilderPrompt({
          messages: [{ role: "user", content: "test" }],
          resolveEntities: vi.fn(),
        }),
      ).rejects.toBeInstanceOf(AiServiceUnavailableError);
    }
  });

  it("covers tool-budget exhaustion (remainingForTool=0), exact positive durationMs, grouped sort allowlist, and UNSUPPORTED clearing candidates", async () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    // remainingForTool === 0 when model response arrives after deadline
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T12:00:00.000Z"));
    mockGenerateContent.mockImplementationOnce(async () => {
      vi.advanceTimersByTime(60);
      return {
        functionCalls: [
          {
            name: AI_TOOL_NAME.RESOLVE_ENTITIES,
            args: { entityType: REPORT_ENTITY_TYPE.USER, query: "Late" },
          },
        ],
        candidates: [{ content: { role: "model", parts: [] } }],
      };
    });
    await expect(
      aiReportsService.interpretBuilderPrompt({
        messages: [{ role: "user", content: "late tool" }],
        timeoutMs: 50,
        resolveEntities: vi.fn(),
      }),
    ).rejects.toMatchObject({
      details: { reason: AI_SERVICE_ERROR_REASON.TIMEOUT },
    });
    const errLine = stdoutSpy.mock.calls
      .map((c) => String(c[0]))
      .find((l) => l.includes('"status":"ERROR"'));
    expect(JSON.parse(errLine!).durationMs).toBe(60);

    // Positive durationMs on READY + grouped sort by COUNT + UNSUPPORTED clears unresolvedCandidates
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: AI_TOOL_NAME.RESOLVE_ENTITIES,
            args: { entityType: REPORT_ENTITY_TYPE.USER, query: "Ambig" },
          },
        ],
        candidates: [{ content: { role: "model", parts: [] } }],
      })
      .mockImplementationOnce(async () => {
        vi.advanceTimersByTime(25);
        return {
          text: JSON.stringify({
            status: AI_CHAT_STATUS.UNSUPPORTED,
            assistantMessage: "Not supported",
            spec: null,
          }),
        };
      });
    const unsupOut = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "ambig unsupported" }],
      resolveEntities: vi.fn().mockResolvedValue([
        { id: USER_1, name: "A" },
        { id: USER_2, name: "B" },
      ]),
    });
    expect(unsupOut.status).toBe(AI_CHAT_STATUS.UNSUPPORTED);
    expect(unsupOut.clarificationCandidates).toEqual([]);
    const okLine = stdoutSpy.mock.calls
      .map((c) => String(c[0]))
      .find((l) => l.includes('"status":"UNSUPPORTED"'));
    expect(JSON.parse(okLine!).durationMs).toBe(25);
    vi.useRealTimers();

    // Grouped sort allows COUNT and rejects EXPENSE_DATE (falls back to SUM_AMOUNT)
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Count sort",
        spec: {
          timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
          groupBy: [REPORT_GROUP_BY.CATEGORY],
          metrics: [REPORT_METRIC.COUNT],
          filters: {},
          sort: {
            field: REPORT_SORT_FIELD.COUNT,
            direction: REPORT_SORT_DIRECTION.ASC,
          },
          kpis: [],
        },
      }),
    });
    const countSortOut = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "sort by count" }],
      resolveEntities: vi.fn(),
    });
    expect(countSortOut.spec?.sort.field).toBe(REPORT_SORT_FIELD.COUNT);
  });
});
