import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { resetGeminiRouterForTests } from "@/lib/api/gemini-model-router";
import { AiServiceUnavailableError } from "@/lib/errors";
import { aiHelperService } from "@/services/ai-helper.service";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
  HELPER_GEMINI_CONFIG,
  HELPER_HTTP_METHOD,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
} from "@/types";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";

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

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function geminiTextResp(text: string): Response {
  return jsonResp({
    candidates: [
      {
        content: {
          role: "model",
          parts: [{ text }],
        },
      },
    ],
  });
}

const emptyResolver = vi.fn(async () => ({
  entityKind: HELPER_ENTITY_KIND.GROUPS,
  items: [],
}));

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  resetGeminiRouterForTests();
  process.env.GEMINI_API_KEY = "test-api-key";
  delete process.env.GEMINI_MODEL;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("aiHelperService mutation coverage", () => {
  it("validates API key, builds Gemini request with default/custom model, history roles, and global fetch fallback", async () => {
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

    process.env.GEMINI_API_KEY = "  my-key  ";
    process.env.GEMINI_MODEL = "   ";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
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

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(
      `${HELPER_GEMINI_CONFIG.API_BASE}/${encodeURIComponent(HELPER_GEMINI_CONFIG.DEFAULT_MODEL)}${HELPER_GEMINI_CONFIG.GENERATE_CONTENT_SUFFIX}`,
    );
    expect(init?.method).toBe(HELPER_HTTP_METHOD.POST);
    expect(init?.headers).toEqual({
      [HELPER_GEMINI_CONFIG.CONTENT_TYPE_HEADER]:
        HELPER_GEMINI_CONFIG.CONTENT_TYPE_JSON,
      [HELPER_GEMINI_CONFIG.API_KEY_HEADER]: "my-key",
    });

    const parsedBody = JSON.parse(String(init?.body)) as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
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
      generationConfig: { temperature: number };
    };
    expect(parsedBody.tools).toEqual([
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
    expect(parsedBody.systemInstruction.parts[0]?.text).toContain(
      pageEntry.displayName,
    );
    expect(parsedBody.systemInstruction.parts[0]?.text).toContain(
      HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_INTRO,
    );
    expect(parsedBody.contents).toEqual([
      { role: HELPER_GEMINI_CONFIG.ROLE_USER, parts: [{ text: "prev q" }] },
      { role: HELPER_GEMINI_CONFIG.ROLE_MODEL, parts: [{ text: "prev a" }] },
      {
        role: HELPER_GEMINI_CONFIG.ROLE_USER,
        parts: [{ text: "How does split work?" }],
      },
    ]);
    expect(parsedBody.generationConfig.temperature).toBe(
      HELPER_LIMITS.DEFAULT_TEMPERATURE,
    );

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
    const customModelFetcher = vi.fn<(url: string) => Promise<Response>>(
      async () => geminiTextResp("ok"),
    );
    const customOut = await aiHelperService.generateReply(
      {
        request: {
          message: "Hi",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
      customModelFetcher,
    );
    expect(customModelFetcher.mock.calls[0]?.[0]).toBe(
      `${HELPER_GEMINI_CONFIG.API_BASE}/gemini-2.5-pro${HELPER_GEMINI_CONFIG.GENERATE_CONTENT_SUFFIX}`,
    );
    expect(customOut.followUpChips).toEqual(pageEntry.quickChips);
    expect(customOut.capabilities).toEqual(pageEntry.capabilities);
  });

  it("maps fetcher rejections, non-OK HTTP, bad JSON, empty candidates/parts/text to AiServiceUnavailableError", async () => {
    const req = {
      request: {
        message: "Test",
        pageSnapshot: buildSnapshot(),
        history: [],
      },
    };

    // Error throw
    await expect(
      aiHelperService.generateReply(req, emptyResolver, async () => {
        throw new TypeError("net err");
      }),
    ).rejects.toMatchObject({ details: { cause: "TypeError" } });

    // Non-Error throw
    await expect(
      aiHelperService.generateReply(req, emptyResolver, async () => {
        throw "raw-error";
      }),
    ).rejects.toMatchObject({ details: { cause: "raw-error" } });

    // Non-OK status
    await expect(
      aiHelperService.generateReply(req, emptyResolver, async () =>
        jsonResp({ error: "rate" }, 502),
      ),
    ).rejects.toMatchObject({ details: { upstreamStatus: 502 } });

    resetGeminiRouterForTests();

    // Null response
    await expect(
      aiHelperService.generateReply(
        req,
        emptyResolver,
        async () => null as unknown as Response,
      ),
    ).rejects.toMatchObject({ details: { upstreamStatus: 0 } });

    // Invalid JSON body
    await expect(
      aiHelperService.generateReply(
        req,
        emptyResolver,
        async () => new Response("not-json", { status: 200 }),
      ),
    ).rejects.toMatchObject({ details: { cause: expect.any(String) } });

    // Empty candidates / null candidate / empty parts / non-string text / empty text
    for (const body of [
      null,
      "primitive",
      { candidates: [] },
      { candidates: [null] },
      { candidates: [{ content: { parts: [] } }] },
      { candidates: [{ content: { parts: [{ text: 123 }] } }] },
      { candidates: [{ content: { parts: [{ text: "   " }] } }] },
    ]) {
      await expect(
        aiHelperService.generateReply(req, emptyResolver, async () =>
          jsonResp(body),
        ),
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

    const seenBodies: Array<Record<string, unknown>> = [];
    let callIdx = 0;
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      seenBodies.push(
        JSON.parse(String(init?.body)) as Record<string, unknown>,
      );
      callIdx += 1;
      if (callIdx === 1) {
        return jsonResp({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: {
                      name: HELPER_GEMINI_CONFIG.TOOL_NAME,
                      args: {
                        entityKind: "INVALID_KIND",
                        groupId: `  ${GROUP_ID}  `,
                        search: "  alice  ",
                      },
                    },
                  },
                ],
              },
            },
          ],
        });
      }
      return geminiTextResp(
        '```json\n{"kind":"EXPLANATION","message":""}\n```',
      );
    });

    const out = await aiHelperService.generateReply(
      {
        request: {
          message: "Who is in group?",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      resolver,
      fetcher,
    );

    expect(resolver).toHaveBeenCalledWith({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      groupId: GROUP_ID,
      search: "alice",
    });
    const round2Contents = seenBodies[1]?.contents as Array<{
      role: string;
      parts: Array<{ functionResponse?: { response: { items: unknown[] } } }>;
    }>;
    const fnResp =
      round2Contents[round2Contents.length - 1]?.parts[0]?.functionResponse;
    expect(fnResp?.response.items).toHaveLength(HELPER_LIMITS.ENTITY_LIMIT);
    expect(round2Contents[round2Contents.length - 2]?.parts).toHaveLength(1);
    expect(out.message).toBe(HELPER_MESSAGES.DEFAULT_EXPLANATION);

    // Tool call with whitespace-only groupId/search omits both fields; unknown functionCall is ignored
    const blankArgsResolver = vi.fn(async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    }));
    let blankCall = 0;
    const blankArgsOut = await aiHelperService.generateReply(
      {
        request: {
          message: "check",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      blankArgsResolver,
      async () => {
        blankCall += 1;
        if (blankCall === 1) {
          return jsonResp({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { functionCall: { name: "other_tool", args: {} } },
                    {
                      functionCall: {
                        name: HELPER_GEMINI_CONFIG.TOOL_NAME,
                        args: {
                          entityKind: HELPER_ENTITY_KIND.GROUPS,
                          groupId: "   ",
                          search: "   ",
                        },
                      },
                    },
                  ],
                },
              },
            ],
          });
        }
        return geminiTextResp(
          '```json\n  {"kind":"EXPLANATION","message":"   "}  \n```',
        );
      },
    );
    expect(blankArgsResolver).toHaveBeenCalledWith({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
    });
    expect(blankArgsOut.message).toBe(HELPER_MESSAGES.DEFAULT_EXPLANATION);
    expect(out.followUpChips).toEqual(
      HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.EXPENSES].quickChips,
    );

    // Exhaust MAX_TOOL_ROUNDS -> TOOL_LOOP_LIMIT_FALLBACK
    const infiniteToolFetcher = vi.fn(async () =>
      jsonResp({
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    name: HELPER_GEMINI_CONFIG.TOOL_NAME,
                    args: { entityKind: HELPER_ENTITY_KIND.GROUPS },
                  },
                },
              ],
            },
          },
        ],
      }),
    );
    const loopOut = await aiHelperService.generateReply(
      {
        request: {
          message: "loop",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
      infiniteToolFetcher,
    );
    expect(infiniteToolFetcher).toHaveBeenCalledTimes(
      HELPER_LIMITS.MAX_TOOL_ROUNDS,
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
    const plain = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () => geminiTextResp("Plain helpful answer"),
    );
    expect(plain.message).toBe("Plain helpful answer");

    // Malformed JSON, JSON array, JSON null, and partial-brace text fall back to plain explanation
    for (const raw of [
      "{not valid json}",
      "[1,2,3]",
      "null",
      "{starts only",
      "ends only}",
    ]) {
      const fb = await aiHelperService.generateReply(
        req(),
        emptyResolver,
        async () => geminiTextResp(raw),
      );
      expect(fb.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(fb.message).toBe(raw);
    }

    // Redirect proposal with explicit reason preserves activeGroupId & cycleSlug in href
    const redir1 = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
            message: "Go to dashboard",
            redirectPageId: HELPER_PAGE_ID.DASHBOARD,
            redirectReason: "  View summary there  ",
          }),
        ),
    );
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
    const notRedir = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.EXPLANATION,
            message: "Just explaining",
            redirectPageId: HELPER_PAGE_ID.SETTINGS,
          }),
        ),
    );
    expect(notRedir.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(notRedir.redirectProposal).toBeNull();

    // Non-ACTION kind with actionType does NOT trigger action handler
    const notAction = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.EXPLANATION,
            message: "Explaining expense",
            actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          }),
        ),
    );
    expect(notAction.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(notAction.actionProposal).toBeNull();

    const redir2 = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
            message: "Fallback reason text",
            redirectPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
            redirectReason: "   ",
          }),
        ),
    );
    expect(redir2.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(redir2.redirectProposal?.reason).toBe("Fallback reason text");

    // Admin role decline (CLOSE_BILLING_CYCLE requiresAdmin)
    const adminDecline = await aiHelperService.generateReply(
      req({ currentUserRole: MEMBER_ROLE.MEMBER }),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
            message: "Close cycle",
            actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
            payload: {},
          }),
        ),
    );
    expect(adminDecline.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(adminDecline.message).toBe(HELPER_MESSAGES.ADMIN_ROLE_DECLINE);

    // Archived group decline
    const archivedDecline = await aiHelperService.generateReply(
      req({ activeGroupStatus: GROUP_STATUS.ARCHIVED }),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
            message: "Create expense",
            actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
            payload: {},
          }),
        ),
    );
    expect(archivedDecline.message).toBe(
      HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE,
    );

    // Locked cycle decline on EXPENSES page vs non-EXPENSES page
    const lockedExpenses = await aiHelperService.generateReply(
      req({ pageId: HELPER_PAGE_ID.EXPENSES, isCycleLocked: true }),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
            message: "Add expense",
            actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
            payload: {},
          }),
        ),
    );
    expect(lockedExpenses.message).toBe(HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE);
    expect(lockedExpenses.followUpChips).toEqual([
      HELPER_MESSAGES.LOCKED_CHIP_ADJUST,
      HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN,
    ]);

    const lockedOther = await aiHelperService.generateReply(
      req({
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        pathname: "/split-groups",
        isCycleLocked: true,
      }),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
            message: "Add expense",
            actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
            payload: {},
          }),
        ),
    );
    expect(lockedOther.message).toBe(HELPER_MESSAGES.LOCKED_CYCLE_DECLINE);

    // MEMBER can propose non-admin action (CREATE_EXPENSE) -> kills requiresAdmin || MEMBER and MEMBER===true
    const memberExpense = await aiHelperService.generateReply(
      req({ currentUserRole: MEMBER_ROLE.MEMBER }),
      emptyResolver,
      async () =>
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
    expect(memberExpense.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);

    // ADMIN can propose admin-only action (CLOSE_BILLING_CYCLE) without admin decline
    const adminClose = await aiHelperService.generateReply(
      req({ currentUserRole: MEMBER_ROLE.ADMIN }),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
            message: "Close cycle",
            actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
            payload: { groupId: GROUP_ID, cycleSlug: "2026-12" },
          }),
        ),
    );
    expect(adminClose.message).not.toBe(HELPER_MESSAGES.ADMIN_ROLE_DECLINE);
    expect(adminClose.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);

    // Valid ACTION_PROPOSAL with filtered previewFields
    const validAction = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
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
    const offPage = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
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
    expect(offPage.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(offPage.redirectProposal?.targetPageId).toBe(
      HELPER_PAGE_ID.DASHBOARD,
    );

    // INVALID_PROPOSAL_DECLINE on invalid payload
    const invalidProp = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
            message: "Broken payload",
            actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
            payload: { bad: true },
          }),
        ),
    );
    expect(invalidProp.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(invalidProp.message).toBe(HELPER_MESSAGES.INVALID_PROPOSAL_DECLINE);

    // DANGER_ZONE_DECLINE on non-allowlisted destructive actionType
    const dangerZone = await aiHelperService.generateReply(
      req(),
      emptyResolver,
      async () =>
        geminiTextResp(
          JSON.stringify({
            kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
            message: "Delete account",
            actionType: "DELETE_ACCOUNT",
            payload: {},
          }),
        ),
    );
    expect(dangerZone.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(dangerZone.message).toBe(HELPER_MESSAGES.DANGER_ZONE_DECLINE);
  });
});
