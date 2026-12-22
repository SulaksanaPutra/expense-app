import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { authSession } from "@/lib/auth/session";
import { HELPER_RESPONSE_KIND } from "@/types";

const mockListByUser = vi.hoisted(() => vi.fn());
const mockGetByGroupAndUser = vi.hoisted(() => vi.fn());
const mockVerifyReceiptUploadAccess = vi.hoisted(() => vi.fn());
const mockGenerateReply = vi.hoisted(() => vi.fn());

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByUser: mockListByUser,
    getByGroupAndUser: mockGetByGroupAndUser,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    verifyReceiptUploadAccess: mockVerifyReceiptUploadAccess,
  },
}));

vi.mock("@/services/ai-helper.service", () => ({
  aiHelperService: {
    generateReply: mockGenerateReply,
  },
}));

import { aiHelperController } from "@/controllers/ai-helper.controller";

const HOUSEHOLD_GROUP_ID = "11111111-1111-4111-8111-111111111111";
const BALI_GROUP_ID = "22222222-2222-4222-8222-222222222222";
const STALE_GROUP_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const USER_ID = "55555555-5555-4555-8555-555555555555";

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

beforeEach(() => {
  mockListByUser.mockReset();
  mockGetByGroupAndUser.mockReset();
  mockVerifyReceiptUploadAccess.mockReset();
  mockGenerateReply.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ai-helper controller contract (server verification + proposal validation)", () => {
  it("recovers gracefully when activeGroupId is stale/unauthorized on aiHelperController.chat instead of failing with 403 Access denied", async () => {
    vi.spyOn(authSession, "getUserId").mockResolvedValue(USER_ID);
    mockListByUser.mockResolvedValue([]);
    mockGenerateReply.mockResolvedValue({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message: "Which split group would you like to add this expense to?",
      capabilities: [],
      followUpChips: ["Household", "Bali Trip"],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
      guidedFormHandoff: null,
    });

    const response = await aiHelperController.chat({
      message: "can you help me split a dinner bill?",
      pageSnapshot: makeSnapshot({ activeGroupId: STALE_GROUP_ID }),
      history: [],
    });

    expect(mockGenerateReply).toHaveBeenCalledTimes(1);
    const passedSnapshot = mockGenerateReply.mock.calls[0]?.[0]?.request.pageSnapshot;
    expect(passedSnapshot?.activeGroupId).toBeNull();
    expect(response.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(response.data.followUpChips).toContain("Household");
  });

  it("converts live Stage-2 AI interpreter proposal into validated POST /api/expenses target and payload", async () => {
    vi.spyOn(authSession, "getUserId").mockResolvedValue(USER_ID);
    const membershipRow = {
      id: "mem-1",
      group_id: HOUSEHOLD_GROUP_ID,
      user_id: USER_ID,
      role: "ADMIN",
      status: "ACTIVE",
      share_percentage: 50,
      share_units: 1,
      joined_at: "2026-01-01T00:00:00Z",
    };
    mockListByUser.mockResolvedValue([membershipRow]);
    mockGetByGroupAndUser.mockResolvedValue(membershipRow);
    mockVerifyReceiptUploadAccess.mockResolvedValue({
      groupStatus: "ACTIVE",
      allowAnyMemberAddExpense: true,
    });
    mockGenerateReply.mockResolvedValue({
      kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      message: "Ready to log your coffee run.",
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: "CREATE_EXPENSE",
        title: "Add shared expense",
        targetMethod: "POST",
        targetEndpoint: "/api/expenses",
        confirmLabel: "Save expense",
        payloadJson: JSON.stringify({
          groupId: HOUSEHOLD_GROUP_ID,
          description: "Blue Bottle Coffee",
          category: "Dining & Social",
          amountCents: 1850,
          expenseDate: "2026-12-22",
        }),
      },
      actionPreviewFields: [
        { label: "Description", value: "Blue Bottle Coffee" },
        { label: "Amount", value: "$18.50" },
      ],
      redirectProposal: null,
      guidedFormHandoff: null,
    });

    const response = await aiHelperController.chat({
      message: "I picked up coffee for everyone at Blue Bottle for 18.50",
      pageSnapshot: makeSnapshot(),
      history: [],
    });

    expect(response.data.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(response.data.actionProposal?.targetMethod).toBe("POST");
    expect(response.data.actionProposal?.targetEndpoint).toBe("/api/expenses");
    const parsed = JSON.parse(
      response.data.actionProposal?.payloadJson ?? "{}",
    ) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      groupId: HOUSEHOLD_GROUP_ID,
      description: "Blue Bottle Coffee",
      amountCents: 1850,
    });
  });
});
