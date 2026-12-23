// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendHelperChatMessage } from "@/components/shell/utils/ai-helper-client";
import { generateInternalHelperTurn } from "@/components/shell/utils/ai-helper-internal";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";

const HOUSEHOLD_GROUP_ID = "11111111-1111-4111-8111-111111111111";
const BALI_GROUP_ID = "22222222-2222-4222-8222-222222222222";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: "expenses",
    pathname: "/expenses",
    activeGroupId: HOUSEHOLD_GROUP_ID,
    activeGroupName: "Household",
    activeGroupStatus: "ACTIVE",
    currentUserRole: "ADMIN",
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [],
    activeFilterSummary: null,
    groups: [
      { id: HOUSEHOLD_GROUP_ID, name: "Household", status: "ACTIVE" },
      { id: BALI_GROUP_ID, name: "Bali Trip", status: "ACTIVE" },
    ],
    expenses: [
      {
        id: EXPENSE_ID,
        groupId: HOUSEHOLD_GROUP_ID,
        description: "Team Dinner",
        amountCents: 12050,
      },
    ],
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ai-helper UI interpreter contract (user words -> API + payload + client state)", () => {
  it("converts 'i select the group, can you generate me an expense?' in All Groups state into inline group selector then POST /api/expenses payload", () => {
    const allGroupsSnapshot = makeSnapshot({
      activeGroupId: null,
      activeGroupName: null,
    });

    const step0 = generateInternalHelperTurn(
      {
        message: "i select the group, can you generate me an expense?",
        pageSnapshot: allGroupsSnapshot,
        history: [],
      },
      null,
    );
    expect(step0.status).toBe("HANDLED");
    expect(step0.result.nextSession?.action).toBe("CREATE_EXPENSE");
    expect(step0.result.nextSession?.stepIndex).toBe(-1);
    expect(step0.result.promptMeta?.inputKind).toBe("select");
    expect(step0.result.promptMeta?.options?.map((o) => o.label)).toEqual([
      "Household",
      "Bali Trip",
    ]);

    const step1 = generateInternalHelperTurn(
      { message: "Bali Trip", pageSnapshot: allGroupsSnapshot, history: [] },
      step0.result.nextSession,
    );
    expect(step1.result.nextSession?.stepIndex).toBe(0);
    expect(step1.result.nextSession?.values.groupId).toBe(BALI_GROUP_ID);

    const step2 = generateInternalHelperTurn(
      { message: "Team Dinner", pageSnapshot: allGroupsSnapshot, history: [] },
      step1.result.nextSession,
    );
    const step3 = generateInternalHelperTurn(
      { message: "120.00", pageSnapshot: allGroupsSnapshot, history: [] },
      step2.result.nextSession,
    );
    const step4 = generateInternalHelperTurn(
      { message: "Dining & Social", pageSnapshot: allGroupsSnapshot, history: [] },
      step3.result.nextSession,
    );
    const finalTurn = generateInternalHelperTurn(
      { message: "2026-12-22", pageSnapshot: allGroupsSnapshot, history: [] },
      step4.result.nextSession,
    );

    expect(finalTurn.result.reply.kind).toBe("ACTION_PROPOSAL");
    expect(finalTurn.result.reply.actionProposal?.targetMethod).toBe("POST");
    expect(finalTurn.result.reply.actionProposal?.targetEndpoint).toBe(
      "/api/expenses",
    );
    const payload = JSON.parse(
      finalTurn.result.reply.actionProposal?.payloadJson ?? "{}",
    ) as Record<string, unknown>;
    expect(payload).toMatchObject({
      groupId: BALI_GROUP_ID,
      description: "Team Dinner",
      category: "Dining & Social",
      amountCents: 12000,
      expenseDate: "2026-12-22",
    });
  });

  it("maps 403 AccessDeniedError with details.code GROUP_MEMBER_REQUIRED to Group access expired instead of raw Access denied", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "Access denied.",
          code: "ACCESS_DENIED",
          details: { code: "GROUP_MEMBER_REQUIRED" },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const result = await sendHelperChatMessage({
      request: {
        message: "Hello",
        pageSnapshot: makeSnapshot(),
        history: [],
      },
      forceLive: true,
      isOnline: () => true,
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.title).toBe("Group access expired");
  });
});
