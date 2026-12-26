import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HelperHandoffContextRequest,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import type * as RouterMod from "@/lib/llm/provider";
import type * as AiHelperMod from "@/services/ai-helper.service";
import type * as ErrorsMod from "@/lib/errors";
let AiServiceUnavailableError: typeof ErrorsMod.AiServiceUnavailableError;
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_ENTITY_KIND,
  HELPER_GEMINI_CONFIG,
  HELPER_HTTP_METHOD,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  HELPER_RESPONSE_SOURCE,
  HELPER_SECURITY_DIRECTIVE,
  MEMBER_ROLE,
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

let aiHelperService: typeof AiHelperMod.aiHelperService;
let isModelInCooldown: typeof RouterMod.isModelInCooldown;
let markModelCooldown: typeof RouterMod.markModelCooldown;

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";

function buildSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.EXPENSES,
    pathname: "/expenses",
    activeGroupId: GROUP_ID,
    activeGroupName: "Apartment 4B",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [{ label: "Cycle Total", value: "$320.00" }],
    activeFilterSummary: null,
    ...overrides,
  };
}

function makeGeminiTextResponse(payload: unknown): { text: string } {
  return { text: JSON.stringify(payload) };
}

function makeGeminiToolCallResponse(args: Record<string, unknown>): {
  functionCalls: Array<{ name: string; args: Record<string, unknown> }>;
} {
  return {
    functionCalls: [
      {
        name: "resolve_entities",
        args,
      },
    ],
  };
}

function makeStatusError(
  status: number,
  message = "upstream error",
): Error & {
  status: number;
} {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

describe("aiHelperService — @google/genai client, tool loop & registry enforcement", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalGeminiModel = process.env.GEMINI_MODEL;
  const originalGeminiModels = process.env.GEMINI_MODELS;

  beforeEach(async () => {
    vi.resetModules();
    const routerMod = await import("@/lib/llm/provider");
    const helperMod = await import("@/services/ai-helper.service");
    const errorsMod = await import("@/lib/errors");
    AiServiceUnavailableError = errorsMod.AiServiceUnavailableError;
    isModelInCooldown = routerMod.isModelInCooldown;
    markModelCooldown = routerMod.markModelCooldown;
    aiHelperService = helperMod.aiHelperService;
    mockGenerateContent.mockReset();
    mockGoogleGenAIConstructor.mockReset();
    process.env.GEMINI_API_KEY = "test-gemini-api-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
    delete process.env.GEMINI_MODELS;
  });

  afterEach(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
    if (originalGeminiModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = originalGeminiModel;
    }
    if (originalGeminiModels === undefined) {
      delete process.env.GEMINI_MODELS;
    } else {
      process.env.GEMINI_MODELS = originalGeminiModels;
    }
  });

  it("throws AiServiceUnavailableError when GEMINI_API_KEY is missing or upstream fails", async () => {
    delete process.env.GEMINI_API_KEY;

    const emptyResolver = async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    });

    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Explain equal splits",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        emptyResolver,
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);
    expect(mockGoogleGenAIConstructor).not.toHaveBeenCalled();

    process.env.GEMINI_API_KEY = "test-gemini-api-key";

    mockGenerateContent.mockRejectedValueOnce(makeStatusError(500, "quota"));
    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Explain equal splits",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        emptyResolver,
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);


    mockGenerateContent.mockRejectedValueOnce(new TypeError("network down"));
    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Explain equal splits",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        emptyResolver,
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);
  });

  it("returns explanation, valid same-page ACTION_PROPOSAL, and off-page REDIRECT_PROPOSAL", async () => {
    const emptyResolver = async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    });

    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "Log shared costs and track cycle totals on Expenses.",
        followUpChips: ["Add a shared expense", "Explain equal split"],
      }),
    );
    const explanation = await aiHelperService.generateReply(
      {
        request: {
          message: "What can I do here?",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(explanation.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(explanation.capabilities.length).toBeGreaterThan(0);
    expect(explanation.followUpChips).toEqual([
      "Add a shared expense",
      "Explain equal split",
    ]);
    expect(explanation.guidedFormHandoff).toBeNull();

    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
        message: "Ready to add the $45.00 groceries expense.",
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        payload: {
          groupId: GROUP_ID,
          description: "Whole Foods",
          category: "Groceries",
          amountCents: 4500,
        },
        previewFields: [
          { label: "Description", value: "Whole Foods" },
          { label: "Amount", value: "$45.00" },
        ],
      }),
    );
    const proposal = await aiHelperService.generateReply(
      {
        request: {
          message: "Add a $45 Whole Foods groceries expense",
          pageSnapshot: buildSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES }),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(proposal.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(proposal.actionProposal?.targetMethod).toBe(HELPER_HTTP_METHOD.POST);
    expect(proposal.actionProposal?.targetEndpoint).toBe("/api/expenses");
    expect(proposal.actionPreviewFields).toHaveLength(2);
    expect(proposal.guidedFormHandoff).toBeNull();

    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
        message: "Let's record that settlement.",
        actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
        payload: {
          groupId: GROUP_ID,
          payerId: USER_ID,
          recipientId: OTHER_USER_ID,
          amountCents: 2000,
        },
        previewFields: [{ label: "Amount", value: "$20.00" }],
      }),
    );
    const offPage = await aiHelperService.generateReply(
      {
        request: {
          message: "Record that I paid $20 to Sam",
          pageSnapshot: buildSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES }),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(offPage.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(offPage.actionProposal).toBeNull();
    expect(offPage.redirectProposal?.targetPath).toBe(
      `/dashboard?group=${GROUP_ID}&cycle=2026-12`,
    );
    expect(offPage.guidedFormHandoff).toBeNull();
  });

  it("executes resolve_entities tool loop with LIMIT 10 slicing and caps at round > MAX_TOOL_ROUNDS", async () => {
    mockGenerateContent
      .mockResolvedValueOnce(
        makeGeminiToolCallResponse({
          entityKind: HELPER_ENTITY_KIND.MEMBERS,
          groupId: GROUP_ID,
        }),
      )
      .mockResolvedValueOnce(
        makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Ready to remind Sam.",
          actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
          payload: {
            groupId: GROUP_ID,
            debtorId: OTHER_USER_ID,
          },
          previewFields: [{ label: "Debtor", value: "Sam Rivera" }],
        }),
      );

    const resolveEntities = vi.fn(async () => ({
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      items: Array.from({ length: 12 }, (_, idx) => ({
        id:
          idx === 0
            ? OTHER_USER_ID
            : `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
        label: idx === 0 ? "Sam Rivera" : `Member ${idx}`,
        detail: MEMBER_ROLE.MEMBER,
      })),
    }));

    const output = await aiHelperService.generateReply(
      {
        request: {
          message: "Remind Sam about rent",
          pageSnapshot: buildSnapshot({
            pageId: HELPER_PAGE_ID.DASHBOARD,
            pathname: "/dashboard",
          }),
          history: [],
        },
      },
      resolveEntities,
    );

    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(resolveEntities).toHaveBeenCalledTimes(1);
    const secondRequest = mockGenerateContent.mock.calls[1]?.[0] as {
      contents: Array<{
        parts: Array<{ functionResponse?: { response: { items: unknown[] } } }>;
      }>;
    };
    const toolResponseItems =
      secondRequest.contents[2]?.parts[0]?.functionResponse?.response.items;
    expect(toolResponseItems).toHaveLength(10);
    expect(output.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(output.actionProposal?.targetEndpoint).toBe("/api/reminders");

    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValue(
      makeGeminiToolCallResponse({ entityKind: HELPER_ENTITY_KIND.GROUPS }),
    );
    const loopResolver = vi.fn(async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [{ id: GROUP_ID, label: "Apartment 4B", detail: "ACTIVE" }],
    }));

    const capped = await aiHelperService.generateReply(
      {
        request: {
          message: "Check my groups",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      loopResolver,
    );

    expect(mockGenerateContent).toHaveBeenCalledTimes(
      HELPER_LIMITS.MAX_TOOL_ROUNDS + 1,
    );
    expect(loopResolver).toHaveBeenCalledTimes(
      HELPER_LIMITS.MAX_TOOL_ROUNDS + 1,
    );
    const finalTurnConfig = (
      mockGenerateContent.mock.calls[HELPER_LIMITS.MAX_TOOL_ROUNDS]?.[0] as {
        config: { tools?: unknown; responseMimeType?: string };
      }
    ).config;
    expect(finalTurnConfig.tools).toBeUndefined();
    expect(finalTurnConfig.responseMimeType).toBe(
      HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON,
    );
    expect(capped.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(capped.actionProposal).toBeNull();
  });

  it("executes multiple parallel resolve_entities calls in a single round and pairs them 1:1", async () => {
    const resolveEntities = vi.fn(
      async (query: { entityKind: string; search?: string }) => ({
        entityKind:
          query.entityKind as (typeof HELPER_ENTITY_KIND)[keyof typeof HELPER_ENTITY_KIND],
        items: [
          {
            id:
              query.entityKind === HELPER_ENTITY_KIND.GROUPS
                ? GROUP_ID
                : OTHER_USER_ID,
            label: query.search ?? "match",
            detail: "ok",
          },
        ],
      }),
    );

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: HELPER_GEMINI_CONFIG.TOOL_NAME,
            args: {
              entityKind: HELPER_ENTITY_KIND.GROUPS,
              search: "Apartment",
            },
          },
          {
            name: "ignored_unknown_tool",
            args: { entityKind: HELPER_ENTITY_KIND.EXPENSES },
          },
          {
            name: HELPER_GEMINI_CONFIG.TOOL_NAME,
            args: {
              entityKind: HELPER_ENTITY_KIND.MEMBERS,
              groupId: GROUP_ID,
              search: "Sam",
            },
          },
        ],
      })
      .mockResolvedValueOnce(
        makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Resolved both group and member in one round.",
        }),
      );

    const output = await aiHelperService.generateReply(
      {
        request: {
          message: "Find Apartment and Sam",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      resolveEntities,
    );

    expect(resolveEntities).toHaveBeenCalledTimes(2);
    expect(resolveEntities).toHaveBeenNthCalledWith(1, {
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      search: "Apartment",
    });
    expect(resolveEntities).toHaveBeenNthCalledWith(2, {
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      groupId: GROUP_ID,
      search: "Sam",
    });

    const round2Request = mockGenerateContent.mock.calls[1]?.[0] as {
      contents: Array<{
        role: string;
        parts: Array<{
          functionCall?: { name: string; args: Record<string, unknown> };
          functionResponse?: {
            name: string;
            response: { entityKind: string; items: unknown[] };
          };
        }>;
      }>;
    };
    const echoedModelTurn = round2Request.contents[1];
    const functionResponseTurn = round2Request.contents[2];
    expect(echoedModelTurn?.role).toBe(HELPER_GEMINI_CONFIG.ROLE_MODEL);
    expect(echoedModelTurn?.parts).toHaveLength(2);
    expect(echoedModelTurn?.parts[0]?.functionCall?.name).toBe(
      HELPER_GEMINI_CONFIG.TOOL_NAME,
    );
    expect(echoedModelTurn?.parts[1]?.functionCall?.name).toBe(
      HELPER_GEMINI_CONFIG.TOOL_NAME,
    );
    expect(functionResponseTurn?.role).toBe(HELPER_GEMINI_CONFIG.ROLE_USER);
    expect(functionResponseTurn?.parts).toHaveLength(2);
    expect(
      functionResponseTurn?.parts[0]?.functionResponse?.response.entityKind,
    ).toBe(HELPER_ENTITY_KIND.GROUPS);
    expect(
      functionResponseTurn?.parts[1]?.functionResponse?.response.entityKind,
    ).toBe(HELPER_ENTITY_KIND.MEMBERS);
    expect(output.message).toBe("Resolved both group and member in one round.");
  });

  it("caps parallel functionCalls per round at MAX_TOOL_CALLS_PER_ROUND (5)", async () => {
    const resolveEntities = vi.fn(async (query: { search?: string }) => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [
        { id: GROUP_ID, label: query.search ?? "group", detail: "ACTIVE" },
      ],
    }));

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: Array.from({ length: 7 }, (_, idx) => ({
          name: HELPER_GEMINI_CONFIG.TOOL_NAME,
          args: {
            entityKind: HELPER_ENTITY_KIND.GROUPS,
            search: `group-${idx}`,
          },
        })),
      })
      .mockResolvedValueOnce(
        makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Capped at 5 tool calls.",
        }),
      );

    const output = await aiHelperService.generateReply(
      {
        request: {
          message: "Search 7 groups at once",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      resolveEntities,
    );

    expect(HELPER_LIMITS.MAX_TOOL_CALLS_PER_ROUND).toBe(5);
    expect(resolveEntities).toHaveBeenCalledTimes(
      HELPER_LIMITS.MAX_TOOL_CALLS_PER_ROUND,
    );

    const round2Request = mockGenerateContent.mock.calls[1]?.[0] as {
      contents: Array<{
        parts: Array<{
          functionCall?: { name: string };
          functionResponse?: { name: string };
        }>;
      }>;
    };
    expect(round2Request.contents[1]?.parts).toHaveLength(
      HELPER_LIMITS.MAX_TOOL_CALLS_PER_ROUND,
    );
    expect(round2Request.contents[2]?.parts).toHaveLength(
      HELPER_LIMITS.MAX_TOOL_CALLS_PER_ROUND,
    );
    expect(output.message).toBe("Capped at 5 tool calls.");
  });

  it("drops non-UUID groupId and caps search length before calling resolveEntities", async () => {
    const resolveEntities = vi.fn(async () => ({
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      items: [],
    }));
    const longSearch = `  ${"a".repeat(260)}  `;

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: HELPER_GEMINI_CONFIG.TOOL_NAME,
            args: {
              entityKind: HELPER_ENTITY_KIND.MEMBERS,
              groupId: "not-a-valid-uuid",
              search: longSearch,
            },
          },
          {
            name: HELPER_GEMINI_CONFIG.TOOL_NAME,
            args: {
              entityKind: HELPER_ENTITY_KIND.MEMBERS,
              groupId: `  ${GROUP_ID}  `,
              search: "   ",
            },
          },
        ],
      })
      .mockResolvedValueOnce(
        makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Validated tool args.",
        }),
      );

    await aiHelperService.generateReply(
      {
        request: {
          message: "Validate tool arguments",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      resolveEntities,
    );

    expect(resolveEntities).toHaveBeenCalledTimes(2);
    expect(resolveEntities).toHaveBeenNthCalledWith(1, {
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      search: "a".repeat(200),
    });
    expect(resolveEntities).toHaveBeenNthCalledWith(2, {
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      groupId: GROUP_ID,
    });
  });

  it("enforces responseMimeType JSON without tools on final synthesis turn (round === MAX_TOOL_ROUNDS)", async () => {
    const loopResolver = vi.fn(async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [{ id: GROUP_ID, label: "Apartment 4B", detail: "ACTIVE" }],
    }));

    mockGenerateContent
      .mockResolvedValueOnce(
        makeGeminiToolCallResponse({ entityKind: HELPER_ENTITY_KIND.GROUPS }),
      )
      .mockResolvedValueOnce(
        makeGeminiToolCallResponse({ entityKind: HELPER_ENTITY_KIND.MEMBERS }),
      )
      .mockResolvedValueOnce(
        makeGeminiToolCallResponse({ entityKind: HELPER_ENTITY_KIND.EXPENSES }),
      )
      .mockResolvedValueOnce(
        makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Synthesized answer after 3 tool rounds.",
          followUpChips: ["Summary"],
        }),
      );

    const output = await aiHelperService.generateReply(
      {
        request: {
          message: "Investigate my group expenses",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      loopResolver,
    );

    expect(mockGenerateContent).toHaveBeenCalledTimes(
      HELPER_LIMITS.MAX_TOOL_ROUNDS + 1,
    );
    for (let round = 0; round < HELPER_LIMITS.MAX_TOOL_ROUNDS; round++) {
      const config = (
        mockGenerateContent.mock.calls[round]?.[0] as {
          config: { tools?: unknown; responseMimeType?: string };
        }
      ).config;
      expect(config.tools).toBeDefined();
      expect(config.responseMimeType).toBeUndefined();
    }
    const finalConfig = (
      mockGenerateContent.mock.calls[HELPER_LIMITS.MAX_TOOL_ROUNDS]?.[0] as {
        config: { tools?: unknown; responseMimeType?: string };
      }
    ).config;
    expect(finalConfig.tools).toBeUndefined();
    expect(finalConfig.responseMimeType).toBe(
      HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON,
    );
    expect(output.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(output.message).toBe("Synthesized answer after 3 tool rounds.");
  });

  it("returns DEFAULT_EXPLANATION instead of leaking malformed JSON starting with {", async () => {
    const emptyResolver = async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    });

    for (const raw of [
      "{not valid json}",
      '{"kind":"EXPLANATION","message":"truncated',
      '```json\n{"broken": }\n```',
    ]) {
      mockGenerateContent.mockResolvedValueOnce({ text: raw });
      const output = await aiHelperService.generateReply(
        {
          request: {
            message: "Explain equal splits",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        emptyResolver,
      );
      expect(output.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(output.message).toBe(HELPER_MESSAGES.DEFAULT_EXPLANATION);
    }
  });

  it("serializes populated handoffContext into Gemini systemInstruction and omits it when empty", async () => {
    const emptyResolver = async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    });
    const handoffContext: HelperHandoffContextRequest = {
      lastInspectedElement: {
        label: "Cycle Total",
        kind: "kpi",
        explanation: "Total spent this cycle.",
      },
      activeProposal: {
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        title: "Add Shared Expense",
        payloadJson: JSON.stringify({
          groupId: GROUP_ID,
          description: "Dinner",
          amountCents: 3000,
        }),
        previewFields: [{ label: "Amount", value: "$30.00" }],
        source: HELPER_RESPONSE_SOURCE.INTERNAL,
      },
      lastDeterministicSummary: "Prepared Dinner expense proposal.",
    };

    mockGenerateContent.mockResolvedValue(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "Updated the details.",
      }),
    );

    await aiHelperService.generateReply(
      {
        request: {
          message: "Make it $25 instead",
          pageSnapshot: buildSnapshot(),
          history: [],
          handoffContext,
        },
      },
      emptyResolver,
    );

    const populatedRequest = mockGenerateContent.mock.calls[0]?.[0] as {
      config: { systemInstruction: string };
    };
    const populatedPrompt = populatedRequest.config.systemInstruction;
    expect(populatedPrompt).toContain(HELPER_SECURITY_DIRECTIVE);
    expect(
      populatedPrompt.startsWith(
        `${HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_INTRO}${HELPER_GEMINI_CONFIG.LINE_SEPARATOR}${HELPER_SECURITY_DIRECTIVE}`,
      ),
    ).toBe(true);
    expect(populatedPrompt).toContain(
      `[HANDOFF_CONTEXT] ${JSON.stringify(handoffContext)}`,
    );

    await aiHelperService.generateReply(
      {
        request: {
          message: "Explain equal splits",
          pageSnapshot: buildSnapshot(),
          history: [],
          handoffContext: {
            lastInspectedElement: null,
            activeProposal: null,
            lastDeterministicSummary: "   ",
          },
        },
      },
      emptyResolver,
    );

    const emptyRequest = mockGenerateContent.mock.calls[1]?.[0] as {
      config: { systemInstruction: string };
    };
    const emptyPrompt = emptyRequest.config.systemInstruction;
    expect(emptyPrompt).toContain(HELPER_SECURITY_DIRECTIVE);
    expect(emptyPrompt).not.toContain(
      `${HELPER_GEMINI_CONFIG.HANDOFF_CONTEXT_PREFIX}${HELPER_GEMINI_CONFIG.OPEN_BRACE}`,
    );
  });

  it("sanitizes valid guidedFormHandoff on EXPLANATION replies and drops malformed or unknown-action handoffs", async () => {
    const emptyResolver = async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    });

    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "I captured the description and amount — fill in the rest.",
        guidedFormHandoff: {
          action: "CREATE_EXPENSE",
          values: {
            description: "  Dinner  ",
            amountCents: 4500,
            confirmed: true,
            ignoredNull: null,
            ignoredBlank: "   ",
            ignoredObj: { nested: true },
          },
        },
      }),
    );
    const validRes = await aiHelperService.generateReply(
      {
        request: {
          message: "Add a dinner expense",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(validRes.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(validRes.guidedFormHandoff).toEqual({
      action: "CREATE_EXPENSE",
      valuesJson: JSON.stringify({
        description: "Dinner",
        amountCents: "4500",
        confirmed: "true",
      }),
    });

    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "Cannot do that.",
        guidedFormHandoff: {
          action: "DELETE_ACCOUNT",
          values: { reason: "oops" },
        },
      }),
    );
    const unknownActionRes = await aiHelperService.generateReply(
      {
        request: {
          message: "Delete everything",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(unknownActionRes.guidedFormHandoff).toBeNull();

    const oversizedValues: Record<string, string> = {};
    for (let i = 0; i < HELPER_LIMITS.MAX_HANDOFF_FORM_VALUES + 5; i += 1) {
      oversizedValues[`field${i}`] = "a".repeat(
        HELPER_LIMITS.MAX_HANDOFF_TEXT_LENGTH + 50,
      );
    }
    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "Truncated handoff.",
        guidedFormHandoff: {
          action: "EDIT_EXPENSE",
          values: oversizedValues,
        },
      }),
    );
    const oversizedRes = await aiHelperService.generateReply(
      {
        request: {
          message: "Edit an expense",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(oversizedRes.guidedFormHandoff).not.toBeNull();
    const sanitizedValues = JSON.parse(
      oversizedRes.guidedFormHandoff?.valuesJson ?? "{}",
    ) as Record<string, string>;
    expect(Object.keys(sanitizedValues)).toHaveLength(
      HELPER_LIMITS.MAX_HANDOFF_FORM_VALUES,
    );
    expect(sanitizedValues.field0).toHaveLength(
      HELPER_LIMITS.MAX_HANDOFF_TEXT_LENGTH,
    );

    const malformedHandoffs: unknown[] = [
      null,
      [],
      { action: "CREATE_EXPENSE", values: {} },
      {
        action: "CREATE_EXPENSE",
        values: { empty: "   ", badNum: Number.NaN },
      },
    ];
    for (const guidedFormHandoff of malformedHandoffs) {
      mockGenerateContent.mockResolvedValueOnce(
        makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Fallback explanation.",
          guidedFormHandoff,
        }),
      );
      const malformedRes = await aiHelperService.generateReply(
        {
          request: {
            message: "Malformed handoff",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        emptyResolver,
      );
      expect(malformedRes.guidedFormHandoff).toBeNull();
    }
  });

  it("rotates across GEMINI_MODELS proactively and falls back on 429", async () => {
    process.env.GEMINI_MODELS = "model-fast:15,model-backup:5";
    const calledModels: string[] = [];
    mockGenerateContent.mockImplementation(
      async (params: { model: string }) => {
        calledModels.push(params.model);
        if (calledModels.length === 1) {
          throw makeStatusError(429, "rate limited");
        }
        return makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Recovered via fallback model.",
          followUpChips: ["Summary"],
        });
      },
    );

    const output = await aiHelperService.generateReply(
      {
        request: {
          message: "Hello",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      async () => ({ entityKind: HELPER_ENTITY_KIND.GROUPS, items: [] }),
    );

    expect(calledModels).toEqual(["model-fast", "model-backup"]);
    expect(output.message).toBe("Recovered via fallback model.");
  });

  it("attempts a single-model pool only once on 429 instead of retrying cooled-down model", async () => {
    process.env.GEMINI_MODEL = "single-model";
    mockGenerateContent.mockRejectedValue(makeStatusError(429, "rate limited"));

    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Hello",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        async () => ({ entityKind: HELPER_ENTITY_KIND.GROUPS, items: [] }),
      ),
    ).rejects.toMatchObject({ details: { upstreamStatus: 429 } });

    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it("throws AiServiceUnavailableError with zero calls when all models are already cooled down", async () => {
    process.env.GEMINI_MODELS = "model-a:10,model-b:10";
    markModelCooldown("model-a");
    markModelCooldown("model-b");
    mockGenerateContent.mockResolvedValue(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "Should never be called.",
      }),
    );

    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Hello",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        async () => ({ entityKind: HELPER_ENTITY_KIND.GROUPS, items: [] }),
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);

    expect(mockGenerateContent).toHaveBeenCalledTimes(0);
  });

  it("short-circuits immediately with zero Gemini calls when parentSignal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort("client-disconnected");

    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Hello",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
          signal: controller.signal,
        },
        async () => ({ entityKind: HELPER_ENTITY_KIND.GROUPS, items: [] }),
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);

    expect(mockGoogleGenAIConstructor).not.toHaveBeenCalled();
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("aborts in-flight Gemini call on parentSignal abort without retrying fallback models or cooling down healthy models", async () => {
    process.env.GEMINI_MODELS = "model-a:10,model-b:10";
    const controller = new AbortController();
    let capturedSignal: AbortSignal | undefined;

    mockGenerateContent.mockImplementationOnce(
      async (params: { config?: { abortSignal?: AbortSignal } }) => {
        capturedSignal = params.config?.abortSignal;
        controller.abort("client-disconnected");
        const err = new Error("Request aborted");
        err.name = "AbortError";
        throw err;
      },
    );

    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Hello",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
          signal: controller.signal,
        },
        async () => ({ entityKind: HELPER_ENTITY_KIND.GROUPS, items: [] }),
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(true);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(isModelInCooldown("model-a")).toBe(false);
    expect(isModelInCooldown("model-b")).toBe(false);
  });

  it("stops before starting the next tool round if parentSignal aborts during resolveEntities", async () => {
    const controller = new AbortController();

    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiToolCallResponse({
        entityKind: HELPER_ENTITY_KIND.GROUPS,
      }),
    );

    const resolveEntities = vi.fn(async () => {
      controller.abort("client-disconnected");
      return {
        entityKind: HELPER_ENTITY_KIND.GROUPS,
        items: [{ id: GROUP_ID, label: "Apartment 4B", detail: "ACTIVE" }],
      };
    });

    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Check my groups",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
          signal: controller.signal,
        },
        resolveEntities,
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);

    expect(resolveEntities).toHaveBeenCalledTimes(1);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it("turns incomplete UPDATE_EXPENSE proposals with an inspected expenseId into an EDIT_EXPENSE guidedFormHandoff instead of INVALID_PROPOSAL_DECLINE", async () => {
    const emptyResolver = async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    });
    const inspectedExpenseId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    mockGenerateContent.mockResolvedValueOnce(
      makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
        message: "Ready to update this expense.",
        actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
        payload: {},
        previewFields: [],
      }),
    );

    const incompleteEdit = await aiHelperService.generateReply(
      {
        request: {
          message: "can we edit this?",
          pageSnapshot: buildSnapshot({
            pageId: HELPER_PAGE_ID.EXPENSES,
            pathname: "/expenses",
          }),
          history: [],
          handoffContext: {
            lastInspectedElement: {
              label: "Expense Row",
              kind: "row",
              expenseId: inspectedExpenseId,
              groupId: GROUP_ID,
            },
          },
        },
      },
      emptyResolver,
    );

    expect(incompleteEdit.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(incompleteEdit.message).toBe(
      HELPER_MESSAGES.INCOMPLETE_EDIT_EXPENSE_PROMPT,
    );
    expect(incompleteEdit.guidedFormHandoff).toEqual({
      action: "EDIT_EXPENSE",
      valuesJson: JSON.stringify({ expenseId: inspectedExpenseId }),
    });
  });
});
