import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  RecordNotFoundError,
  ValidationError,
} from "@/lib/errors";
import {
  AI_CHAT_ROLE,
  AI_CHAT_STATUS,
  AI_REPORT_LIMITS,
  EXPENSE_CATEGORY,
  GROUP_CATEGORY,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type ReportTemplate,
  type User,
} from "@/types";

const {
  getUserIdMock,
  interpretBuilderPromptMock,
  interpretQuickChatPromptMock,
  getByGroupAndUserMock,
  listMembersByUserMock,
  listMembersByGroupsMock,
  listGroupsByIdsMock,
  listUsersByIdsMock,
  runExpenseReportQueryMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  interpretBuilderPromptMock: vi.fn(),
  interpretQuickChatPromptMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  listMembersByUserMock: vi.fn(),
  listMembersByGroupsMock: vi.fn(),
  listGroupsByIdsMock: vi.fn(),
  listUsersByIdsMock: vi.fn(),
  runExpenseReportQueryMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/ai-reports-quick.service", () => ({
  aiReportsQuickService: {
    interpretBuilderPrompt: interpretBuilderPromptMock,
    interpretQuickChatPrompt: interpretQuickChatPromptMock,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    getByGroupAndUser: getByGroupAndUserMock,
    listByUser: listMembersByUserMock,
    listByGroups: listMembersByGroupsMock,
  },
}));

vi.mock("@/services/users.service", () => ({
  usersService: { listByIds: listUsersByIdsMock },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: { runExpenseReportQuery: runExpenseReportQueryMock },
}));

import { aiReportsController } from "@/controllers/ai-reports.controller";
import { aiReportsQuickController } from "@/controllers/ai-reports-quick.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CO_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_A = "33333333-3333-4333-8333-333333333331";
const GROUP_B = "33333333-3333-4333-8333-333333333332";
const UNAUTHORIZED_GROUP = "33333333-3333-4333-8333-333333333399";
const TS = "2026-12-01T00:00:00.000Z";

function makeSpec(
  overrides: Partial<ReportTemplate["spec_json"]> = {},
): ReportTemplate["spec_json"] {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [REPORT_GROUP_BY.CATEGORY],
    metrics: [REPORT_METRIC.SUM_AMOUNT],
    filters: {
      categories: [EXPENSE_CATEGORY.GROCERIES],
      splitMethods: [SPLIT_METHOD.EQUAL],
      isLocked: false,
      search: "milk",
    },
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.SUM_AMOUNT,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
  };
}

function makeMember(groupId: string, userId = USER_ID): GroupMember {
  return {
    group_id: groupId,
    user_id: userId,
    role: MEMBER_ROLE.MEMBER,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: 50,
    share_units: 1,
    joined_at: TS,
  };
}

function makeUser(id: string, fullName: string, email: string): User {
  return {
    id,
    full_name: fullName,
    email,
    phone_number: null,
    phone_verified: false,
    timezone: "UTC",
    base_currency: "USD",
    display_currency: "USD",
    personal_share_cap_cents: null,
    is_guest: false,
    guest_created_by: null,
    created_at: TS,
    updated_at: TS,
  };
}

function makeGroup(
  id: string,
  name: string,
  baseCurrency = "USD",
  status: Group["status"] = GROUP_STATUS.ACTIVE,
): Group {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, "-"),
    group_type: GROUP_TYPE.TRIP,
    category: GROUP_CATEGORY.TRIP,
    status,
    base_currency: baseCurrency,
    split_mode: SPLIT_MODE.EQUAL,
    operational_budget_cents: null,
    billing_cycle_anchor_day: 1,
    cycle_reset_day: 1,
    trip_auto_archive_enabled: false,
    trip_auto_archive_days: 30,
    residential_lease_prompt_enabled: false,
    zero_balance_since: null,
    lease_prompt_snoozed_until: null,
    archived_at: null,
    archived_by: null,
    invite_token: "invite-token",
    invite_token_version: 1,
    created_by: USER_ID,
    created_at: TS,
    updated_at: TS,
  };
}

describe("aiReportsQuickController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue(makeMember(GROUP_A));
    listMembersByUserMock.mockResolvedValue([
      makeMember(GROUP_A),
      makeMember(GROUP_B),
    ]);
    listMembersByGroupsMock.mockResolvedValue([
      makeMember(GROUP_A, USER_ID),
      makeMember(GROUP_A, CO_USER_ID),
    ]);
    listUsersByIdsMock.mockResolvedValue([
      makeUser(USER_ID, "Alex Putra", "alex@example.com"),
      makeUser(CO_USER_ID, "Budi Santoso", "budi@example.com"),
    ]);
    runExpenseReportQueryMock.mockResolvedValue({
      rows: [],
      totalCount: 0,
      truncated: false,
      kpis: {
        totalSpendCents: 0,
        topSpenderUserId: null,
        topSpenderCents: 0,
        lockedCount: 0,
        totalExpenseCount: 0,
      },
      lastSyncedAt: TS,
    });
  });

  it("quickChat() validates inputs, enforces activeGroupId and scopeOverride.groupId guards, and builds meta accurately", async () => {
    for (const bad of [
      { messages: [{ role: AI_CHAT_ROLE.USER, content: "   " }] },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "ok" }],
        anchorCycleSlug: "12026-01",
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "ok" }],
        anchorCycleSlug: "2026-01x",
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "ok" }],
        anchorCycleSlug: "2026-00",
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "ok" }],
        groups: [{ id: GROUP_A, name: "   ", status: GROUP_STATUS.ACTIVE }],
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "ok" }],
        groups: [
          {
            id: GROUP_A,
            name: "Ok",
            status: GROUP_STATUS.ACTIVE,
            baseCurrency: "   ",
          },
        ],
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "ok" }],
        groups: [
          {
            id: GROUP_A,
            name: "Ok",
            status: GROUP_STATUS.ACTIVE,
            baseCurrency: "A".repeat(11),
          },
        ],
      },
    ]) {
      await expect(aiReportsQuickController.quickChat(bad)).rejects.toThrow(
        ValidationError,
      );
    }

    // Reject invalid activeGroupId error mapping with GROUP_MEMBER_REQUIRED detail code
    getByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(
      aiReportsQuickController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Spend?" }],
        activeGroupId: GROUP_A,
      }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED },
    });

    getByGroupAndUserMock.mockRejectedValueOnce(new Error("unexpected"));
    await expect(
      aiReportsQuickController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Spend?" }],
        activeGroupId: GROUP_A,
      }),
    ).rejects.toThrow("unexpected");

    // scopeOverride.groupId different from activeGroupId -> RecordNotFoundError mapped to AccessDeniedError
    getByGroupAndUserMock
      .mockResolvedValueOnce(makeMember(GROUP_A))
      .mockRejectedValueOnce(new RecordNotFoundError());
    interpretQuickChatPromptMock.mockResolvedValueOnce({
      status: AI_CHAT_STATUS.READY,
      assistantMessage: "Overriding group",
      suggestedName: "Report",
      suggestedDescription: null,
      spec: makeSpec(),
      scopeOverride: { groupId: GROUP_B, cycleSlug: "2026-11" },
      resolvedEntities: [],
      clarificationCandidates: [],
    });
    await expect(
      aiReportsQuickController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Check Group B" }],
        activeGroupId: GROUP_A,
        anchorCycleSlug: "2026-12",
      }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED },
    });

    // scopeOverride.groupId rethrows non-RecordNotFoundError
    getByGroupAndUserMock
      .mockResolvedValueOnce(makeMember(GROUP_A))
      .mockRejectedValueOnce(new Error("override db fail"));
    interpretQuickChatPromptMock.mockResolvedValueOnce({
      status: AI_CHAT_STATUS.READY,
      assistantMessage: "Overriding group",
      suggestedName: "Report",
      suggestedDescription: null,
      spec: makeSpec(),
      scopeOverride: { groupId: GROUP_B, cycleSlug: null },
      resolvedEntities: [],
      clarificationCandidates: [],
    });
    await expect(
      aiReportsQuickController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Check Group B" }],
        activeGroupId: GROUP_A,
        anchorCycleSlug: "2026-12",
      }),
    ).rejects.toThrow("override db fail");

    // READY with same groupId (no extra override membership check) and valid baseCurrency
    getByGroupAndUserMock.mockClear();
    getByGroupAndUserMock.mockResolvedValue(makeMember(GROUP_A));
    interpretQuickChatPromptMock.mockResolvedValueOnce({
      status: AI_CHAT_STATUS.READY,
      assistantMessage: "Same group",
      suggestedName: "Same",
      suggestedDescription: null,
      spec: makeSpec(),
      scopeOverride: { groupId: GROUP_A, cycleSlug: null },
      resolvedEntities: [],
      clarificationCandidates: [],
    });
    const sameGroupRes = await aiReportsQuickController.quickChat({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Same group spend" }],
      activeGroupId: GROUP_A,
      anchorCycleSlug: "2026-12",
      groups: [
        {
          id: GROUP_A,
          name: "Bali Villa",
          status: GROUP_STATUS.ACTIVE,
          baseCurrency: "USD",
        },
      ],
    });
    expect(interpretQuickChatPromptMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeGroupId: GROUP_A,
        anchorCycleSlug: "2026-12",
      }),
    );
    expect(sameGroupRes.meta?.groupId).toBe(GROUP_A);
    expect(sameGroupRes.meta?.cycleSlug).toBe("2026-12");
    expect(sameGroupRes.meta?.truncated).toBe(false);
    // Called once for activeGroupId guard + once inside executeLiveReportQuery (not a 3rd time for override)
    expect(getByGroupAndUserMock).toHaveBeenCalledTimes(2);

    // READY with scopeOverride.cycleSlug and no groupId -> meta omits groupId, activeGroupId passed as null
    interpretQuickChatPromptMock.mockResolvedValueOnce({
      status: AI_CHAT_STATUS.READY,
      assistantMessage: "All groups",
      suggestedName: "All",
      suggestedDescription: null,
      spec: makeSpec(),
      scopeOverride: { groupId: null, cycleSlug: "2026-10" },
      resolvedEntities: [],
      clarificationCandidates: [],
    });
    const readyNoGroup = await aiReportsQuickController.quickChat({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "All spend" }],
      anchorCycleSlug: "2026-12",
    });
    expect(interpretQuickChatPromptMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeGroupId: null,
        anchorCycleSlug: "2026-12",
      }),
    );
    expect(readyNoGroup.meta?.isMock).toBe(false);
    expect(readyNoGroup.meta?.truncated).toBe(false);
    expect(readyNoGroup.meta?.cycleSlug).toBe("2026-10");
    expect(readyNoGroup.meta?.limit).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
    );
    expect(readyNoGroup.meta).not.toHaveProperty("groupId");

    // Non-READY with non-null spec and activeGroupId -> returns CLARIFY, not READY
    getByGroupAndUserMock.mockResolvedValueOnce(makeMember(GROUP_A));
    interpretQuickChatPromptMock.mockResolvedValueOnce({
      status: AI_CHAT_STATUS.CLARIFY,
      assistantMessage: "Clarify please",
      suggestedName: null,
      suggestedDescription: null,
      spec: makeSpec(),
      scopeOverride: null,
      resolvedEntities: [],
      clarificationCandidates: [],
    });
    const clarifyRes = await aiReportsQuickController.quickChat({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Something vague" }],
      activeGroupId: GROUP_A,
      anchorCycleSlug: "2026-12",
    });
    expect(clarifyRes.data.spec).toBeNull();
    expect(clarifyRes.data.rows).toEqual([]);
    expect(clarifyRes.meta).toEqual({
      isMock: false,
      truncated: false,
      totalCount: 0,
      limit: REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
      groupId: GROUP_A,
      cycleSlug: "2026-12",
      lastSyncedAt: null,
    });
  });
});
