import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_METHOD,
  type Expense,
  type GroupMember,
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

import { expensesController } from "@/controllers/expenses.controller";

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
  "upsert",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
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

const GROUP_EUR = "11111111-1111-4111-8111-111111111199";
const USER_1 = "22222222-2222-4222-8222-222222222221";
const USER_2 = "22222222-2222-4222-8222-222222222222";
const TS = "2026-12-23T12:00:00.000Z";

const MEMBER_1: GroupMember = {
  group_id: GROUP_EUR,
  user_id: USER_1,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const MEMBER_2: GroupMember = {
  group_id: GROUP_EUR,
  user_id: USER_2,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const EUR_EXPENSE: Expense = {
  id: "33333333-3333-4333-8333-333333333399",
  group_id: GROUP_EUR,
  created_by: USER_1,
  paid_by: USER_1,
  description: "Paris Cafe",
  category: "Dining & Social",
  expense_date: "2026-12-23",
  amount_cents: 2500,
  currency: "EUR",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: USER_1, share_cents: 1250 },
    { user_id: USER_2, share_cents: 1250 },
  ],
  receipt_url: null,
  is_locked: false,
  deleted_at: null,
  created_at: TS,
  updated_at: TS,
};

describe("expensesController.create currency handling (P0001 regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_1);
  });

  it("passes p_currency: null when currency is omitted so create_expense_atomic coalesces to group base_currency", async () => {
    const wrapped = createWrappedMockClient([
      { data: MEMBER_1, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      { data: EUR_EXPENSE, error: null },
      { data: [], error: null },
    ]);
    getClientMock.mockResolvedValue(wrapped.client);

    const res = await expensesController.create({
      groupId: GROUP_EUR,
      description: "Paris Cafe",
      category: "Dining & Social",
      amountCents: 2500,
    });

    const rpcCall = wrapped.calls.find(
      (c) => c.method === "rpc" && c.args[0] === "create_expense_atomic",
    );
    expect(rpcCall?.args[1]).toMatchObject({
      p_group_id: GROUP_EUR,
      p_currency: null,
    });
    expect(res.data.currency).toBe("EUR");
  });

  it("still normalizes and forwards an explicit currency code", async () => {
    const wrapped = createWrappedMockClient([
      { data: MEMBER_1, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      { data: EUR_EXPENSE, error: null },
      { data: [], error: null },
    ]);
    getClientMock.mockResolvedValue(wrapped.client);

    await expensesController.create({
      groupId: GROUP_EUR,
      description: "Paris Cafe",
      category: "Dining & Social",
      amountCents: 2500,
      currency: "  eur  ",
    });

    const rpcCall = wrapped.calls.find(
      (c) => c.method === "rpc" && c.args[0] === "create_expense_atomic",
    );
    expect(rpcCall?.args[1]).toMatchObject({
      p_group_id: GROUP_EUR,
      p_currency: "EUR",
    });
  });
});
