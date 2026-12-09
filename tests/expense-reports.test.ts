import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordNotFoundError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  REPORT_OUTBOX_STATUS,
  SPLIT_METHOD,
  type ExpenseReport,
} from "@/types";

const { getClientMock, getAdminClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getAdminClientMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
  },
}));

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
