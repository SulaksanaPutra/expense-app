import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseOperationError, RecordNotFoundError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  BILLING_CYCLE_STATUS,
  COMMON_DEFAULT,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SETTLEMENT_STATUS,
  type BillingCycle,
  type GroupMember,
  type Settlement,
  type User,
} from "@/types";

const { getClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getClientMock,
    getUserId: getUserIdMock,
  },
}));

import { billingCyclesController } from "@/controllers/billing-cycles.controller";
import { settlementsController } from "@/controllers/settlements.controller";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}
type CallLog = Array<{ method: string; args: unknown[] }>;

const BUILDER_METHODS = [
  "select",
  "insert",
  "update",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "gte",
  "lt",
  "lte",
  "ilike",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createWrappedMockClient(resultQueue: MockSupabaseResult[]) {
  const calls: CallLog = [];
  const nextResult = () =>
    resultQueue.length > 0
      ? (resultQueue.shift() as MockSupabaseResult)
      : { data: null, error: null };
  const builder: Record<string, unknown> = {};
  for (const method of BUILDER_METHODS) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(nextResult()).then(onFulfilled, onRejected);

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

const hasCall = (calls: CallLog, method: string, ...args: unknown[]) =>
  calls.some(
    (c) => c.method === method && args.every((a, i) => c.args[i] === a),
  );

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const PAYER_ID = "22222222-2222-4222-8222-222222222222";
const RECIPIENT_ID = "33333333-3333-4333-8333-333333333333";
const SETTLEMENT_ID = "44444444-4444-4444-8444-444444444444";
const CYCLE_ID = "55555555-5555-4555-8555-555555555555";
const TS = "2026-12-01T00:00:00.000Z";

const makeUser = (id: string, email: string, full_name: string): User => ({
  id,
  email,
  full_name,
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
});

const MOCK_USERS: User[] = [
  makeUser(PAYER_ID, "alice@example.com", "Alice Doe"),
  makeUser(RECIPIENT_ID, "bob@example.com", "Bob Smith"),
];

const MOCK_SETTLEMENT: Settlement = {
  id: SETTLEMENT_ID,
  group_id: GROUP_ID,
  payer_id: PAYER_ID,
  recipient_id: RECIPIENT_ID,
  amount_cents: 4500,
  currency: "USD",
  payment_rail: PAYMENT_RAIL.VENMO,
  settlement_handle_id: null,
  status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
  confirmed_by: null,
  confirmed_at: null,
  settled_at: "2026-12-05T12:00:00.000Z",
};

const MOCK_CYCLE: BillingCycle = {
  id: CYCLE_ID,
  group_id: GROUP_ID,
  period_start: "2026-12-01",
  period_end: "2026-12-31",
  status: BILLING_CYCLE_STATUS.CLOSED,
  closed_by: PAYER_ID,
  closed_at: "2026-12-08T10:00:00.000Z",
  created_at: TS,
};

const MOCK_ADMIN_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: PAYER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const mockClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(PAYER_ID);
});

describe("settlementsController", () => {
  it("returns empty list on RecordNotFoundError when thrown on list", async () => {
    mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    await expect(
      settlementsController.list({ groupId: GROUP_ID, page: 1, pageSize: 10 }),
    ).resolves.toMatchObject({
      data: [],
      meta: { groupId: GROUP_ID, totalCount: 0 },
    });
  });

  it("re-throws unexpected DatabaseOperationError on list", async () => {
    mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: null, error: { code: "42P01", message: "relation missing" } },
    ]);
    await expect(
      settlementsController.list({ groupId: GROUP_ID }),
    ).rejects.toBeInstanceOf(DatabaseOperationError);
  });

  it("batch-hydrates payer and recipient UserResource in a single users query on list", async () => {
    const calls = mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: [MOCK_SETTLEMENT], error: null, count: 1 },
      { data: MOCK_USERS, error: null },
    ]);
    const response = await settlementsController.list({
      groupId: GROUP_ID,
      page: 1,
      pageSize: 20,
    });

    expect(response.data).toHaveLength(1);
    expect(response.data[0].payer).toEqual({
      id: PAYER_ID,
      fullName: "Alice Doe",
      email: "alice@example.com",
      avatarUrl: null,
    });
    expect(response.data[0].recipient).toEqual({
      id: RECIPIENT_ID,
      fullName: "Bob Smith",
      email: "bob@example.com",
      avatarUrl: null,
    });
    expect(
      calls.filter((c) => c.method === "from" && c.args[0] === "users"),
    ).toHaveLength(1);
  });

  it("delegates create to create_settlement_atomic with validated currency and hydrates users", async () => {
    const eurSettlement: Settlement = { ...MOCK_SETTLEMENT, currency: "EUR" };
    const calls = mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: eurSettlement, error: null },
      { data: MOCK_USERS, error: null },
    ]);
    const response = await settlementsController.create({
      groupId: GROUP_ID,
      payerId: PAYER_ID,
      recipientId: RECIPIENT_ID,
      amountCents: 4500,
      currency: "eur",
      paymentRail: PAYMENT_RAIL.VENMO,
    });

    expect(response.data.id).toBe(SETTLEMENT_ID);
    expect(response.data.currency).toBe("EUR");
    expect(response.data.payer.fullName).toBe("Alice Doe");
    expect(response.data.recipient.fullName).toBe("Bob Smith");
    const rpcCall = calls.find(
      (c) => c.method === "rpc" && c.args[0] === "create_settlement_atomic",
    );
    expect(rpcCall?.args[1]).toMatchObject({ p_currency: "EUR" });
  });

  it("defaults p_currency to COMMON_DEFAULT.CURRENCY when currency is omitted on create", async () => {
    const calls = mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: MOCK_SETTLEMENT, error: null },
      { data: MOCK_USERS, error: null },
    ]);
    await settlementsController.create({
      groupId: GROUP_ID,
      payerId: PAYER_ID,
      recipientId: RECIPIENT_ID,
      amountCents: 4500,
      paymentRail: PAYMENT_RAIL.VENMO,
    });

    const rpcCall = calls.find(
      (c) => c.method === "rpc" && c.args[0] === "create_settlement_atomic",
    );
    expect(rpcCall?.args[1]).toMatchObject({
      p_currency: COMMON_DEFAULT.CURRENCY,
    });
  });

  it("delegates confirm to confirm_settlement_atomic and hydrates users", async () => {
    const confirmed: Settlement = {
      ...MOCK_SETTLEMENT,
      status: SETTLEMENT_STATUS.CONFIRMED,
      confirmed_by: RECIPIENT_ID,
      confirmed_at: "2026-12-06T08:00:00.000Z",
    };
    const calls = mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: confirmed, error: null },
      { data: MOCK_USERS, error: null },
    ]);
    const response = await settlementsController.confirm({
      groupId: GROUP_ID,
      settlementId: SETTLEMENT_ID,
    });

    expect(response.data.status).toBe(SETTLEMENT_STATUS.CONFIRMED);
    expect(response.data.confirmedBy).toBe(RECIPIENT_ID);
    expect(hasCall(calls, "rpc", "confirm_settlement_atomic")).toBe(true);
  });

  it("delegates delete to delete_settlement_atomic", async () => {
    const calls = mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: MOCK_SETTLEMENT, error: null },
    ]);
    const response = await settlementsController.remove({
      groupId: GROUP_ID,
      settlementId: SETTLEMENT_ID,
    });

    expect(response.data.settlementId).toBe(SETTLEMENT_ID);
    expect(typeof response.data.deletedAt).toBe("string");
    expect(hasCall(calls, "rpc", "delete_settlement_atomic")).toBe(true);
  });
});

describe("billingCyclesController", () => {
  it("lists billing cycles and propagates RecordNotFoundError", async () => {
    mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: [MOCK_CYCLE], error: null },
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    const first = await billingCyclesController.list({ groupId: GROUP_ID });
    expect(first.data).toHaveLength(1);
    expect(first.data[0].id).toBe(CYCLE_ID);

    await expect(
      billingCyclesController.list({ groupId: GROUP_ID }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it("delegates close to close_billing_cycle_atomic using billingCycleAnchorDay and returns CloseBillingCycleResource", async () => {
    const anchoredCycle: BillingCycle = {
      ...MOCK_CYCLE,
      period_start: "2026-12-15",
      period_end: "2027-01-14",
    };
    const calls = mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      {
        data: {
          billing_cycle_id: CYCLE_ID,
          auto_settlements_created: 1,
          locked_expense_count: 4,
        },
        error: null,
      },
      { data: anchoredCycle, error: null },
    ]);
    const response = await billingCyclesController.close({
      groupId: GROUP_ID,
      cycleSlug: "2026-12",
      billingCycleAnchorDay: 15,
    });

    expect(response.data.billingCycle.id).toBe(CYCLE_ID);
    expect(response.data.lockedExpenseCount).toBe(4);
    const rpcCall = calls.find(
      (c) => c.method === "rpc" && c.args[0] === "close_billing_cycle_atomic",
    );
    expect(rpcCall?.args[1]).toMatchObject({
      p_group_id: GROUP_ID,
      p_period_start: "2026-12-15",
      p_period_end: "2027-01-14",
    });
  });

  it("throws RecordNotFoundError when close_billing_cycle_atomic reports missing group", async () => {
    mockClientWith([
      { data: MOCK_ADMIN_MEMBER, error: null },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    await expect(
      billingCyclesController.close({
        groupId: GROUP_ID,
        cycleSlug: "2026-12",
      }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });
});
