import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
  type ExpenseReport,
  type Group,
  type GroupMember,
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
  is_guest: false,
  guest_created_by: null,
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

  it("processes outbox batch atomically via process_report_outbox_batch_atomic RPC", async () => {
    const adminMock = createWrappedMockClient([
      {
        data: {
          claimed_count: 4,
          processed_count: 3,
          failed_count: 1,
          upserted_count: 1,
          deleted_count: 1,
          locked_count: 1,
          last_synced_at: "2026-12-08T10:00:00Z",
        },
        error: null,
      },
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
    expect(res.data.lastSyncedAt).toBe("2026-12-08T10:00:00Z");
    expect(
      adminMock.calls.some(
        (c) => c.method === "rpc" && c.args[0] === "process_report_outbox_batch_atomic",
      ),
    ).toBe(true);
  });
});
