import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportsController } from "@/controllers/reports.controller";
import {
  AccessDeniedError,
  RecordNotFoundError,
  UnauthenticatedError,
  ValidationError,
} from "@/lib/errors";
import { mapDomainErrorToHttp } from "@/lib/errors/http";
import {
  EXPENSE_CATEGORY,
  MEMBER_ROLE,
  MEMBER_STATUS,
  REPORT_DATASET,
  REPORT_ENTITY_FALLBACK,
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

const serviceMocks = vi.hoisted(() => ({
  getUserId: vi.fn(),
  getClient: vi.fn(),
  getAdminClient: vi.fn(),
  getMemberByGroupAndUser: vi.fn(),
  listMembersByUser: vi.fn(),
  listUsersByIds: vi.fn(),
  processBatchAtomic: vi.fn(),
  runExpenseReportQuery: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: serviceMocks.getUserId,
    getClient: serviceMocks.getClient,
    getAdminClient: serviceMocks.getAdminClient,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    getByGroupAndUser: serviceMocks.getMemberByGroupAndUser,
    listByUser: serviceMocks.listMembersByUser,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    runExpenseReportQuery: serviceMocks.runExpenseReportQuery,
    processReportOutboxBatchAtomic: serviceMocks.processBatchAtomic,
  },
}));

vi.mock("@/services/users.service", () => ({
  usersService: {
    listByIds: serviceMocks.listUsersByIds,
  },
}));

vi.mock("@/lib/transform/hydration", () => ({
  hydrateMapById: async <T extends { id: string }>(
    ids: string[],
    fetcher: (batchIds: string[]) => Promise<T[]>,
  ): Promise<Map<string, T>> => {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return new Map<string, T>();
    const items = await fetcher(uniqueIds);
    return new Map<string, T>(
      (items ?? []).map((item): [string, T] => [item.id, item]),
    );
  },
}));

const USER_ID = "00000000-0000-4000-8000-000000000001";
const USER_OTHER_ID = "00000000-0000-4000-8000-000000000002";
const USER_MISSING_ID = "00000000-0000-4000-8000-000000000099";
const GROUP_ACTIVE_ID = "22222222-2222-4222-8222-222222222201";
const GROUP_SECOND_ID = "22222222-2222-4222-8222-222222222202";
const GROUP_FORMER_ID = "22222222-2222-4222-8222-222222222203";
const GROUP_UNAUTHORIZED_ID = "22222222-2222-4222-8222-222222222299";

function makeBaseSpec(
  overrides: Partial<ReportTemplate["spec_json"]> = {},
): ReportTemplate["spec_json"] {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
    filters: {},
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    kpis: [
      REPORT_KPI_KEY.TOTAL_SPEND,
      REPORT_KPI_KEY.TOP_SPENDER,
      REPORT_KPI_KEY.LOCK_COVERAGE,
    ],
    ...overrides,
  };
}

function makeMember(
  groupId: string,
  status: GroupMember["status"],
): GroupMember {
  return {
    group_id: groupId,
    user_id: USER_ID,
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

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.processBatchAtomic.mockResolvedValue({
    claimedCount: 0,
    processedCount: 0,
    failedCount: 0,
    upsertedCount: 0,
    deletedCount: 0,
    lockedCount: 0,
    lastSyncedAt: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reportsController.preview (POST /api/reports/preview)", () => {
  it("rejects unauthenticated requests with UnauthenticatedError (HTTP 401)", async () => {
    serviceMocks.getUserId.mockRejectedValueOnce(new UnauthenticatedError());

    const err = await reportsController
      .preview({ spec: makeBaseSpec(), anchorCycleSlug: "2026-02" })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(UnauthenticatedError);
    expect(mapDomainErrorToHttp(err).status).toBe(401);
  });

  it("rejects invalid payloads with ValidationError (HTTP 400)", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);

    const err = await reportsController
      .preview({
        anchorCycleSlug: "2026-99",
        spec: makeBaseSpec({
          groupBy: [
            REPORT_GROUP_BY.GROUP_ID,
            REPORT_GROUP_BY.PAID_BY,
            REPORT_GROUP_BY.CATEGORY,
            REPORT_GROUP_BY.CYCLE_SLUG,
          ],
        }),
      })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(ValidationError);
    expect(mapDomainErrorToHttp(err).status).toBe(400);
  });

  it("returns deterministic mock execution response with meta.isMock === true, LOCK_COVERAGE totalCount, and zero DB calls", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);

    const response = await reportsController.preview({
      anchorCycleSlug: "2026-02",
      spec: makeBaseSpec({
        timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
        groupBy: [REPORT_GROUP_BY.PAID_BY, REPORT_GROUP_BY.CATEGORY],
      }),
    });

    expect(response.meta?.isMock).toBe(true);
    expect(response.meta?.cycleSlug).toBe("2026-02");
    expect(response.meta?.lastSyncedAt).toBeNull();
    expect(response.data.dataset).toBe(REPORT_DATASET.EXPENSE_REPORTS);
    expect(response.data.rows.length).toBeGreaterThan(0);
    const lockKpi = response.data.summary.find(
      (s) => s.kpiKey === REPORT_KPI_KEY.LOCK_COVERAGE,
    );
    expect(lockKpi?.totalCount).toBe(6);
    expect(serviceMocks.getClient).not.toHaveBeenCalled();
    expect(serviceMocks.getAdminClient).not.toHaveBeenCalled();
  });

  it("allows itemized metrics: [] in preview and rejects grouped metrics: []", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);

    const itemizedResponse = await reportsController.preview({
      anchorCycleSlug: "2026-02",
      spec: makeBaseSpec({ groupBy: [], metrics: [] }),
    });
    expect(itemizedResponse.meta?.isMock).toBe(true);
    expect(itemizedResponse.data.rows.length).toBeGreaterThan(0);

    const groupedErr = await reportsController
      .preview({
        anchorCycleSlug: "2026-02",
        spec: makeBaseSpec({
          groupBy: [REPORT_GROUP_BY.CATEGORY],
          metrics: [],
        }),
      })
      .catch((caught: unknown) => caught);
    expect(groupedErr).toBeInstanceOf(ValidationError);
    expect(mapDomainErrorToHttp(groupedErr).status).toBe(400);
  });

  it("hydrates paidByIds entities in sample preview even when 0 sample rows match", async () => {
    serviceMocks.getUserId.mockResolvedValueOnce(USER_ID);

    const response = await reportsController.preview({
      anchorCycleSlug: "2026-02",
      spec: makeBaseSpec({
        filters: {
          paidByIds: [USER_OTHER_ID],
          search: "nonexistent-sample-description-xyz",
        },
      }),
    });

    expect(response.data.rows).toEqual([]);
    expect(response.data.entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: REPORT_ENTITY_TYPE.USER,
          id: USER_OTHER_ID,
        }),
      ]),
    );
  });
});

describe("reportsController.executeUnsaved (POST /api/reports/execute)", () => {
  it("rejects unauthenticated requests with UnauthenticatedError (HTTP 401)", async () => {
    serviceMocks.getUserId.mockRejectedValueOnce(new UnauthenticatedError());

    const err = await reportsController
      .executeUnsaved({ spec: makeBaseSpec(), cycleSlug: "2026-02" })
      .catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(UnauthenticatedError);
    expect(mapDomainErrorToHttp(err).status).toBe(401);
  });

  it("validates explicit groupIds against listMembersByUser, drops server-side GROUP hydration, and hydrates USER entities with fallback labels", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.listMembersByUser.mockResolvedValue([
      makeMember(GROUP_ACTIVE_ID, MEMBER_STATUS.ACTIVE),
      makeMember(GROUP_SECOND_ID, MEMBER_STATUS.ACTIVE),
    ]);
    serviceMocks.listUsersByIds.mockResolvedValue([
      makeUser(USER_ID, "Jordan Lee", "jordan@example.com"),
    ]);
    serviceMocks.runExpenseReportQuery.mockResolvedValue({
      rows: [
        {
          expense_id: "e-1",
          group_id: GROUP_ACTIVE_ID,
          paid_by: USER_ID,
          category: EXPENSE_CATEGORY.DINING_SOCIAL,
          cycle_slug: "2026-02",
          expense_date: "2026-02-10",
          description: "Ramen",
          split_method: SPLIT_METHOD.EQUAL,
          is_locked: true,
          currency: "USD",
          amount_cents: 4500,
        },
        {
          expense_id: "e-2",
          group_id: GROUP_SECOND_ID,
          paid_by: USER_MISSING_ID,
          category: EXPENSE_CATEGORY.DINING_SOCIAL,
          cycle_slug: "2026-02",
          expense_date: "2026-02-11",
          description: "Coffee",
          split_method: SPLIT_METHOD.EQUAL,
          is_locked: false,
          currency: "USD",
          amount_cents: 1200,
        },
      ],
      totalCount: 2,
      truncated: false,
      lastSyncedAt: "2026-02-12T00:00:00.000Z",
      summary: [
        {
          kpiKey: REPORT_KPI_KEY.TOP_SPENDER,
          currency: "USD",
          amountCents: 4500,
          count: 1,
          lockedCount: null,
          totalCount: null,
          percentage: null,
          entityId: USER_ID,
          otherCurrencyCount: 0,
        },
        {
          kpiKey: REPORT_KPI_KEY.LOCK_COVERAGE,
          currency: null,
          amountCents: null,
          count: 1,
          lockedCount: 1,
          totalCount: 2,
          percentage: 50,
          entityId: null,
          otherCurrencyCount: null,
        },
      ],
    });

    const response = await reportsController.executeUnsaved({
      groupIds: [GROUP_ACTIVE_ID, GROUP_SECOND_ID, GROUP_ACTIVE_ID],
      cycleSlug: "2026-02",
      page: 1,
      pageSize: 25,
      spec: makeBaseSpec({
        timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
        filters: {
          categories: [
            EXPENSE_CATEGORY.DINING_SOCIAL,
            EXPENSE_CATEGORY.GROCERIES,
          ],
          paidByIds: [USER_OTHER_ID],
          splitMethods: [SPLIT_METHOD.EQUAL],
          isLocked: true,
          search: "Ramen",
        },
        sort: {
          field: REPORT_SORT_FIELD.AMOUNT_CENTS,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
    });

    expect(serviceMocks.listMembersByUser).toHaveBeenCalledWith(USER_ID);
    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_ACTIVE_ID, GROUP_SECOND_ID],
        cycleSlugs: ["2025-12", "2026-01", "2026-02"],
        categories: [
          EXPENSE_CATEGORY.DINING_SOCIAL,
          EXPENSE_CATEGORY.GROCERIES,
        ],
        paidByIds: [USER_OTHER_ID],
        splitMethods: [SPLIT_METHOD.EQUAL],
        isLocked: true,
        description: "Ramen",
        sortField: REPORT_SORT_FIELD.AMOUNT_CENTS,
        sortDirection: REPORT_SORT_DIRECTION.ASC,
        exportAll: false,
      }),
    );
    expect(serviceMocks.listUsersByIds).toHaveBeenCalledTimes(1);
    expect(response.meta?.isMock).toBe(false);
    expect(response.meta?.totalCount).toBe(2);
    expect(response.meta?.lastSyncedAt).toBe("2026-02-12T00:00:00.000Z");
    const lockSummary = response.data.summary.find(
      (s) => s.kpiKey === REPORT_KPI_KEY.LOCK_COVERAGE,
    );
    expect(lockSummary?.count).toBe(1);
    expect(lockSummary?.totalCount).toBe(2);
    expect(
      response.data.entities.some(
        (entity) => entity.entityType === REPORT_ENTITY_TYPE.GROUP,
      ),
    ).toBe(false);
    expect(response.data.entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: REPORT_ENTITY_TYPE.USER,
          id: USER_ID,
          label: "Jordan Lee",
        }),
        expect.objectContaining({
          entityType: REPORT_ENTITY_TYPE.USER,
          id: USER_MISSING_ID,
          label: REPORT_ENTITY_FALLBACK.USER_LABEL,
        }),
      ]),
    );
  });

  it("rejects unauthorized explicit groupIds with AccessDeniedError (HTTP 403) and returns empty cleanly for empty groupIds: []", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.listMembersByUser.mockResolvedValue([
      makeMember(GROUP_ACTIVE_ID, MEMBER_STATUS.ACTIVE),
    ]);

    const deniedErr = await reportsController
      .executeUnsaved({
        groupIds: [GROUP_ACTIVE_ID, GROUP_UNAUTHORIZED_ID],
        cycleSlug: "2026-02",
        spec: makeBaseSpec(),
      })
      .catch((caught: unknown) => caught);

    expect(deniedErr).toBeInstanceOf(AccessDeniedError);
    expect(mapDomainErrorToHttp(deniedErr).status).toBe(403);
    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();

    serviceMocks.listUsersByIds.mockResolvedValue([
      makeUser(USER_OTHER_ID, "Alex Rivera", "alex@example.com"),
    ]);
    const emptyResponse = await reportsController.executeUnsaved({
      groupIds: [],
      cycleSlug: "2026-02",
      spec: makeBaseSpec({ filters: { paidByIds: [USER_OTHER_ID] } }),
    });

    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();
    expect(emptyResponse.data.rows).toEqual([]);
    expect(emptyResponse.data.summary).toEqual([]);
    expect(emptyResponse.meta?.totalCount).toBe(0);
    expect(emptyResponse.meta?.isMock).toBe(false);
    expect(emptyResponse.data.entities).toEqual([
      expect.objectContaining({
        entityType: REPORT_ENTITY_TYPE.USER,
        id: USER_OTHER_ID,
        label: "Alex Rivera",
      }),
    ]);
  });

  it("allows explicit FORMER_MEMBER groupId, caps export=true at 10,000 rows, and blocks non-members with 403", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.getMemberByGroupAndUser.mockResolvedValue(
      makeMember(GROUP_FORMER_ID, MEMBER_STATUS.FORMER_MEMBER),
    );
    serviceMocks.listUsersByIds.mockResolvedValue([
      makeUser(USER_ID, "Jordan Lee", "jordan@example.com"),
    ]);
    serviceMocks.runExpenseReportQuery.mockResolvedValue({
      rows: [
        {
          expense_id: "e-arch",
          group_id: GROUP_FORMER_ID,
          paid_by: USER_ID,
          amount_cents: 900,
          currency: "USD",
        },
      ],
      totalCount: 1,
      truncated: false,
      lastSyncedAt: "2026-02-12T00:00:00.000Z",
      summary: [],
    });

    const response = await reportsController.executeUnsaved({
      groupId: GROUP_FORMER_ID,
      cycleSlug: "2026-02",
      export: "true",
      spec: makeBaseSpec(),
    });

    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_FORMER_ID],
        exportAll: true,
      }),
    );
    expect(response.meta?.limit).toBe(REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS);
    expect(serviceMocks.listUsersByIds).toHaveBeenCalledTimes(1);
    expect(
      response.data.entities.some(
        (entity) => entity.entityType === REPORT_ENTITY_TYPE.GROUP,
      ),
    ).toBe(false);

    serviceMocks.getMemberByGroupAndUser.mockRejectedValueOnce(
      new RecordNotFoundError(),
    );
    const err = await reportsController
      .executeUnsaved({ groupId: GROUP_UNAUTHORIZED_ID, spec: makeBaseSpec() })
      .catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(AccessDeniedError);
    expect(mapDomainErrorToHttp(err).status).toBe(403);
  });

  it("scopes to ACTIVE memberships when groupId and groupIds are omitted, maps expense_count and pageSize, and returns empty when 0 active memberships", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.listMembersByUser.mockResolvedValueOnce([
      makeMember(GROUP_ACTIVE_ID, MEMBER_STATUS.ACTIVE),
      makeMember(GROUP_SECOND_ID, MEMBER_STATUS.ACTIVE),
      makeMember(GROUP_FORMER_ID, MEMBER_STATUS.FORMER_MEMBER),
    ]);
    serviceMocks.listUsersByIds.mockResolvedValue([]);
    serviceMocks.runExpenseReportQuery.mockResolvedValue({
      rows: [
        {
          row_key: "cat|USD",
          category: EXPENSE_CATEGORY.GROCERIES,
          currency: "USD",
          sum_amount_cents: 12000,
          expense_count: 3,
        },
      ],
      totalCount: 1,
      truncated: false,
      lastSyncedAt: "2026-02-12T15:00:00.000Z",
      summary: [],
    });

    const response = await reportsController.executeUnsaved({
      spec: makeBaseSpec({ groupBy: [REPORT_GROUP_BY.CATEGORY] }),
      cycleSlug: "2026-02",
      pageSize: 10,
    });

    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_ACTIVE_ID, GROUP_SECOND_ID],
        pageSize: 10,
        exportAll: false,
      }),
    );
    expect(response.meta?.isMock).toBe(false);
    expect(response.meta?.limit).toBe(10);
    expect(response.data.rows).toHaveLength(1);
    expect(response.data.rows[0]?.sumAmountCents).toBe(12000);
    expect(response.data.rows[0]?.count).toBe(3);

    serviceMocks.runExpenseReportQuery.mockClear();
    serviceMocks.listMembersByUser.mockResolvedValueOnce([
      makeMember(GROUP_FORMER_ID, MEMBER_STATUS.FORMER_MEMBER),
    ]);
    const emptyResponse = await reportsController.executeUnsaved({
      spec: makeBaseSpec(),
      cycleSlug: "2026-02",
    });

    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();
    expect(emptyResponse.data.rows).toEqual([]);
    expect(emptyResponse.data.summary).toEqual([]);
    expect(emptyResponse.data.entities).toEqual([]);
    expect(emptyResponse.meta?.totalCount).toBe(0);
    expect(emptyResponse.meta?.isMock).toBe(false);
  });

  it("treats RecordNotFoundError from listMembersByUser as empty memberships and rethrows other errors", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.listMembersByUser.mockRejectedValueOnce(
      new RecordNotFoundError(),
    );

    const response = await reportsController.executeUnsaved({
      spec: makeBaseSpec(),
      cycleSlug: "2026-02",
    });

    expect(serviceMocks.runExpenseReportQuery).not.toHaveBeenCalled();
    expect(response.data.rows).toEqual([]);
    expect(response.meta?.totalCount).toBe(0);
    expect(response.meta?.isMock).toBe(false);

    serviceMocks.listMembersByUser.mockRejectedValueOnce(
      new Error("db connection lost"),
    );
    await expect(
      reportsController.executeUnsaved({
        spec: makeBaseSpec(),
        cycleSlug: "2026-02",
      }),
    ).rejects.toThrow("db connection lost");
  });

  it("forwards multi-value splitMethods, hydrates paidByIds on 0 rows, allows itemized metrics: [], and rejects grouped metrics: []", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.listMembersByUser.mockResolvedValue([
      makeMember(GROUP_ACTIVE_ID, MEMBER_STATUS.ACTIVE),
    ]);
    serviceMocks.listUsersByIds.mockResolvedValue([
      makeUser(USER_OTHER_ID, "Alex Rivera", "alex@example.com"),
    ]);
    serviceMocks.runExpenseReportQuery.mockResolvedValue({
      rows: [],
      totalCount: 0,
      truncated: false,
      lastSyncedAt: "2026-02-12T15:00:00.000Z",
      summary: [],
    });

    const response = await reportsController.executeUnsaved({
      spec: makeBaseSpec({
        groupBy: [],
        metrics: [],
        filters: {
          paidByIds: [USER_OTHER_ID],
          splitMethods: [SPLIT_METHOD.EQUAL, SPLIT_METHOD.EXACT],
        },
      }),
      cycleSlug: "2026-02",
    });

    expect(serviceMocks.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        paidByIds: [USER_OTHER_ID],
        splitMethods: [SPLIT_METHOD.EQUAL, SPLIT_METHOD.EXACT],
      }),
    );
    expect(response.data.rows).toEqual([]);
    expect(response.data.entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: REPORT_ENTITY_TYPE.USER,
          id: USER_OTHER_ID,
          label: "Alex Rivera",
        }),
      ]),
    );

    const groupedEmptyMetricsErr = await reportsController
      .executeUnsaved({
        spec: makeBaseSpec({
          groupBy: [REPORT_GROUP_BY.CATEGORY],
          metrics: [],
        }),
      })
      .catch((caught: unknown) => caught);
    expect(groupedEmptyMetricsErr).toBeInstanceOf(ValidationError);
    expect(mapDomainErrorToHttp(groupedEmptyMetricsErr).status).toBe(400);
  });

  it("caps grouped pagination and export limit at 500 buckets when truncated and synthesizes deterministic grouped rowKey", async () => {
    serviceMocks.getUserId.mockResolvedValue(USER_ID);
    serviceMocks.listMembersByUser.mockResolvedValue([
      makeMember(GROUP_ACTIVE_ID, MEMBER_STATUS.ACTIVE),
    ]);
    serviceMocks.listUsersByIds.mockResolvedValue([]);
    serviceMocks.runExpenseReportQuery.mockResolvedValue({
      rows: [
        {
          category: EXPENSE_CATEGORY.GROCERIES,
          currency: "USD",
          sum_amount_cents: 5000,
          expense_count: 4,
        },
      ],
      totalCount: 750,
      truncated: true,
      lastSyncedAt: "2026-02-12T15:00:00.000Z",
      summary: [],
    });

    const exportResponse = await reportsController.executeUnsaved({
      spec: makeBaseSpec({ groupBy: [REPORT_GROUP_BY.CATEGORY] }),
      cycleSlug: "2026-02",
      export: true,
    });

    expect(exportResponse.meta?.limit).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS,
    );
    expect(exportResponse.meta?.totalCount).toBe(750);
    expect(exportResponse.meta?.truncated).toBe(true);
    expect(exportResponse.meta?.pagination?.totalItems).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS,
    );
    expect(exportResponse.meta?.pagination?.totalPages).toBe(1);
    expect(exportResponse.data.rows[0]?.rowKey).toBe(
      `${EXPENSE_CATEGORY.GROCERIES}|USD`,
    );
    expect(exportResponse.data.rows[0]?.count).toBe(4);

    const pagedResponse = await reportsController.executeUnsaved({
      spec: makeBaseSpec({ groupBy: [REPORT_GROUP_BY.CATEGORY] }),
      cycleSlug: "2026-02",
      pageSize: 25,
    });

    expect(pagedResponse.meta?.limit).toBe(25);
    expect(pagedResponse.meta?.totalCount).toBe(750);
    expect(pagedResponse.meta?.truncated).toBe(true);
    expect(pagedResponse.meta?.pagination?.totalItems).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS,
    );
    expect(pagedResponse.meta?.pagination?.totalPages).toBe(20);
  });
});
