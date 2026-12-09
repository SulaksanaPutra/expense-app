import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, RecordNotFoundError, ValidationError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  REPORT_OUTBOX_EVENT_TYPE,
  REPORT_OUTBOX_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
  type ExpenseReport,
  type Group,
  type GroupMember,
  type ReportOutboxEvent,
  type User,
} from "@/types";

const { getClientMock, getAdminClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getAdminClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
    getUserId: getUserIdMock,
  },
}));

import { expenseReportsController } from "@/controllers/expense-reports.controller";
import { reportOutboxController } from "@/controllers/report-outbox.controller";
import { expenseReportsService } from "@/services/expense-reports.service";
import { reportOutboxService } from "@/services/report-outbox.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string; details?: string; hint?: string } | null;
  count?: number | null;
}

function createWrappedMockClient(resultQueue: MockSupabaseResult[]) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const nextResult = () =>
    resultQueue.length > 0 ? (resultQueue.shift() as MockSupabaseResult) : { data: null, error: null };
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "ilike", "order", "limit", "range", "single", "maybeSingle"]) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (onFulfilled?: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) =>
    Promise.resolve(nextResult()).then(onFulfilled, onRejected);
  const rawClient = {
    from: vi.fn((table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder;
    }),
    rpc: vi.fn((fn: string, args?: unknown) => {
      calls.push({ method: "rpc", args: [fn, args] });
      return builder;
    }),
  };
  return { client: wrapSupabaseClient(rawClient), calls };
}

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const EXPENSE_1_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_2_ID = "44444444-4444-4444-8444-444444444444";

const SAMPLE_REPORT: ExpenseReport = {
  expense_id: EXPENSE_1_ID,
  group_id: GROUP_ID,
  cycle_slug: "2026-12",
  expense_date: "2026-12-05T10:00:00Z",
  description: "Groceries",
  category: "Food",
  paid_by: USER_ID,
  amount_cents: 4500,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  is_locked: false,
  synced_at: "2026-12-08T10:00:00Z",
};

const SAMPLE_GROUP: Group = {
  id: GROUP_ID,
  name: "House",
  slug: "house",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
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
  invite_token: "invite-token-1",
  invite_token_version: 1,
  created_by: USER_ID,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const SAMPLE_USER: User = {
  id: USER_ID,
  full_name: "Alice",
  email: "alice@example.com",
  phone_number: null,
  phone_verified: false,
  timezone: "UTC",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const SAMPLE_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: "2026-01-01T00:00:00Z",
};

describe("expenseReportsService & reportOutboxService", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists filtered expense reports and propagates RecordNotFoundError", async () => {
    const mock = createWrappedMockClient([
      { data: [SAMPLE_REPORT], error: null, count: 1 },
      { data: null, error: { code: "PGRST116", message: "Not found" } },
    ]);
    getClientMock.mockResolvedValue(mock.client);

    const populated = await expenseReportsService.list({
      groupId: GROUP_ID,
      cycleSlug: "2026-12",
      category: "Food",
      paidBy: USER_ID,
      searchQuery: "Groc",
      limit: 50,
    });
    expect(populated.reports).toEqual([SAMPLE_REPORT]);
    expect(populated.totalCount).toBe(1);
    expect(populated.truncated).toBe(false);
    expect(populated.lastSyncedAt).toBe("2026-12-08T10:00:00Z");

    await expect(expenseReportsService.list({ groupId: GROUP_ID })).rejects.toBeInstanceOf(
      RecordNotFoundError,
    );
  });

  it("upserts, deletes, and locks projections via admin client", async () => {
    const adminMock = createWrappedMockClient([
      { data: [SAMPLE_REPORT], error: null },
      { data: [SAMPLE_REPORT], error: null },
      { data: [{ ...SAMPLE_REPORT, is_locked: true }], error: null },
    ]);
    getAdminClientMock.mockResolvedValue(adminMock.client);

    await expect(expenseReportsService.upsertProjection([SAMPLE_REPORT])).resolves.toBeUndefined();
    await expect(expenseReportsService.deleteByExpenseIds([EXPENSE_1_ID])).resolves.toBeUndefined();
    await expect(expenseReportsService.lockByExpenseIds([EXPENSE_1_ID])).resolves.toBeUndefined();
    expect(adminMock.calls.some((c) => c.method === "upsert")).toBe(true);
    expect(adminMock.calls.some((c) => c.method === "delete")).toBe(true);
    const lockUpdate = adminMock.calls.find((c) => c.method === "update");
    expect(lockUpdate?.args[0]).toMatchObject({ is_locked: true });
  });

  it("marks outbox rows processed and failed in bulk via admin client", async () => {
    const adminMock = createWrappedMockClient([
      { data: null, error: null },
      { data: null, error: null },
    ]);
    getAdminClientMock.mockResolvedValue(adminMock.client);

    await reportOutboxService.markProcessed([1, 2], "2026-12-08T12:00:00Z");
    await reportOutboxService.markFailed([3], "INVALID_PAYLOAD");

    const updates = adminMock.calls.filter((c) => c.method === "update");
    expect(updates).toHaveLength(2);
    expect(updates[0].args[0]).toMatchObject({ status: REPORT_OUTBOX_STATUS.PROCESSED });
    expect(updates[1].args[0]).toMatchObject({ status: REPORT_OUTBOX_STATUS.FAILED, last_error: "INVALID_PAYLOAD" });
  });
});

describe("expenseReportsController", () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
  });

  afterEach(() => {
    if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalCronSecret;
  });

  it("rejects invalid query params and non-active group members in getReport", async () => {
    await expect(expenseReportsController.getReport({ groupId: "not-a-uuid" })).rejects.toBeInstanceOf(ValidationError);

    getUserIdMock.mockResolvedValue(USER_ID);
    const clientMock = createWrappedMockClient([{ data: { ...SAMPLE_MEMBERSHIP, status: MEMBER_STATUS.FORMER_MEMBER }, error: null }]);
    getClientMock.mockResolvedValue(clientMock.client);

    await expect(expenseReportsController.getReport({ groupId: GROUP_ID })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("returns hydrated ExpenseReportResource list for active group member", async () => {
    getUserIdMock.mockResolvedValue(USER_ID);
    const clientMock = createWrappedMockClient([
      { data: SAMPLE_MEMBERSHIP, error: null },
      { data: [SAMPLE_REPORT], error: null, count: 1 },
      { data: [SAMPLE_GROUP], error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    getClientMock.mockResolvedValue(clientMock.client);

    const res = await expenseReportsController.getReport({ groupId: GROUP_ID, cycleSlug: "2026-12" });
    expect(res.meta?.totalCount).toBe(1);
    expect(res.meta?.groupId).toBe(GROUP_ID);
    expect(res.data).toHaveLength(1);
    expect(res.data[0]).toMatchObject({
      expenseId: EXPENSE_1_ID,
      groupId: GROUP_ID,
      groupName: "House",
      amountCents: 4500,
      payer: { id: USER_ID, fullName: "Alice" },
    });
  });

  it("rejects invalid CRON_SECRET in runCron", async () => {
    await expect(reportOutboxController.runCron({ bearerToken: "wrong-secret" })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("claims outbox events, projects valid deltas, and marks bad events failed", async () => {
    const claimedEvents: ReportOutboxEvent[] = [
      {
        id: 10,
        event_type: REPORT_OUTBOX_EVENT_TYPE.EXPENSE_CREATED,
        payload: {
          expense_id: EXPENSE_1_ID,
          group_id: GROUP_ID,
          cycle_slug: "2026-12",
          expense_date: "2026-12-05T10:00:00Z",
          description: "Groceries",
          category: "Food",
          paid_by: USER_ID,
          amount_cents: 4500,
          currency: "USD",
          split_method: SPLIT_METHOD.EQUAL,
          is_locked: false,
        },
        status: REPORT_OUTBOX_STATUS.PROCESSING,
        claimed_at: "2026-12-08T10:00:00Z",
        created_at: "2026-12-08T09:59:00Z",
        processed_at: null,
        last_error: null,
      },
      {
        id: 11,
        event_type: REPORT_OUTBOX_EVENT_TYPE.EXPENSE_DELETED,
        payload: { expense_id: EXPENSE_2_ID },
        status: REPORT_OUTBOX_STATUS.PROCESSING,
        claimed_at: "2026-12-08T10:00:00Z",
        created_at: "2026-12-08T09:59:01Z",
        processed_at: null,
        last_error: null,
      },
      {
        id: 12,
        event_type: REPORT_OUTBOX_EVENT_TYPE.EXPENSES_LOCKED,
        payload: { expense_ids: [EXPENSE_1_ID] },
        status: REPORT_OUTBOX_STATUS.PROCESSING,
        claimed_at: "2026-12-08T10:00:00Z",
        created_at: "2026-12-08T09:59:02Z",
        processed_at: null,
        last_error: null,
      },
      {
        id: 13,
        event_type: REPORT_OUTBOX_EVENT_TYPE.EXPENSE_UPDATED,
        payload: { invalid: true },
        status: REPORT_OUTBOX_STATUS.PROCESSING,
        claimed_at: "2026-12-08T10:00:00Z",
        created_at: "2026-12-08T09:59:03Z",
        processed_at: null,
        last_error: null,
      },
    ];

    const adminMock = createWrappedMockClient([
      { data: claimedEvents, error: null },
      { data: [SAMPLE_REPORT], error: null },
      { data: [{ ...SAMPLE_REPORT, expense_id: EXPENSE_2_ID }], error: null },
      { data: [{ ...SAMPLE_REPORT, is_locked: true }], error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    getAdminClientMock.mockResolvedValue(adminMock.client);

    const res = await reportOutboxController.runCron({ bearerToken: "test-cron-secret", batchSize: 50 });
    expect(res.data).toMatchObject({
      claimedCount: 4,
      processedCount: 3,
      failedCount: 1,
      upsertedCount: 1,
      deletedCount: 1,
      lockedCount: 1,
    });
    expect(res.data.lastSyncedAt).not.toBeNull();
  });
});
