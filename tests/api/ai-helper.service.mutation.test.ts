import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type * as ErrorsMod from "@/lib/errors";
let AiServiceUnavailableError: typeof ErrorsMod.AiServiceUnavailableError;
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
  HELPER_GEMINI_CONFIG,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
} from "@/types";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";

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

import type * as AiHelperMod from "@/services/ai-helper.service";

let aiHelperService: typeof AiHelperMod.aiHelperService;

const GROUP_ID = "22222222-2222-4222-8222-222222222222";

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

function geminiTextResp(text: string): { text: string } {
  return { text };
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

const emptyResolver = vi.fn(async () => ({
  entityKind: HELPER_ENTITY_KIND.GROUPS,
  items: [],
}));

const originalEnv = { ...process.env };

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  const helperMod = await import("@/services/ai-helper.service");
  const errorsMod = await import("@/lib/errors");
  AiServiceUnavailableError = errorsMod.AiServiceUnavailableError;
  aiHelperService = helperMod.aiHelperService;
  mockGenerateContent.mockReset();
  mockGoogleGenAIConstructor.mockReset();
  process.env.GEMINI_API_KEY = "test-api-key";
  delete process.env.GEMINI_MODEL;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("aiHelperService mutation coverage", () => {
  it("validates API key, builds Gemini SDK request with default/custom model, history roles, and tools", async () => {
    process.env.GEMINI_API_KEY = "   ";
    await expect(
      aiHelperService.generateReply(
        {
          request: {
            message: "Hi",
            pageSnapshot: buildSnapshot(),
            history: [],
          },
        },
        emptyResolver,
      ),
    ).rejects.toThrow(AiServiceUnavailableError);
    expect(mockGoogleGenAIConstructor).not.toHaveBeenCalled();

    process.env.GEMINI_API_KEY = "  my-key  ";
    process.env.GEMINI_MODEL = "   ";
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "  Explained  ",
          followUpChips: [
            "  Chip 1 ",
            "",
            123,
            "Chip 2",
            "Chip 3",
            "Chip 4",
            "Chip 5",
          ],
        }),
      ),
    );

    const out = await aiHelperService.generateReply(
      {
        request: {
          message: "How does split work?",
          pageSnapshot: buildSnapshot(),
          history: [
            { role: HELPER_CHAT_ROLE.USER, content: "prev q" },
            { role: HELPER_CHAT_ROLE.ASSISTANT, content: "prev a" },
          ],
        },
      },
      emptyResolver,
    );

    expect(mockGoogleGenAIConstructor).toHaveBeenCalledWith({
      apiKey: "my-key",
    });
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    const callArg = mockGenerateContent.mock.calls[0]?.[0] as {
      model: string;
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      config: {
        systemInstruction: string;
        tools: Array<{
          functionDeclarations: Array<{
            name: string;
            description: string;
            parameters: {
              type: string;
              properties: Record<string, unknown>;
              required: string[];
            };
          }>;
        }>;
        temperature: number;
        thinkingConfig?: { thinkingBudget: number };
        abortSignal?: AbortSignal;
      };
    };
    expect(callArg.model).toBe(HELPER_GEMINI_CONFIG.DEFAULT_MODEL);
    expect(callArg.config.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: HELPER_GEMINI_CONFIG.TOOL_NAME,
            description: HELPER_GEMINI_CONFIG.TOOL_DESCRIPTION,
            parameters: {
              type: HELPER_GEMINI_CONFIG.PARAM_TYPE_OBJECT,
              properties: {
                entityKind: {
                  type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING,
                  enum: Object.values(HELPER_ENTITY_KIND),
                },
                groupId: { type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING },
                search: { type: HELPER_GEMINI_CONFIG.PARAM_TYPE_STRING },
              },
              required: [HELPER_GEMINI_CONFIG.ENTITY_KIND_FIELD],
            },
          },
        ],
      },
    ]);
    const pageEntry = HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.EXPENSES];
    expect(callArg.config.systemInstruction).toContain(pageEntry.displayName);
    expect(callArg.config.systemInstruction).toContain(
      HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_INTRO,
    );
    expect(callArg.contents).toEqual([
      { role: HELPER_GEMINI_CONFIG.ROLE_USER, parts: [{ text: "prev q" }] },
      { role: HELPER_GEMINI_CONFIG.ROLE_MODEL, parts: [{ text: "prev a" }] },
      {
        role: HELPER_GEMINI_CONFIG.ROLE_USER,
        parts: [{ text: "How does split work?" }],
      },
    ]);
    expect(callArg.config.temperature).toBe(HELPER_LIMITS.DEFAULT_TEMPERATURE);
    expect(callArg.config.thinkingConfig).toEqual({
      thinkingBudget: HELPER_LIMITS.DEFAULT_THINKING_BUDGET,
    });
    expect(callArg.config.abortSignal).toBeInstanceOf(AbortSignal);

    expect(out.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(out.message).toBe("Explained");
    expect(out.followUpChips).toEqual(
      ["Chip 1", "Chip 2", "Chip 3", "Chip 4", "Chip 5"].slice(
        0,
        HELPER_LIMITS.MAX_FOLLOW_UP_CHIPS,
      ),
    );
    expect(out.capabilities).toEqual(pageEntry.capabilities);

    // Custom GEMINI_MODEL with surrounding whitespace is trimmed
    process.env.GEMINI_MODEL = "  gemini-2.5-pro  ";
    mockGenerateContent.mockResolvedValueOnce(geminiTextResp("ok"));
    const customOut = await aiHelperService.generateReply(
      {
        request: {
          message: "Hi",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(
      (mockGenerateContent.mock.calls[1]?.[0] as { model: string }).model,
    ).toBe("gemini-2.5-pro");
    expect(customOut.followUpChips).toEqual(pageEntry.quickChips);
    expect(customOut.capabilities).toEqual(pageEntry.capabilities);
  });

  it("maps SDK rejections, upstream HTTP status, null response, and empty/non-string text to AiServiceUnavailableError", async () => {
    const req = {
      request: {
        message: "Test",
        pageSnapshot: buildSnapshot(),
        history: [],
      },
    };

    // Error throw
    mockGenerateContent.mockRejectedValueOnce(new TypeError("net err"));
    await expect(
      aiHelperService.generateReply(req, emptyResolver),
    ).rejects.toMatchObject({ details: { cause: "TypeError" } });

    // Non-Error throw
    mockGenerateContent.mockRejectedValueOnce("raw-error");
    await expect(
      aiHelperService.generateReply(req, emptyResolver),
    ).rejects.toMatchObject({ details: { cause: "raw-error" } });

    // Upstream HTTP status
    mockGenerateContent.mockRejectedValueOnce(makeStatusError(502, "rate"));
    await expect(
      aiHelperService.generateReply(req, emptyResolver),
    ).rejects.toMatchObject({ details: { upstreamStatus: 502 } });

    vi.resetModules();
    aiHelperService = (await import("@/services/ai-helper.service")).aiHelperService;
    AiServiceUnavailableError = (await import("@/lib/errors")).AiServiceUnavailableError;

    // Null response
    mockGenerateContent.mockResolvedValueOnce(null);
    await expect(
      aiHelperService.generateReply(req, emptyResolver),
    ).rejects.toMatchObject({ details: { upstreamStatus: 0 } });

    // Empty / non-string text
    for (const body of [{}, { text: 123 }, { text: "   " }]) {
      mockGenerateContent.mockResolvedValueOnce(body);
      await expect(
        aiHelperService.generateReply(req, emptyResolver),
      ).rejects.toThrow(AiServiceUnavailableError);
    }
  });

  it("handles tool call loop, entityKind fallback, trimmed groupId/search, item slicing, and MAX_TOOL_ROUNDS fallback", async () => {
    const resolver = vi.fn(async () => ({
      entityKind: HELPER_ENTITY_KIND.MEMBERS,
      items: Array.from({ length: HELPER_LIMITS.ENTITY_LIMIT + 5 }, (_, i) => ({
        id: `id-${i}`,
        label: `User ${i}`,
        detail: "member",
      })),
    }));

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: HELPER_GEMINI_CONFIG.TOOL_NAME,
            args: {
              entityKind: "INVALID_KIND",
              groupId: `  ${GROUP_ID}  `,
              search: "  alice  ",
            },
          },
        ],
      })
      .mockResolvedValueOnce(
        geminiTextResp('```json\n{"kind":"EXPLANATION","message":""}\n```'),
      );

    const out = await aiHelperService.generateReply(
      {
        request: {
          message: "Who is in group?",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      resolver,
    );

    expect(resolver).toHaveBeenCalledWith({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      groupId: GROUP_ID,
      search: "alice",
    });
    const round2Call = mockGenerateContent.mock.calls[1]?.[0] as {
      contents: Array<{
        role: string;
        parts: Array<{ functionResponse?: { response: { items: unknown[] } } }>;
      }>;
    };
    const fnResp =
      round2Call.contents[round2Call.contents.length - 1]?.parts[0]
        ?.functionResponse;
    expect(fnResp?.response.items).toHaveLength(HELPER_LIMITS.ENTITY_LIMIT);
    expect(
      round2Call.contents[round2Call.contents.length - 2]?.parts,
    ).toHaveLength(1);
    expect(out.message).toBe(HELPER_MESSAGES.DEFAULT_EXPLANATION);

    // Tool call with whitespace-only groupId/search omits both fields; unknown functionCall is ignored
    const blankArgsResolver = vi.fn(async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    }));
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          { name: "other_tool", args: {} },
          {
            name: HELPER_GEMINI_CONFIG.TOOL_NAME,
            args: {
              entityKind: HELPER_ENTITY_KIND.GROUPS,
              groupId: "   ",
              search: "   ",
            },
          },
        ],
      })
      .mockResolvedValueOnce(
        geminiTextResp(
          '```json\n  {"kind":"EXPLANATION","message":"   "}  \n```',
        ),
      );

    const blankArgsOut = await aiHelperService.generateReply(
      {
        request: {
          message: "check",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      blankArgsResolver,
    );
    expect(blankArgsResolver).toHaveBeenCalledWith({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
    });
    expect(blankArgsOut.message).toBe(HELPER_MESSAGES.DEFAULT_EXPLANATION);
    expect(out.followUpChips).toEqual(
      HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.EXPENSES].quickChips,
    );

    // Exhaust round > MAX_TOOL_ROUNDS -> TOOL_LOOP_LIMIT_FALLBACK
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValue({
      functionCalls: [
        {
          name: HELPER_GEMINI_CONFIG.TOOL_NAME,
          args: { entityKind: HELPER_ENTITY_KIND.GROUPS },
        },
      ],
    });
    const loopOut = await aiHelperService.generateReply(
      {
        request: {
          message: "loop",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
    );
    expect(mockGenerateContent).toHaveBeenCalledTimes(
      HELPER_LIMITS.MAX_TOOL_ROUNDS + 1,
    );
    const finalConfig = (
      mockGenerateContent.mock.calls[HELPER_LIMITS.MAX_TOOL_ROUNDS]?.[0] as {
        config: { tools?: unknown; responseMimeType?: string };
      }
    ).config;
    expect(finalConfig.tools).toBeUndefined();
    expect(finalConfig.responseMimeType).toBe(
      HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON,
    );
    expect(loopOut.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(loopOut.message).toBe(HELPER_MESSAGES.TOOL_LOOP_LIMIT_FALLBACK);
  });

  it("handles plain text, malformed JSON fallback, redirect proposals, and all action policy guards", async () => {
    const req = (overrides: Partial<HelperPageSnapshotRequest> = {}) => ({
      request: {
        message: "Do thing",
        pageSnapshot: buildSnapshot(overrides),
        history: [],
      },
    });

    // Plain text explanation
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp("Plain helpful answer"),
    );
    const plain = await aiHelperService.generateReply(req(), emptyResolver);
    expect(plain.message).toBe("Plain helpful answer");

    // Malformed JSON starting with "{" returns DEFAULT_EXPLANATION instead of leaking raw JSON
    for (const raw of ["{not valid json}", "{starts only"]) {
      mockGenerateContent.mockResolvedValueOnce(geminiTextResp(raw));
      const fb = await aiHelperService.generateReply(req(), emptyResolver);
      expect(fb.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(fb.message).toBe(HELPER_MESSAGES.DEFAULT_EXPLANATION);
    }

    // Non-object JSON array, JSON null, and trailing-brace text fall back to plain explanation
    for (const raw of ["[1,2,3]", "null", "ends only}"]) {
      mockGenerateContent.mockResolvedValueOnce(geminiTextResp(raw));
      const fb = await aiHelperService.generateReply(req(), emptyResolver);
      expect(fb.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(fb.message).toBe(raw);
    }

    // Redirect proposal with explicit reason preserves activeGroupId & cycleSlug in href
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
          message: "Go to dashboard",
          redirectPageId: HELPER_PAGE_ID.DASHBOARD,
          redirectReason: "  View summary there  ",
        }),
      ),
    );
    const redir1 = await aiHelperService.generateReply(req(), emptyResolver);
    expect(redir1.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(redir1.redirectProposal?.reason).toBe("View summary there");
    expect(redir1.capabilities).toEqual(
      HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.EXPENSES].capabilities,
    );
    expect(JSON.stringify(redir1.redirectProposal)).toContain(
      `group=${GROUP_ID}`,
    );
    expect(JSON.stringify(redir1.redirectProposal)).toContain("cycle=2026-12");

    // Non-REDIRECT kind with redirectPageId does NOT become a redirect
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Just explaining",
          redirectPageId: HELPER_PAGE_ID.SETTINGS,
        }),
      ),
    );
    const notRedir = await aiHelperService.generateReply(req(), emptyResolver);
    expect(notRedir.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(notRedir.redirectProposal).toBeNull();

    // Non-ACTION kind with actionType does NOT trigger action handler
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Explaining expense",
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        }),
      ),
    );
    const notAction = await aiHelperService.generateReply(req(), emptyResolver);
    expect(notAction.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(notAction.actionProposal).toBeNull();

    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
          message: "Fallback reason text",
          redirectPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          redirectReason: "   ",
        }),
      ),
    );
    const redir2 = await aiHelperService.generateReply(req(), emptyResolver);
    expect(redir2.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(redir2.redirectProposal?.reason).toBe("Fallback reason text");

    // Admin role decline (CLOSE_BILLING_CYCLE requiresAdmin)
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Close cycle",
          actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
          payload: {},
        }),
      ),
    );
    const adminDecline = await aiHelperService.generateReply(
      req({ currentUserRole: MEMBER_ROLE.MEMBER }),
      emptyResolver,
    );
    expect(adminDecline.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(adminDecline.message).toBe(HELPER_MESSAGES.ADMIN_ROLE_DECLINE);

    // Archived group decline
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Create expense",
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          payload: {},
        }),
      ),
    );
    const archivedDecline = await aiHelperService.generateReply(
      req({ activeGroupStatus: GROUP_STATUS.ARCHIVED }),
      emptyResolver,
    );
    expect(archivedDecline.message).toBe(
      HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE,
    );

    // Locked cycle decline on EXPENSES page vs non-EXPENSES page
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Add expense",
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          payload: {},
        }),
      ),
    );
    const lockedExpenses = await aiHelperService.generateReply(
      req({ pageId: HELPER_PAGE_ID.EXPENSES, isCycleLocked: true }),
      emptyResolver,
    );
    expect(lockedExpenses.message).toBe(HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE);
    expect(lockedExpenses.followUpChips).toEqual([
      HELPER_MESSAGES.LOCKED_CHIP_ADJUST,
      HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN,
    ]);

    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Add expense",
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          payload: {},
        }),
      ),
    );
    const lockedOther = await aiHelperService.generateReply(
      req({
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        pathname: "/split-groups",
        isCycleLocked: true,
      }),
      emptyResolver,
    );
    expect(lockedOther.message).toBe(HELPER_MESSAGES.LOCKED_CYCLE_DECLINE);

    // MEMBER can propose non-admin action (CREATE_EXPENSE) -> kills requiresAdmin || MEMBER and MEMBER===true
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Member expense",
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          payload: {
            groupId: GROUP_ID,
            description: "Coffee",
            category: "Groceries",
            amountCents: 500,
          },
        }),
      ),
    );
    const memberExpense = await aiHelperService.generateReply(
      req({ currentUserRole: MEMBER_ROLE.MEMBER }),
      emptyResolver,
    );
    expect(memberExpense.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);

    // ADMIN can propose admin-only action (CLOSE_BILLING_CYCLE) without admin decline
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Close cycle",
          actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
          payload: { groupId: GROUP_ID, cycleSlug: "2026-12" },
        }),
      ),
    );
    const adminClose = await aiHelperService.generateReply(
      req({ currentUserRole: MEMBER_ROLE.ADMIN }),
      emptyResolver,
    );
    expect(adminClose.message).not.toBe(HELPER_MESSAGES.ADMIN_ROLE_DECLINE);
    expect(adminClose.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);

    // Valid ACTION_PROPOSAL with filtered previewFields
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Ready to add expense",
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          payload: {
            groupId: GROUP_ID,
            description: "Dinner",
            category: "Groceries",
            amountCents: 4500,
          },
          previewFields: [
            null,
            "not-an-object",
            { label: 99, value: "bad-label" },
            { label: "Amount", value: "$45.00" },
            { label: "Bad", value: 123 },
          ],
        }),
      ),
    );
    const validAction = await aiHelperService.generateReply(
      req(),
      emptyResolver,
    );
    expect(validAction.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(validAction.capabilities).toEqual(
      HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.EXPENSES].capabilities,
    );
    expect(validAction.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.CREATE_EXPENSE,
    );
    expect(validAction.actionPreviewFields).toEqual([
      { label: "Amount", value: "$45.00" },
    ]);

    // OFF_PAGE redirect when proposing RECORD_SETTLEMENT on EXPENSES page
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Record settlement",
          actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
          payload: {
            groupId: GROUP_ID,
            payerId: "11111111-1111-4111-8111-111111111111",
            recipientId: "33333333-3333-4333-8333-333333333333",
            amountCents: 2000,
          },
        }),
      ),
    );
    const offPage = await aiHelperService.generateReply(req(), emptyResolver);
    expect(offPage.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(offPage.redirectProposal?.targetPageId).toBe(
      HELPER_PAGE_ID.DASHBOARD,
    );

    // INVALID_PROPOSAL_DECLINE on invalid payload
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Broken payload",
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          payload: { bad: true },
        }),
      ),
    );
    const invalidProp = await aiHelperService.generateReply(
      req(),
      emptyResolver,
    );
    expect(invalidProp.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(invalidProp.message).toBe(HELPER_MESSAGES.INVALID_PROPOSAL_DECLINE);

    // DANGER_ZONE_DECLINE on non-allowlisted destructive actionType
    mockGenerateContent.mockResolvedValueOnce(
      geminiTextResp(
        JSON.stringify({
          kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
          message: "Delete account",
          actionType: "DELETE_ACCOUNT",
          payload: {},
        }),
      ),
    );
    const dangerZone = await aiHelperService.generateReply(
      req(),
      emptyResolver,
    );
    expect(dangerZone.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(dangerZone.message).toBe(HELPER_MESSAGES.DANGER_ZONE_DECLINE);
  });
});
