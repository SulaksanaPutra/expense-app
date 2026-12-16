import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiReportsController } from "@/controllers/ai-reports.controller";
import type { AiReportInterpretationOutput } from "@/dto/ai-reports";
import {
  AccessDeniedError,
  AiServiceUnavailableError,
  RecordNotFoundError,
  UnauthenticatedError,
  ValidationError,
} from "@/lib/errors";
import { mapDomainErrorToHttp } from "@/lib/errors/http";
import {
  AI_CHAT_ROLE,
  AI_CHAT_STATUS,
  EXPENSE_CATEGORY,
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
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
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type ReportTemplate,
  type User,
} from "@/types";

const serviceMocks = vi.hoisted(() => ({
  getUserId: vi.fn(),
  interpretBuilderPrompt: vi.fn(),
  interpretQuickChatPrompt: vi.fn(),
  getMemberByGroupAndUser: vi.fn(),
  listMembersByUser: vi.fn(),
  listMembersByGroups: vi.fn(),
  listGroupsByIds: vi.fn(),
  listUsersByIds: vi.fn(),
  runExpenseReportQuery: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: serviceMocks.getUserId,
  },
}));

vi.mock("@/services/ai-reports.service", () => ({
  aiReportsService: {
    interpretBuilderPrompt: serviceMocks.interpretBuilderPrompt,
    interpretQuickChatPrompt: serviceMocks.interpretQuickChatPrompt,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    getByGroupAndUser: serviceMocks.getMemberByGroupAndUser,
    listByUser: serviceMocks.listMembersByUser,
    listByGroups: serviceMocks.listMembersByGroups,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    runExpenseReportQuery: serviceMocks.runExpenseReportQuery,
  },
}));

vi.mock("@/lib/transform/hydration", () => ({
  hydrateMapById: async <T extends { id: string }>(ids: string[]): Promise<Map<string, T>> => {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return new Map<string, T>();
    const isGroupBatch = uniqueIds.every((id) => id.startsWith("22222222-"));
    const items = (await (isGroupBatch
      ? serviceMocks.listGroupsByIds(uniqueIds)
      : serviceMocks.listUsersByIds(uniqueIds))) as T[];
    return new Map<string, T>((items ?? []).map((item): [string, T] => [item.id, item]));
  },
}));

const USER_ID = "00000000-0000-4000-8000-000000000001";
const GROUP_ACTIVE_ID = "22222222-2222-4222-8222-222222222201";
const GROUP_OVERRIDE_ID = "22222222-2222-4222-8222-222222222202";
const GROUP_UNAUTHORIZED_ID = "22222222-2222-4222-8222-222222222299";

function makeBaseSpec(
  overrides: Partial<ReportTemplate["spec_json"]> = {},
): ReportTemplate["spec_json"] {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [REPORT_GROUP_BY.CATEGORY],
    metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
    filters: { categories: [EXPENSE_CATEGORY.GROCERIES] },
    sort: {
      field: REPORT_SORT_FIELD.SUM_AMOUNT,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    kpis: [REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.TOP_SPENDER],
    ...overrides,
  };
}

function makeGroup(id: string, name: string): Group {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, "-"),
    group_type: GROUP_TYPE.RESIDENTIAL,
    category: GROUP_CATEGORY.HOME,
    status: GROUP_STATUS.ACTIVE,
    base_currency: "USD",
    split_mode: SPLIT_MODE.EQUAL,
    operational_budget_cents: null,
    billing_cycle_anchor_day: 1,
    cycle_reset_day: 1,
    trip_auto_archive_enabled: false,
    trip_auto_archive_days: 14,
    residential_lease_prompt_enabled: false,
    zero_balance_since: null,
    lease_prompt_snoozed_until: null,
    archived_at: null,
    archived_by: null,
    invite_token: "tok",
    invite_token_version: 1,
    created_by: USER_ID,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function makeMember(
  groupId: string,
  userId = USER_ID,
  status: GroupMember["status"] = MEMBER_STATUS.ACTIVE,
): GroupMember {
  return {
    group_id: groupId,
    user_id: userId,
    role: MEMBER_ROLE.MEMBER,
    status,
    share_percentage: 50,
    share_units: 1,
    joined_at: "2026-01-01T00:00:00.000Z",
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
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function makeReadyInterpretation(
  overrides: Partial<AiReportInterpretationOutput> = {},
): AiReportInterpretationOutput {
  return {
    status: AI_CHAT_STATUS.READY,
    assistantMessage: "Built a grocery spend breakdown by category.",
    suggestedName: "Monthly Groceries",
    suggestedDescription: "Total grocery spend by category",
    spec: makeBaseSpec(),
    scopeOverride: null,
    resolvedEntities: [
      {
        entityType: REPORT_ENTITY_TYPE.GROUP,
        id: GROUP_ACTIVE_ID,
        label: "Apartment 4B",
      },
    ],
    clarificationCandidates: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("aiReportsController.createChatTurn (POST /api/ai/reports/builder)", () => {
  it("rejects unauthenticated callers with UnauthenticatedError (HTTP 401)", async () => {
    serviceMocks.getUserId.mockRejectedValueOnce(new UnauthenticatedError());

    const err = await aiReportsController
      .createChatTurn({ messages: [{ role: AI_CHAT_ROLE.USER, content: "Show groceries" }] })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(UnauthenticatedError);
    expect(mapDomainErrorToHttp(err).status).toBe(401);
  });

  it("rejects invalid payloads with ValidationError (HTTP 400) and accepts itemized metrics: []", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);

    const err = await aiReportsController
      .createChatTurn({ messages: [], anchorCycleSlug: "2026-99" })
      .catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(ValidationError);
    expect(mapDomainErrorToHttp(err).status).toBe(400);

    const groupedEmptyErr = await aiReportsController
      .createChatTurn({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Refine" }],
        currentSpec: makeBaseSpec({ groupBy: [REPORT_GROUP_BY.CATEGORY], metrics: [] }),
      })
      .catch((caught: unknown) => caught);
    expect(groupedEmptyErr).toBeInstanceOf(ValidationError);

    serviceMocks.interpretBuilderPrompt.mockResolvedValueOnce(makeReadyInterpretation());
    const itemizedRes = await aiReportsController.createChatTurn({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Refine itemized" }],
      currentSpec: makeBaseSpec({ groupBy: [], metrics: [] }),
    });
    expect(itemizedRes.data.status).toBe(AI_CHAT_STATUS.READY);
  });

  it("enforces 10-turn ephemeral history cap and returns deterministic isMock: true sample preview with zero DB hits", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.interpretBuilderPrompt.mockResolvedValueOnce(makeReadyInterpretation());

    const messages = Array.from({ length: 14 }, (_, idx) => ({
      role: idx % 2 === 0 ? AI_CHAT_ROLE.USER : AI_CHAT_ROLE.ASSISTANT,
      content: `Turn ${idx + 1}`,
    }));

    const result = await aiReportsController.createChatTurn({
      messages,
      anchorCycleSlug: "2026-12",
    });

    expect(serviceMocks.interpretBuilderPrompt).toHaveBeenCalledTimes(1);
    const passedMessages = serviceMocks.interpretBuilderPrompt.mock.calls[0][0].messages;
    expect(passedMessages).toHaveLength(REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS);
    expect(passedMessages[0].content).toBe("Turn 5");
    expect(passedMessages[9].content).toBe("Turn 14");

    expect(result.meta).toBeDefined();
    if (!result.meta) return;
    expect(result.meta.isMock).toBe(true);
    expect(result.data.status).toBe(AI_CHAT_STATUS.READY);
    expect(result.data.spec?.dataset).toBe(REPORT_DATASET.EXPENSE_REPORTS);
    expect(result.data.previewColumns.length).toBeGreaterThan(0);
    expect(result.data.previewRows.length).toBeGreaterThan(0);
    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();
  });

  it("supplies a memoized, RLS-scoped LIMIT 10 entity resolver matching full_name only and handling zero-group RecordNotFoundError", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);

    const groupIds = Array.from(
      { length: 12 },
      (_, i) => `22222222-2222-4222-8222-2222222222${String(i + 1).padStart(2, "0")}`,
    );
    const userIds = Array.from(
      { length: 12 },
      (_, i) => `33333333-3333-4333-8333-3333333333${String(i + 1).padStart(2, "0")}`,
    );

    serviceMocks.listMembersByUser.mockResolvedValue(
      groupIds.map((gid) => makeMember(gid, USER_ID)),
    );
    serviceMocks.listGroupsByIds.mockResolvedValue(
      groupIds.map((gid, i) => makeGroup(gid, `Trip Group ${i + 1}`)),
    );
    serviceMocks.listMembersByGroups.mockResolvedValue(
      userIds.map((uid) => makeMember(groupIds[0], uid)),
    );
    serviceMocks.listUsersByIds.mockResolvedValue([
      makeUser(USER_ID, "Alex Owner", "secret-email-only@example.com"),
      ...userIds.map((uid, i) => makeUser(uid, `Alex Member ${i + 1}`, `m${i + 1}@example.com`)),
    ]);

    let resolvedGroups: Array<{ id: string; name: string }> = [];
    let resolvedUsers: Array<{ id: string; name: string }> = [];
    let resolvedByEmail: Array<{ id: string; name: string }> = [];

    serviceMocks.interpretBuilderPrompt.mockImplementationOnce(async (input) => {
      resolvedGroups = await input.resolveEntities({
        entityType: REPORT_ENTITY_TYPE.GROUP,
        query: "trip",
      });
      resolvedUsers = await input.resolveEntities({
        entityType: REPORT_ENTITY_TYPE.USER,
        query: "alex",
      });
      resolvedByEmail = await input.resolveEntities({
        entityType: REPORT_ENTITY_TYPE.USER,
        query: "secret-email-only",
      });
      return makeReadyInterpretation({
        status: AI_CHAT_STATUS.CLARIFY,
        spec: null,
      });
    });

    const result = await aiReportsController.createChatTurn({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Alex trip spend" }],
    });

    expect(resolvedGroups).toHaveLength(REPORT_TEMPLATE_LIMITS.MAX_ENTITY_RESOLUTION_CANDIDATES);
    expect(resolvedUsers).toHaveLength(REPORT_TEMPLATE_LIMITS.MAX_ENTITY_RESOLUTION_CANDIDATES);
    expect(resolvedByEmail).toEqual([]);
    expect(serviceMocks.listMembersByUser).toHaveBeenCalledTimes(1);
    expect(result.data.status).toBe(AI_CHAT_STATUS.CLARIFY);
    expect(result.data.spec).toBeNull();
    expect(result.data.previewRows).toEqual([]);

    serviceMocks.listMembersByUser.mockRejectedValueOnce(new RecordNotFoundError());
    serviceMocks.listUsersByIds.mockResolvedValueOnce([
      makeUser(USER_ID, "Solo User", "solo@example.com"),
    ]);

    let zeroGroups: Array<{ id: string; name: string }> = [];
    let soloUsers: Array<{ id: string; name: string }> = [];
    serviceMocks.interpretBuilderPrompt.mockImplementationOnce(async (input) => {
      zeroGroups = await input.resolveEntities({
        entityType: REPORT_ENTITY_TYPE.GROUP,
        query: "anything",
      });
      soloUsers = await input.resolveEntities({
        entityType: REPORT_ENTITY_TYPE.USER,
        query: "solo",
      });
      return makeReadyInterpretation({ status: AI_CHAT_STATUS.CLARIFY, spec: null });
    });

    const zeroGroupResult = await aiReportsController.createChatTurn({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "My spend" }],
    });
    expect(zeroGroups).toEqual([]);
    expect(soloUsers).toEqual([{ id: USER_ID, name: "Solo User" }]);
    expect(zeroGroupResult.data.status).toBe(AI_CHAT_STATUS.CLARIFY);
  });

  it("propagates AiServiceUnavailableError (HTTP 503)", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.interpretBuilderPrompt.mockRejectedValueOnce(
      new AiServiceUnavailableError(),
    );

    const err = await aiReportsController
      .createChatTurn({ messages: [{ role: AI_CHAT_ROLE.USER, content: "Show spend" }] })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AiServiceUnavailableError);
    expect(mapDomainErrorToHttp(err).status).toBe(503);
  });
});

describe("aiReportsController.createLivePreview (POST /api/ai/reports/preview)", () => {
  it("runs read-only live query under active group, accepts itemized metrics: [], and rejects unauthorized groupId with 403", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockResolvedValue(makeMember(GROUP_ACTIVE_ID));
    serviceMocks.runExpenseReportQuery.mockResolvedValue({
      rows: [
        {
          rowKey: "Groceries",
          category: EXPENSE_CATEGORY.GROCERIES,
          sumAmountCents: 18500,
          count: 3,
        },
      ],
      totalCount: 1,
      truncated: false,
      lastSyncedAt: "2026-12-10T00:00:00.000Z",
      summary: [],
    });
    serviceMocks.listGroupsByIds.mockResolvedValue([]);
    serviceMocks.listUsersByIds.mockResolvedValue([]);

    const result = await aiReportsController.createLivePreview({
      groupId: GROUP_ACTIVE_ID,
      cycleSlug: "2026-12",
      spec: makeBaseSpec({ groupBy: [], metrics: [] }),
    });

    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_ACTIVE_ID],
        cycleSlugs: ["2026-12"],
        exportAll: false,
      }),
    );
    expect(result.meta?.isMock).toBe(false);
    expect(result.meta?.groupId).toBe(GROUP_ACTIVE_ID);
    expect(result.meta?.cycleSlug).toBe("2026-12");
    expect(result.data.rows).toHaveLength(1);

    serviceMocks.runExpenseReportQuery.mockClear();
    serviceMocks.getMemberByGroupAndUser.mockRejectedValueOnce(new RecordNotFoundError());
    const forbiddenErr = await aiReportsController
      .createLivePreview({
        groupId: GROUP_UNAUTHORIZED_ID,
        cycleSlug: "2026-12",
        spec: makeBaseSpec(),
      })
      .catch((caught: unknown) => caught);
    expect(forbiddenErr).toBeInstanceOf(AccessDeniedError);
    expect(mapDomainErrorToHttp(forbiddenErr).status).toBe(403);
    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();
  });

  it("forwards exportAll: true when export: true is provided", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockResolvedValue(makeMember(GROUP_ACTIVE_ID));
    serviceMocks.runExpenseReportQuery.mockResolvedValueOnce({
      rows: [],
      totalCount: 0,
      truncated: false,
      lastSyncedAt: "2026-12-10T00:00:00.000Z",
      summary: [],
    });
    serviceMocks.listGroupsByIds.mockResolvedValueOnce([]);
    serviceMocks.listUsersByIds.mockResolvedValueOnce([]);

    await aiReportsController.createLivePreview({
      groupId: GROUP_ACTIVE_ID,
      cycleSlug: "2026-12",
      export: true,
      spec: makeBaseSpec(),
    });

    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_ACTIVE_ID],
        cycleSlugs: ["2026-12"],
        exportAll: true,
      }),
    );
  });
});

describe("aiReportsController.quickChat (POST /api/ai/reports/quick-chat)", () => {
  it("rejects unauthorized activeGroupId with 403 before calling Gemini", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockRejectedValueOnce(new RecordNotFoundError());

    const err = await aiReportsController
      .quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Show spend" }],
        activeGroupId: GROUP_UNAUTHORIZED_ID,
      })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AccessDeniedError);
    expect(mapDomainErrorToHttp(err).status).toBe(403);
    expect(serviceMocks.interpretQuickChatPrompt).not.toHaveBeenCalled();
  });

  it("caps execution to 10 rows, honors ad-hoc scopeOverride, and returns normalized saveable spec", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockResolvedValue(makeMember(GROUP_OVERRIDE_ID));
    serviceMocks.interpretQuickChatPrompt.mockResolvedValueOnce(
      makeReadyInterpretation({
        scopeOverride: {
          groupId: GROUP_OVERRIDE_ID,
          cycleSlug: "2026-10",
        },
      }),
    );
    serviceMocks.runExpenseReportQuery.mockResolvedValueOnce({
      rows: [
        {
          rowKey: "Groceries",
          category: EXPENSE_CATEGORY.GROCERIES,
          sumAmountCents: 42000,
          count: 5,
        },
      ],
      totalCount: 15,
      truncated: true,
      lastSyncedAt: "2026-12-10T01:00:00.000Z",
      summary: [],
    });
    serviceMocks.listGroupsByIds.mockResolvedValueOnce([]);
    serviceMocks.listUsersByIds.mockResolvedValueOnce([]);

    const messages = Array.from({ length: 12 }, (_, idx) => ({
      role: idx % 2 === 0 ? AI_CHAT_ROLE.USER : AI_CHAT_ROLE.ASSISTANT,
      content: `Quick turn ${idx + 1}`,
    }));

    const result = await aiReportsController.quickChat({
      messages,
      activeGroupId: GROUP_ACTIVE_ID,
      anchorCycleSlug: "2026-12",
    });

    expect(serviceMocks.interpretQuickChatPrompt.mock.calls[0][0].messages).toHaveLength(
      REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS,
    );
    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_OVERRIDE_ID],
        cycleSlugs: ["2026-10"],
        page: 1,
        pageSize: REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
        exportAll: false,
      }),
    );

    expect(result.meta).toBeDefined();
    if (!result.meta) return;
    expect(result.meta.isMock).toBe(false);
    expect(result.meta.limit).toBe(REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS);
    expect(result.meta.truncated).toBe(true);
    expect(result.meta.totalCount).toBe(15);
    expect(result.meta.groupId).toBe(GROUP_OVERRIDE_ID);
    expect(result.meta.cycleSlug).toBe("2026-10");
    expect(result.data.scopeOverride).toEqual({
      groupId: GROUP_OVERRIDE_ID,
      cycleSlug: "2026-10",
    });
    expect(result.data.spec).not.toBeNull();
    expect("groupId" in (result.data.spec ?? {})).toBe(false);
    expect("cycleSlug" in (result.data.spec ?? {})).toBe(false);
  });

  it("propagates AiServiceUnavailableError (HTTP 503)", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.interpretQuickChatPrompt.mockRejectedValueOnce(
      new AiServiceUnavailableError(),
    );

    const err = await aiReportsController
      .quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "How much did we spend?" }],
      })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AiServiceUnavailableError);
    expect(mapDomainErrorToHttp(err).status).toBe(503);
  });
});
