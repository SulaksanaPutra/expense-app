import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiReportsController } from "@/controllers/ai-reports.controller";
import { aiReportsQuickController } from "@/controllers/ai-reports-quick.controller";
import type { AiReportInterpretationOutput } from "@/dto/ai-reports";
import {
  markModelCooldown,
} from "@/lib/api/gemini-model-router";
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
  AI_REPORT_LIMITS,
  AI_REPORT_STATUS_REASON,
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

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: serviceMocks.getUserId,
  },
}));

vi.mock("@/services/ai-reports-quick.service", () => ({
  aiReportsQuickService: {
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

vi.mock("@/services/users.service", () => ({
  usersService: {
    listByIds: serviceMocks.listUsersByIds,
  },
}));

const USER_ID = "00000000-0000-4000-8000-000000000001";
const GROUP_ACTIVE_ID = "22222222-2222-4222-8222-222222222201";
const GROUP_OVERRIDE_ID = "22222222-2222-4222-8222-222222222202";
const GROUP_ARCHIVED_ID = "22222222-2222-4222-8222-222222222203";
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
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.SUM_AMOUNT,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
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

function makeGroup(
  id: string,
  name: string,
  status: Group["status"] = GROUP_STATUS.ACTIVE,
  baseCurrency = "USD",
): Group {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    group_type: GROUP_TYPE.RESIDENTIAL,
    category: GROUP_CATEGORY.HOME,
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
    archived_at:
      status === GROUP_STATUS.ARCHIVED ? "2026-06-01T00:00:00.000Z" : null,
    archived_by: status === GROUP_STATUS.ARCHIVED ? USER_ID : null,
    invite_token: "token",
    invite_token_version: 1,
    created_by: USER_ID,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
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

describe("aiReportsQuickController.quickChat (POST /api/ai/reports/quick-chat)", () => {
  it("rejects unauthorized activeGroupId with 403 before calling Gemini", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockRejectedValueOnce(
      new RecordNotFoundError(),
    );

    const err = await aiReportsQuickController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Show spend" }],
        activeGroupId: GROUP_UNAUTHORIZED_ID,
      })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AccessDeniedError);
    expect(mapDomainErrorToHttp(err).status).toBe(403);
    expect(serviceMocks.interpretQuickChatPrompt).not.toHaveBeenCalled();
  });

  it("rejects inactive (FORMER_MEMBER) activeGroupId with AccessDeniedError (HTTP 403) before calling Gemini", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockResolvedValueOnce(
      makeMember(GROUP_ACTIVE_ID, USER_ID, MEMBER_STATUS.FORMER_MEMBER),
    );

    const err = await aiReportsQuickController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Show spend" }],
        activeGroupId: GROUP_ACTIVE_ID,
      })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AccessDeniedError);
    expect((err as AccessDeniedError).details?.code).toBe(
      GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
    );
    expect(mapDomainErrorToHttp(err).status).toBe(403);
    expect(serviceMocks.interpretQuickChatPrompt).not.toHaveBeenCalled();
    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();
  });

  it("rejects inactive (FORMER_MEMBER) scopeOverride.groupId with AccessDeniedError (HTTP 403) before running live query", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.getMemberByGroupAndUser
      .mockResolvedValueOnce(
        makeMember(GROUP_ACTIVE_ID, USER_ID, MEMBER_STATUS.ACTIVE),
      )
      .mockResolvedValueOnce(
        makeMember(GROUP_OVERRIDE_ID, USER_ID, MEMBER_STATUS.FORMER_MEMBER),
      );
    serviceMocks.interpretQuickChatPrompt.mockResolvedValueOnce(
      makeReadyInterpretation({
        scopeOverride: {
          groupId: GROUP_OVERRIDE_ID,
          cycleSlug: "2026-10",
        },
      }),
    );

    const err = await aiReportsQuickController.quickChat({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Show override group" }],
        activeGroupId: GROUP_ACTIVE_ID,
        anchorCycleSlug: "2026-12",
      })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AccessDeniedError);
    expect((err as AccessDeniedError).details?.code).toBe(
      GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
    );
    expect(mapDomainErrorToHttp(err).status).toBe(403);
    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();
  });

  it("caps execution to 10 rows, honors ad-hoc scopeOverride, and returns normalized saveable spec", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockResolvedValue(
      makeMember(GROUP_OVERRIDE_ID),
    );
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
    });
    serviceMocks.listUsersByIds.mockResolvedValueOnce([]);

    const messages = Array.from({ length: 12 }, (_, idx) => ({
      role: idx % 2 === 0 ? AI_CHAT_ROLE.USER : AI_CHAT_ROLE.ASSISTANT,
      content: `Quick turn ${idx + 1}`,
    }));

    const result = await aiReportsQuickController.quickChat({
      messages,
      activeGroupId: GROUP_ACTIVE_ID,
      anchorCycleSlug: "2026-12",
      groups: [
        {
          id: GROUP_ACTIVE_ID,
          name: "Apartment 4B",
          status: GROUP_STATUS.ACTIVE,
        },
        {
          id: GROUP_OVERRIDE_ID,
          name: "Tahoe Trip",
          status: GROUP_STATUS.ACTIVE,
        },
      ],
    });

    expect(
      serviceMocks.interpretQuickChatPrompt.mock.calls[0][0].messages,
    ).toHaveLength(REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS);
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

  it("uses server-fetched groupsService.listByIds and ignores spoofed request.groups in all-groups quickChat", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.listMembersByUser.mockResolvedValueOnce([
      makeMember(GROUP_ACTIVE_ID),
      makeMember(GROUP_ARCHIVED_ID),
    ]);
    serviceMocks.listGroupsByIds.mockResolvedValueOnce([
      makeGroup(GROUP_ACTIVE_ID, "Apartment 4B", GROUP_STATUS.ACTIVE, "USD"),
      makeGroup(GROUP_ARCHIVED_ID, "Old Trip", GROUP_STATUS.ARCHIVED, "EUR"),
    ]);
    serviceMocks.interpretQuickChatPrompt.mockResolvedValueOnce(
      makeReadyInterpretation({
        spec: makeBaseSpec({ groupBy: [REPORT_GROUP_BY.GROUP_ID] }),
      }),
    );
    serviceMocks.runExpenseReportQuery.mockResolvedValueOnce({
      rows: [
        {
          rowKey: `${GROUP_ACTIVE_ID}|USD`,
          groupId: GROUP_ACTIVE_ID,
          currency: "USD",
          sumAmountCents: 12000,
          count: 2,
        },
      ],
      totalCount: 1,
      truncated: false,
      lastSyncedAt: "2026-12-10T01:00:00.000Z",
    });
    serviceMocks.listUsersByIds.mockResolvedValueOnce([]);

    const result = await aiReportsQuickController.quickChat({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Compare groups" }],
      anchorCycleSlug: "2026-12",
      groups: [
        {
          id: GROUP_ACTIVE_ID,
          name: "Spoofed Apartment",
          status: GROUP_STATUS.ACTIVE,
          baseCurrency: "JPY",
        },
        {
          id: GROUP_ARCHIVED_ID,
          name: "Spoofed Active Trip",
          status: GROUP_STATUS.ACTIVE,
          baseCurrency: "EUR",
        },
      ],
    });

    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_ACTIVE_ID, GROUP_ARCHIVED_ID],
      }),
    );
    expect(result.data.entities).toEqual([
      {
        entityType: REPORT_ENTITY_TYPE.GROUP,
        id: GROUP_ACTIVE_ID,
        label: "Spoofed Apartment",
        secondaryLabel: "JPY",
        avatarUrl: null,
      },
    ]);
  });

  it("forwards DispatchContext.signal to aiReportsQuickService.interpretQuickChatPrompt", async () => {
    const controller = new AbortController();
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.interpretQuickChatPrompt.mockResolvedValueOnce(
      makeReadyInterpretation({
        status: AI_CHAT_STATUS.CLARIFY,
        spec: null,
      }),
    );

    await aiReportsQuickController.quickChat(
      { messages: [{ role: AI_CHAT_ROLE.USER, content: "Show spend" }] },
      { signal: controller.signal },
    );

    expect(serviceMocks.interpretQuickChatPrompt).toHaveBeenCalledWith(
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it("propagates AiServiceUnavailableError (HTTP 503)", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    serviceMocks.interpretQuickChatPrompt.mockRejectedValueOnce(
      new AiServiceUnavailableError(),
    );

    const err = await aiReportsQuickController.quickChat({
        messages: [
          { role: AI_CHAT_ROLE.USER, content: "How much did we spend?" },
        ],
      })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AiServiceUnavailableError);
    expect(mapDomainErrorToHttp(err).status).toBe(503);
  });
});

describe("aiReportsQuickController.status (GET /api/ai/reports/status)", () => {
  const originalGeminiApiKey = process.env.GEMINI_API_KEY;
  const originalGeminiModels = process.env.GEMINI_MODELS;

  beforeEach(() => {
  });

  afterEach(() => {
    if (originalGeminiApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiApiKey;
    }
    if (originalGeminiModels === undefined) {
      delete process.env.GEMINI_MODELS;
    } else {
      process.env.GEMINI_MODELS = originalGeminiModels;
    }
  });

  it("returns MISSING_API_KEY when GEMINI_API_KEY is absent", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    delete process.env.GEMINI_API_KEY;

    const result = await aiReportsQuickController.status();

    expect(result).toEqual({
      data: {
        liveAvailable: false,
        reason: AI_REPORT_STATUS_REASON.MISSING_API_KEY,
      },
    });
  });

  it("returns ALL_MODELS_COOLING_DOWN when every configured model is in cooldown", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODELS = "gemini-2.5-flash,gemini-2.0-flash";
    markModelCooldown("gemini-2.5-flash");
    markModelCooldown("gemini-2.0-flash");

    const result = await aiReportsQuickController.status();

    expect(result).toEqual({
      data: {
        liveAvailable: false,
        reason: AI_REPORT_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
      },
    });
  });

  it("returns OK when a model is available and rejects unauthenticated callers with HTTP 401", async () => {
    vi.resetModules();
    const routerMod = await import("@/lib/api/gemini-model-router");
    const quickMod = await import("@/controllers/ai-reports-quick.controller");
    const errorsMod = await import("@/lib/errors");
    const httpMod = await import("@/lib/errors/http");

    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODELS = "gemini-2.5-flash,gemini-2.0-flash";
    routerMod.markModelCooldown("gemini-2.5-flash");

    const okResult = await quickMod.aiReportsQuickController.status();
    expect(okResult).toEqual({
      data: {
        liveAvailable: true,
        reason: AI_REPORT_STATUS_REASON.OK,
      },
    });

    serviceMocks.getUserId.mockRejectedValueOnce(
      new errorsMod.UnauthenticatedError(),
    );
    const err = await quickMod.aiReportsQuickController
      .status()
      .catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(errorsMod.UnauthenticatedError);
    expect(httpMod.mapDomainErrorToHttp(err).status).toBe(401);
  });
});
