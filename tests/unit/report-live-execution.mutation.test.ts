import { describe, expect, it, vi } from "vitest";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import {
  executeLiveReportQuery,
  type LiveReportQueryDeps,
} from "@/lib/transform/report-live-execution";
import type { ReportSpec } from "@/lib/transform/report-dataset-registry";
import {
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  REPORT_DATASET,
  REPORT_ENTITY_FALLBACK,
  REPORT_ENTITY_TYPE,
  REPORT_GROUP_BY,
  REPORT_LOCK_AGGREGATE_STATE,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
  type GroupMember,
  type User,
} from "@/types";

const USER_1 = "00000000-0000-4000-8000-000000000001";
const USER_2 = "00000000-0000-4000-8000-000000000002";
const GROUP_1 = "00000000-0000-4000-8000-000000000101";
const GROUP_2 = "00000000-0000-4000-8000-000000000102";

function makeSpec(overrides: Partial<ReportSpec> = {}): ReportSpec {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
    filters: {},
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
  };
}

function makeMember(
  groupId: string,
  status: GroupMember["status"] = MEMBER_STATUS.ACTIVE,
): GroupMember {
  return {
    group_id: groupId,
    user_id: USER_1,
    role: MEMBER_ROLE.MEMBER,
    status,
    share_percentage: 50,
    share_units: 1,
    joined_at: "2026-01-01T00:00:00Z",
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
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

function makeDeps(
  overrides: Partial<LiveReportQueryDeps> = {},
): LiveReportQueryDeps {
  return {
    getByGroupAndUser: vi.fn(async (groupId) => makeMember(groupId)),
    listMembersByUser: vi.fn(async () => [makeMember(GROUP_1)]),
    listUsersByIds: vi.fn(async () => []),
    runExpenseReportQuery: vi.fn(async () => ({
      rows: [],
      totalCount: 0,
      truncated: false,
      lastSyncedAt: "2026-04-10T00:00:00Z",
    })),
    ...overrides,
  };
}

describe("executeLiveReportQuery (mutation)", () => {
  it("maps RecordNotFoundError on groupId check to AccessDeniedError and rethrows other errors", async () => {
    const depsNotFound = makeDeps({
      getByGroupAndUser: vi.fn(async () => {
        throw new RecordNotFoundError();
      }),
    });
    await expect(
      executeLiveReportQuery(
        USER_1,
        makeSpec(),
        { groupId: GROUP_1, cycleSlug: "2026-04", exportAll: false },
        depsNotFound,
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AccessDeniedError &&
        err.details?.code === GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
    );

    const depsOther = makeDeps({
      getByGroupAndUser: vi.fn(async () => {
        throw new Error("db timeout");
      }),
    });
    await expect(
      executeLiveReportQuery(
        USER_1,
        makeSpec(),
        { groupId: GROUP_1, cycleSlug: "2026-04", exportAll: false },
        depsOther,
      ),
    ).rejects.toThrow("db timeout");
  });

  it("handles groupIds scoping: empty list, authorized, unauthorized, RecordNotFoundError, and unexpected errors", async () => {
    const emptyDeps = makeDeps({
      listUsersByIds: vi.fn(async () => [
        makeUser(USER_1, "Alice", "alice@example.com"),
      ]),
    });
    const emptyRes = await executeLiveReportQuery(
      USER_1,
      makeSpec({ filters: { paidByIds: [USER_2, USER_1, ""] } }),
      {
        groupIds: [""],
        cycleSlug: "2026-04",
        page: 2,
        pageSize: 10,
        exportAll: false,
      },
      emptyDeps,
    );
    expect(emptyDeps.listMembersByUser).not.toHaveBeenCalled();
    expect(emptyDeps.runExpenseReportQuery).not.toHaveBeenCalled();
    expect(emptyRes.data.rows).toEqual([]);
    expect(emptyRes.data.entities).toEqual([
      {
        entityType: REPORT_ENTITY_TYPE.USER,
        id: USER_1,
        label: "Alice",
        secondaryLabel: "alice@example.com",
        avatarUrl: null,
      },
      {
        entityType: REPORT_ENTITY_TYPE.USER,
        id: USER_2,
        label: REPORT_ENTITY_FALLBACK.USER_LABEL,
        secondaryLabel: null,
        avatarUrl: null,
      },
    ]);
    expect(emptyRes.meta?.isMock).toBe(false);
    expect(emptyRes.meta?.truncated).toBe(false);
    expect(emptyRes.meta?.limit).toBe(10);

    const emptyNoFiltersDeps = makeDeps();
    const emptyNoFiltersRes = await executeLiveReportQuery(
      USER_1,
      makeSpec({ filters: {} }),
      { groupIds: [], cycleSlug: "2026-04", exportAll: true },
      emptyNoFiltersDeps,
    );
    expect(emptyNoFiltersDeps.listMembersByUser).not.toHaveBeenCalled();
    expect(emptyNoFiltersDeps.listUsersByIds).not.toHaveBeenCalled();
    expect(emptyNoFiltersRes.data.entities).toEqual([]);
    expect(emptyNoFiltersRes.meta?.pagination?.pageSize).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS,
    );

    const authDeps = makeDeps({
      listMembersByUser: vi.fn(async () => [makeMember(GROUP_1)]),
    });
    const authRes = await executeLiveReportQuery(
      USER_1,
      makeSpec({ filters: { search: "   " } }),
      {
        groupIds: [GROUP_1, GROUP_1],
        cycleSlug: "2026-04",
        page: 2,
        exportAll: false,
      },
      authDeps,
    );
    expect(authDeps.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_1],
        description: null,
        page: 2,
      }),
    );
    expect(authRes.meta?.isMock).toBe(false);

    const unauthDeps = makeDeps({
      listMembersByUser: vi.fn(async () => [makeMember(GROUP_1)]),
    });
    await expect(
      executeLiveReportQuery(
        USER_1,
        makeSpec(),
        { groupIds: [GROUP_2], cycleSlug: "2026-04", exportAll: false },
        unauthDeps,
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AccessDeniedError &&
        err.details?.code === GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
    );

    const notFoundDeps = makeDeps({
      listMembersByUser: vi.fn(async () => {
        throw new RecordNotFoundError();
      }),
    });
    await expect(
      executeLiveReportQuery(
        USER_1,
        makeSpec(),
        { groupIds: [GROUP_1], cycleSlug: "2026-04", exportAll: false },
        notFoundDeps,
      ),
    ).rejects.toBeInstanceOf(AccessDeniedError);

    const errDeps = makeDeps({
      listMembersByUser: vi.fn(async () => {
        throw new Error("list failed");
      }),
    });
    await expect(
      executeLiveReportQuery(
        USER_1,
        makeSpec(),
        { groupIds: [GROUP_1], cycleSlug: "2026-04", exportAll: false },
        errDeps,
      ),
    ).rejects.toThrow("list failed");
  });

  it("filters archived groups and inactive memberships when unscoped, and reuses hydrated group map", async () => {
    const listGroupsByIds = vi.fn(async () => [
      {
        id: GROUP_1,
        name: "Active Group",
        status: GROUP_STATUS.ACTIVE,
        base_currency: "USD",
      },
      {
        id: GROUP_2,
        name: "Archived Group",
        status: GROUP_STATUS.ARCHIVED,
        base_currency: "EUR",
      },
    ]);
    const runExpenseReportQuery = vi.fn(async () => ({
      rows: [
        {
          expense_id: "exp-1",
          group_id: GROUP_1,
          paid_by: USER_1,
          category: "Groceries",
          cycle_slug: "2026-04",
          expense_date: "2026-04-05",
          description: "Market",
          split_method: SPLIT_METHOD.EQUAL,
          is_locked: true,
          lock_state: REPORT_LOCK_AGGREGATE_STATE.ALL_LOCKED,
          currency: "USD",
          amount_cents: 1200,
          sum_amount_cents: 1200,
          expense_count: 1,
          avg_amount_cents: 1200,
          max_expense_date: "2026-04-05",
        },
      ],
      totalCount: 1,
      truncated: false,
      lastSyncedAt: "2026-04-10T01:00:00Z",
    }));

    const deps = makeDeps({
      listMembersByUser: vi.fn(async () => [
        makeMember(GROUP_1, MEMBER_STATUS.ACTIVE),
        makeMember(GROUP_2, MEMBER_STATUS.ACTIVE),
        makeMember(
          "00000000-0000-4000-8000-000000000103",
          MEMBER_STATUS.FORMER_MEMBER,
        ),
      ]),
      listGroupsByIds,
      listUsersByIds: vi.fn(async () => [makeUser(USER_1, "Alice", "a@b.com")]),
      runExpenseReportQuery,
    });

    const res = await executeLiveReportQuery(
      USER_1,
      makeSpec({
        filters: {
          categories: ["Groceries"],
          paidByIds: [USER_1],
          splitMethods: [SPLIT_METHOD.EQUAL],
          isLocked: true,
          search: "  Market  ",
        },
      }),
      { cycleSlug: "2026-04", exportAll: false },
      deps,
    );

    expect(listGroupsByIds).toHaveBeenCalledTimes(1);
    expect(runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: [GROUP_1],
        categories: ["Groceries"],
        paidByIds: [USER_1],
        splitMethods: [SPLIT_METHOD.EQUAL],
        isLocked: true,
        description: "Market",
      }),
    );
    expect(res.data.rows[0]).toEqual({
      rowKey: "exp-1",
      expenseId: "exp-1",
      groupId: GROUP_1,
      paidById: USER_1,
      category: "Groceries",
      cycleSlug: "2026-04",
      expenseDate: "2026-04-05",
      description: "Market",
      splitMethod: SPLIT_METHOD.EQUAL,
      isLocked: true,
      lockState: REPORT_LOCK_AGGREGATE_STATE.ALL_LOCKED,
      currency: "USD",
      amountCents: 1200,
      sumAmountCents: 1200,
      count: 1,
      avgAmountCents: 1200,
      maxExpenseDate: "2026-04-05",
    });
    expect(res.data.entities).toEqual([
      {
        entityType: REPORT_ENTITY_TYPE.GROUP,
        id: GROUP_1,
        label: "Active Group",
        secondaryLabel: "USD",
        avatarUrl: null,
      },
      {
        entityType: REPORT_ENTITY_TYPE.USER,
        id: USER_1,
        label: "Alice",
        secondaryLabel: "a@b.com",
        avatarUrl: null,
      },
    ]);
  });

  it("handles grouped exportAll limits, synthetic rowKeys with missing fields, truncation cap, and group fallback labels", async () => {
    const deps = makeDeps({
      listGroupsByIds: vi.fn(async () => []),
      runExpenseReportQuery: vi.fn(async () => ({
        rows: [
          {
            groupId: GROUP_1,
            paid_by_id: USER_2,
            category: "Dining",
            cycleSlug: "2026-04",
            splitMethod: SPLIT_METHOD.EXACT,
            isLocked: false,
            currency: "USD",
            sumAmountCents: 5000,
            expenseCount: 2,
            avgAmountCents: 2500,
            maxExpenseDate: "2026-04-12",
          },
          {
            row_key: "explicit-rk",
            isLocked: true,
          },
          {},
        ] as Array<Record<string, string | number | boolean | null>>,
        totalCount: REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS + 50,
        truncated: true,
        lastSyncedAt: null,
      })),
    });

    const res = await executeLiveReportQuery(
      USER_1,
      makeSpec({
        groupBy: [
          REPORT_GROUP_BY.GROUP_ID,
          REPORT_GROUP_BY.PAID_BY,
          REPORT_GROUP_BY.CATEGORY,
          REPORT_GROUP_BY.CYCLE_SLUG,
          REPORT_GROUP_BY.SPLIT_METHOD,
          REPORT_GROUP_BY.IS_LOCKED,
        ],
      }),
      { groupId: GROUP_1, cycleSlug: "2026-04", page: 3, exportAll: true },
      deps,
    );

    expect(res.meta?.groupId).toBe(GROUP_1);
    expect(res.meta?.limit).toBe(REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS);
    expect(res.meta?.pagination?.page).toBe(1);
    expect(res.meta?.pagination?.pageSize).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS,
    );
    expect(res.meta?.pagination?.totalItems).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS,
    );
    expect(res.data.rows[0]?.rowKey).toBe(
      `${GROUP_1}|${USER_2}|Dining|2026-04|EXACT|false|USD`,
    );
    expect(res.data.rows[1]?.rowKey).toBe("explicit-rk");
    expect(res.data.rows[2]).toEqual({ rowKey: "||||||" });
    expect(Object.keys(res.data.rows[2] ?? {})).toEqual(["rowKey"]);
    expect(res.data.entities[0]).toEqual({
      entityType: REPORT_ENTITY_TYPE.GROUP,
      id: GROUP_1,
      label: REPORT_ENTITY_FALLBACK.GROUP_LABEL,
      secondaryLabel: null,
      avatarUrl: null,
    });
  });

  it("handles ungrouped synthetic rowKey, ungrouped truncation, and sorted entities without paidByIds filter", async () => {
    const deps = makeDeps({
      listGroupsByIds: vi.fn(async () => [
        {
          id: GROUP_2,
          name: "Group Two",
          status: GROUP_STATUS.ACTIVE,
          base_currency: "EUR",
        },
        {
          id: GROUP_1,
          name: "Group One",
          status: GROUP_STATUS.ACTIVE,
          base_currency: "USD",
        },
      ]),
      listUsersByIds: vi.fn(async () => [
        makeUser(USER_2, "Bob", "bob@example.com"),
        makeUser(USER_1, "Alice", "alice@example.com"),
      ]),
      runExpenseReportQuery: vi.fn(async () => ({
        rows: [
          {},
          { group_id: GROUP_2, paid_by: USER_2, expense_id: "exp-b" },
          { group_id: GROUP_1, paid_by: USER_1, expense_id: "exp-a" },
        ] as Array<Record<string, string | number | boolean | null>>,
        totalCount: REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS + 50,
        truncated: true,
        lastSyncedAt: null,
      })),
    });

    const res = await executeLiveReportQuery(
      USER_1,
      makeSpec({ groupBy: [], filters: {} }),
      { groupId: GROUP_1, cycleSlug: "2026-04", exportAll: true },
      deps,
    );

    expect(res.data.rows[0]).toEqual({ rowKey: "0" });
    expect(Object.keys(res.data.rows[0] ?? {})).toEqual(["rowKey"]);
    expect(res.meta?.pagination?.totalItems).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS + 50,
    );
    expect(res.meta?.pagination?.pageSize).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS,
    );
    expect(res.data.entities.map((e) => `${e.entityType}:${e.id}`)).toEqual([
      `${REPORT_ENTITY_TYPE.GROUP}:${GROUP_1}`,
      `${REPORT_ENTITY_TYPE.GROUP}:${GROUP_2}`,
      `${REPORT_ENTITY_TYPE.USER}:${USER_1}`,
      `${REPORT_ENTITY_TYPE.USER}:${USER_2}`,
    ]);
  });

  it("handles unscoped without listGroupsByIds, RecordNotFoundError, unexpected errors, and non-truncated grouped totals", async () => {
    const noGroupLoaderDeps = makeDeps({
      listMembersByUser: vi.fn(async () => [
        makeMember(GROUP_1, MEMBER_STATUS.ACTIVE),
        makeMember(GROUP_2, MEMBER_STATUS.FORMER_MEMBER),
      ]),
      listUsersByIds: vi.fn(async () => [makeUser(USER_1, "Alice", "a@b.com")]),
      runExpenseReportQuery: vi.fn(async () => ({
        rows: [{ paidById: USER_1, isLocked: true }],
        totalCount: REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS + 10,
        truncated: false,
        lastSyncedAt: null,
      })),
    });
    const noGroupRes = await executeLiveReportQuery(
      USER_1,
      makeSpec({ groupBy: [REPORT_GROUP_BY.IS_LOCKED] }),
      { cycleSlug: "2026-04", exportAll: false },
      noGroupLoaderDeps,
    );
    expect(noGroupLoaderDeps.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({ groupIds: [GROUP_1] }),
    );
    expect(noGroupRes.data.rows[0]?.rowKey).toBe("true|");
    expect(noGroupRes.meta?.pagination?.totalItems).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_GROUPED_BUCKETS + 10,
    );

    const notFoundDeps = makeDeps({
      listMembersByUser: vi.fn(async () => {
        throw new RecordNotFoundError();
      }),
    });
    const empty = await executeLiveReportQuery(
      USER_1,
      makeSpec(),
      { exportAll: true },
      notFoundDeps,
    );
    expect(empty.data.rows).toEqual([]);
    expect(empty.meta?.limit).toBe(REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS);
    expect(empty.meta?.pagination?.pageSize).toBe(
      REPORT_TEMPLATE_LIMITS.MAX_EXPORT_ROWS,
    );

    const errDeps = makeDeps({
      listMembersByUser: vi.fn(async () => {
        throw new Error("unscoped fail");
      }),
    });
    await expect(
      executeLiveReportQuery(USER_1, makeSpec(), { exportAll: false }, errDeps),
    ).rejects.toThrow("unscoped fail");
  });

  it("rejects inactive (FORMER_MEMBER) membership on single groupId and groupIds scoping", async () => {
    const inactiveSingleDeps = makeDeps({
      getByGroupAndUser: vi.fn(async (groupId) =>
        makeMember(groupId, MEMBER_STATUS.FORMER_MEMBER),
      ),
    });
    await expect(
      executeLiveReportQuery(
        USER_1,
        makeSpec(),
        { groupId: GROUP_1, cycleSlug: "2026-04", exportAll: false },
        inactiveSingleDeps,
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AccessDeniedError &&
        err.details?.code === GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
    );
    expect(inactiveSingleDeps.runExpenseReportQuery).not.toHaveBeenCalled();

    const inactiveMultiDeps = makeDeps({
      listMembersByUser: vi.fn(async () => [
        makeMember(GROUP_1, MEMBER_STATUS.ACTIVE),
        makeMember(GROUP_2, MEMBER_STATUS.FORMER_MEMBER),
      ]),
    });
    await expect(
      executeLiveReportQuery(
        USER_1,
        makeSpec(),
        {
          groupIds: [GROUP_1, GROUP_2],
          cycleSlug: "2026-04",
          exportAll: false,
        },
        inactiveMultiDeps,
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AccessDeniedError &&
        err.details?.code === GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
    );
    expect(inactiveMultiDeps.runExpenseReportQuery).not.toHaveBeenCalled();

    const activeSubsetDeps = makeDeps({
      listMembersByUser: vi.fn(async () => [
        makeMember(GROUP_1, MEMBER_STATUS.ACTIVE),
        makeMember(GROUP_2, MEMBER_STATUS.FORMER_MEMBER),
      ]),
    });
    await executeLiveReportQuery(
      USER_1,
      makeSpec(),
      { groupIds: [GROUP_1], cycleSlug: "2026-04", exportAll: false },
      activeSubsetDeps,
    );
    expect(activeSubsetDeps.runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({ groupIds: [GROUP_1] }),
    );
  });
});
