import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { AiServiceUnavailableError } from "@/lib/errors";
import { aiHelperService } from "@/services/ai-helper.service";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_ENTITY_KIND,
  HELPER_HTTP_METHOD,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
} from "@/types";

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

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeGeminiTextResponse(payload: unknown): Response {
  return makeJsonResponse({
    candidates: [
      {
        content: {
          role: "model",
          parts: [{ text: JSON.stringify(payload) }],
        },
      },
    ],
  });
}

function makeGeminiToolCallResponse(args: Record<string, unknown>): Response {
  return makeJsonResponse({
    candidates: [
      {
        content: {
          role: "model",
          parts: [
            {
              functionCall: {
                name: "resolve_entities",
                args,
              },
            },
          ],
        },
      },
    ],
  });
}

describe("aiHelperService — Gemini REST client, tool loop & registry enforcement", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalGeminiModel = process.env.GEMINI_MODEL;
  const originalGeminiModels = process.env.GEMINI_MODELS;

  beforeEach(() => {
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

    process.env.GEMINI_API_KEY = "test-gemini-api-key";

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
        async () => makeJsonResponse({ error: "quota" }, 500),
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);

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
        async () => {
          throw new TypeError("network down");
        },
      ),
    ).rejects.toBeInstanceOf(AiServiceUnavailableError);
  });

  it("returns explanation, valid same-page ACTION_PROPOSAL, and off-page REDIRECT_PROPOSAL", async () => {
    const emptyResolver = async () => ({
      entityKind: HELPER_ENTITY_KIND.GROUPS,
      items: [],
    });

    const explanation = await aiHelperService.generateReply(
      {
        request: {
          message: "What can I do here?",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      emptyResolver,
      async () =>
        makeGeminiTextResponse({
          kind: HELPER_RESPONSE_KIND.EXPLANATION,
          message: "Log shared costs and track cycle totals on Expenses.",
          followUpChips: ["Add a shared expense", "Explain equal split"],
        }),
    );
    expect(explanation.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(explanation.capabilities.length).toBeGreaterThan(0);
    expect(explanation.followUpChips).toEqual([
      "Add a shared expense",
      "Explain equal split",
    ]);

    const proposal = await aiHelperService.generateReply(
      {
        request: {
          message: "Add a $45 Whole Foods groceries expense",
          pageSnapshot: buildSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES }),
          history: [],
        },
      },
      emptyResolver,
      async () =>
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
    expect(proposal.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(proposal.actionProposal?.targetMethod).toBe(HELPER_HTTP_METHOD.POST);
    expect(proposal.actionProposal?.targetEndpoint).toBe("/api/expenses");
    expect(proposal.actionPreviewFields).toHaveLength(2);

    const offPage = await aiHelperService.generateReply(
      {
        request: {
          message: "Record that I paid $20 to Sam",
          pageSnapshot: buildSnapshot({ pageId: HELPER_PAGE_ID.EXPENSES }),
          history: [],
        },
      },
      emptyResolver,
      async () =>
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
    expect(offPage.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
    expect(offPage.actionProposal).toBeNull();
    expect(offPage.redirectProposal?.targetPath).toBe(
      `/dashboard?group=${GROUP_ID}&cycle=2026-12`,
    );
  });

  it("executes resolve_entities tool loop with LIMIT 10 slicing and caps at 3 rounds", async () => {
    const fetcher = vi
      .fn()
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
      fetcher,
    );

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(resolveEntities).toHaveBeenCalledTimes(1);
    const secondBody = JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body)) as {
      contents: Array<{
        parts: Array<{ functionResponse?: { response: { items: unknown[] } } }>;
      }>;
    };
    const toolResponseItems =
      secondBody.contents[2]?.parts[0]?.functionResponse?.response.items;
    expect(toolResponseItems).toHaveLength(10);
    expect(output.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(output.actionProposal?.targetEndpoint).toBe("/api/reminders");

    const loopFetcher = vi.fn(async () =>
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
      loopFetcher,
    );

    expect(loopFetcher).toHaveBeenCalledTimes(3);
    expect(loopResolver).toHaveBeenCalledTimes(3);
    expect(capped.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(capped.actionProposal).toBeNull();
  });

  it("rotates across GEMINI_MODELS proactively and falls back on 429", async () => {
    process.env.GEMINI_MODELS = "model-fast:15,model-backup:5";
    const calledUrls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      calledUrls.push(url);
      if (calledUrls.length === 1) {
        return makeJsonResponse({ error: "rate limited" }, 429);
      }
      return makeGeminiTextResponse({
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "Recovered via fallback model.",
        followUpChips: ["Summary"],
      });
    });

    const output = await aiHelperService.generateReply(
      {
        request: {
          message: "Hello",
          pageSnapshot: buildSnapshot(),
          history: [],
        },
      },
      async () => ({ entityKind: HELPER_ENTITY_KIND.GROUPS, items: [] }),
      fetcher,
    );

    expect(calledUrls).toHaveLength(2);
    expect(calledUrls[0]).toContain("/model-fast:generateContent");
    expect(calledUrls[1]).toContain("/model-backup:generateContent");
    expect(output.message).toBe("Recovered via fallback model.");
  });
});
