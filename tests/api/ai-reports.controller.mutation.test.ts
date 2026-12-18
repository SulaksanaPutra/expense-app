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
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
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
  listUsersByIdsMock,
  runExpenseReportQueryMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  interpretBuilderPromptMock: vi.fn(),
  interpretQuickChatPromptMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  listMembersByUserMock: vi.fn(),
  listMembersByGroupsMock: vi.fn(),
  listUsersByIdsMock: vi.fn(),
  runExpenseReportQueryMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/ai-reports.service", () => ({
  aiReportsService: {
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
    sort: {
      field: REPORT_SORT_FIELD.SUM_AMOUNT,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    kpis: [REPORT_KPI_KEY.TOTAL_SPEND],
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

describe("aiReportsController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue(makeMember(GROUP_A));
    listMembersByUserMock.mockResolvedValue([makeMember(GROUP_A)]);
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
      summary: [],
    });
  });

  it("createChatTurn() validates schema refinements, regex anchors, and slices messages to MAX_CHAT_TURNS", async () => {
    const baseSpec = makeSpec();
    const badInputs: unknown[] = [
      { messages: [] },
      { messages: [{ role: AI_CHAT_ROLE.USER, content: "   " }] },
      {
        messages: [
          {
            role: AI_CHAT_ROLE.USER,
            content: "x".repeat(AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH + 1),
          },
        ],
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "hi" }],
        anchorCycleSlug: "2026-00",
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "hi" }],
        anchorCycleSlug: "12026-01",
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "hi" }],
        currentSpec: {
          ...baseSpec,
          groupBy: [REPORT_GROUP_BY.CATEGORY, REPORT_GROUP_BY.CATEGORY],
        },
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "hi" }],
        currentSpec: {
          ...baseSpec,
          metrics: [REPORT_METRIC.COUNT, REPORT_METRIC.COUNT],
        },
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "hi" }],
        currentSpec: {
          ...baseSpec,
          kpis: [REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.TOTAL_SPEND],
        },
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "hi" }],
        currentSpec: {
          ...baseSpec,
          groupBy: [REPORT_GROUP_BY.CATEGORY],
          metrics: [],
        },
      },
      {
        messages: [{ role: AI_CHAT_ROLE.USER, content: "hi" }],
        currentSpec: {
          ...baseSpec,
          filters: { categories: [""] },
        },
      },
    ];

    for (const bad of badInputs) {
      await expect(aiReportsController.createChatTurn(bad)).rejects.toThrow(
        ValidationError,
      );
    }

    // Message slicing + entity resolver deduplication, filtering, and memoization
    const manyMessages = Array.from(
      { length: REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS + 2 },
      (_, i) => ({
        role: i % 2 === 0 ? AI_CHAT_ROLE.USER : AI_CHAT_ROLE.ASSISTANT,
        content: `Turn ${i}`,
      }),
    );

    interpretBuilderPromptMock.mockImplementationOnce(
      async (args: {
        messages: Array<{ content: string }>;
        resolveEntities: (q: {
          entityType: string;
          query: string;
        }) => Promise<Array<{ id: string; name: string }>>;
      }) => {
        expect(args.messages).toHaveLength(
          REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS,
        );
        expect(args.messages[0]?.content).toBe("Turn 2");

        // Group lookup: filters unauthorized, deduplicates, supports empty & trimmed query, memoizes listByUser
        const allGroups = await args.resolveEntities({
          entityType: REPORT_ENTITY_TYPE.GROUP,
          query: "   ",
        });
        expect(allGroups).toEqual([{ id: GROUP_A, name: "Bali Villa" }]);

        const filteredGroups = await args.resolveEntities({
          entityType: REPORT_ENTITY_TYPE.GROUP,
          query: "  villa ",
        });
        expect(filteredGroups).toEqual([{ id: GROUP_A, name: "Bali Villa" }]);

        // User lookup: supports empty & filtered query, memoizes listByGroups/listByIds
        const allUsers = await args.resolveEntities({
          entityType: REPORT_ENTITY_TYPE.USER,
          query: "",
        });
        expect(allUsers.map((u) => u.name)).toEqual([
          "Alex Putra",
          "Budi Santoso",
        ]);

        const filteredUsers = await args.resolveEntities({
          entityType: REPORT_ENTITY_TYPE.USER,
          query: "  budi ",
        });
        expect(filteredUsers).toEqual([
          { id: CO_USER_ID, name: "Budi Santoso" },
        ]);

        expect(listMembersByUserMock).toHaveBeenCalledTimes(1);
        expect(listMembersByGroupsMock).toHaveBeenCalledTimes(1);

        return {
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Built report",
          suggestedName: "Monthly Spend",
          suggestedDescription: "By category",
          spec: baseSpec,
          resolvedEntities: [],
          clarificationCandidates: [],
        };
      },
    );

    const readyRes = await aiReportsController.createChatTurn({
      messages: manyMessages,
      groups: [
        { id: GROUP_A, name: "Bali Villa", status: GROUP_STATUS.ACTIVE },
        { id: GROUP_A, name: "Bali Villa Dup", status: GROUP_STATUS.ACTIVE },
        {
          id: UNAUTHORIZED_GROUP,
          name: "Secret",
          status: GROUP_STATUS.ACTIVE,
        },
      ],
    });
    expect(readyRes.data.status).toBe(AI_CHAT_STATUS.READY);
    expect(readyRes.data.spec).not.toBeNull();
    expect(readyRes.meta?.isMock).toBe(true);
    expect(readyRes.meta?.totalCount).toBe(readyRes.data.previewRows.length);
    expect(readyRes.meta?.limit).toBe(readyRes.data.previewRows.length);
    expect(readyRes.meta?.lastSyncedAt).toBeNull();
  });

  it("createChatTurn() handles empty memberships in entity resolver and non-READY status", async () => {
    listMembersByUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    listUsersByIdsMock.mockResolvedValueOnce([
      makeUser(USER_ID, "Alex Putra", "alex@example.com"),
    ]);

    interpretBuilderPromptMock.mockImplementationOnce(
      async (args: {
        resolveEntities: (q: {
          entityType: string;
          query: string;
        }) => Promise<Array<{ id: string; name: string }>>;
      }) => {
        const users = await args.resolveEntities({
          entityType: REPORT_ENTITY_TYPE.USER,
          query: "alex",
        });
        expect(users).toEqual([{ id: USER_ID, name: "Alex Putra" }]);
        expect(listMembersByGroupsMock).not.toHaveBeenCalled();

        return {
          status: AI_CHAT_STATUS.CLARIFY,
          assistantMessage: "Which group?",
          suggestedName: null,
          suggestedDescription: null,
          spec: null,
          resolvedEntities: [],
          clarificationCandidates: [],
        };
      },
    );

    const res = await aiReportsController.createChatTurn({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Show spend" }],
    });
    expect(res.data.spec).toBeNull();
    expect(res.data.previewRows).toEqual([]);
    expect(res.meta).toEqual({
      isMock: true,
      truncated: false,
      totalCount: 0,
      limit: 0,
      lastSyncedAt: null,
    });
  });

  it("createLivePreview() maps RecordNotFoundError to AccessDeniedError, rethrows other errors, and validates inputs", async () => {
    const spec = makeSpec({ groupBy: [], metrics: [] });

    for (const bad of [
      { spec, page: 0 },
      { spec, pageSize: 0 },
      { spec, pageSize: REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE + 1 },
      { spec, cycleSlug: "2026-13" },
      {
        spec: {
          ...spec,
          groupBy: [REPORT_GROUP_BY.CATEGORY, REPORT_GROUP_BY.CATEGORY],
          metrics: [REPORT_METRIC.COUNT],
        },
      },
      {
        spec: {
          ...spec,
          groupBy: [REPORT_GROUP_BY.CATEGORY],
          metrics: [],
        },
      },
    ]) {
      await expect(aiReportsController.createLivePreview(bad)).rejects.toThrow(
        ValidationError,
      );
    }

    getByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(
      aiReportsController.createLivePreview({ groupId: GROUP_A, spec }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED },
    });

    getByGroupAndUserMock.mockRejectedValueOnce(new Error("db offline"));
    await expect(
      aiReportsController.createLivePreview({ groupId: GROUP_A, spec }),
    ).rejects.toThrow("db offline");

    // Success with clientGroups (both with and without baseCurrency) and export: true
    getByGroupAndUserMock.mockResolvedValue(makeMember(GROUP_A));
    const okRes = await aiReportsController.createLivePreview({
      groupId: GROUP_A,
      cycleSlug: "2026-12",
      page: "1",
      pageSize: "10",
      export: true,
      spec,
      groups: [
        {
          id: GROUP_A,
          name: "Bali Villa",
          status: GROUP_STATUS.ACTIVE,
          baseCurrency: "IDR",
        },
        { id: GROUP_B, name: "No Currency", status: GROUP_STATUS.ACTIVE },
      ],
    });
    expect(okRes.data.rows).toEqual([]);
  });

  it("quickChat() enforces activeGroupId and scopeOverride.groupId guards, slices messages, and builds meta accurately", async () => {
    // Reject invalid activeGroupId error mapping
    getByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(
      aiReportsController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Spend?" }],
        activeGroupId: GROUP_A,
      }),
    ).rejects.toThrow(AccessDeniedError);

    getByGroupAndUserMock.mockRejectedValueOnce(new Error("unexpected"));
    await expect(
      aiReportsController.quickChat({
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
      aiReportsController.quickChat({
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
      aiReportsController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Check Group B" }],
        activeGroupId: GROUP_A,
        anchorCycleSlug: "2026-12",
      }),
    ).rejects.toThrow("override db fail");

    // READY with scopeOverride.cycleSlug and no groupId -> meta omits groupId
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
    const readyNoGroup = await aiReportsController.quickChat({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "All spend" }],
      anchorCycleSlug: "2026-12",
    });
    expect(readyNoGroup.meta?.isMock).toBe(false);
    expect(readyNoGroup.meta?.cycleSlug).toBe("2026-10");
    expect(readyNoGroup.meta?.limit).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
    );
    expect(readyNoGroup.meta).not.toHaveProperty("groupId");

    // Non-READY with activeGroupId -> meta includes groupId and empty arrays
    getByGroupAndUserMock.mockResolvedValueOnce(makeMember(GROUP_A));
    interpretQuickChatPromptMock.mockResolvedValueOnce({
      status: AI_CHAT_STATUS.CLARIFY,
      assistantMessage: "Clarify please",
      suggestedName: null,
      suggestedDescription: null,
      spec: null,
      scopeOverride: null,
      resolvedEntities: [],
      clarificationCandidates: [],
    });
    const clarifyRes = await aiReportsController.quickChat({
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
