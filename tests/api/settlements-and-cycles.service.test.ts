import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  BILLING_CYCLE_STATUS,
  PAYMENT_RAIL,
  SETTLEMENT_STATUS,
  type BillingCycle,
  type Settlement,
} from "@/types";

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getClient: getClientMock },
}));

import { billingCyclesService } from "@/services/billing-cycles.service";
import { settlementsService } from "@/services/settlements.service";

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

const mockClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("settlementsService", () => {
  it("lists settlements with DB-level range pagination and cycle filtering", async () => {
    const calls = mockClientWith([
      { data: [MOCK_SETTLEMENT], error: null, count: 12 },
    ]);
    const result = await settlementsService.list({
      groupId: GROUP_ID,
      cycleSlug: "2026-12",
      page: 2,
      pageSize: 5,
    });

    expect(result).toEqual({ settlements: [MOCK_SETTLEMENT], totalCount: 12 });
    expect(hasCall(calls, "from", "settlements")).toBe(true);
    expect(hasCall(calls, "range", 5, 9)).toBe(true);
    expect(hasCall(calls, "gte", "settled_at")).toBe(true);
    expect(hasCall(calls, "lt", "settled_at")).toBe(true);
  });

  it("gets a single settlement by id and optional groupId", async () => {
    const calls = mockClientWith([{ data: MOCK_SETTLEMENT, error: null }]);
    const result = await settlementsService.getById(SETTLEMENT_ID, GROUP_ID);

    expect(result).toEqual(MOCK_SETTLEMENT);
    expect(hasCall(calls, "eq", "id")).toBe(true);
    expect(hasCall(calls, "eq", "group_id")).toBe(true);
    expect(hasCall(calls, "single")).toBe(true);
  });
});

describe("billingCyclesService", () => {
  it("lists billing cycles for a group ordered by period_start desc", async () => {
    const calls = mockClientWith([{ data: [MOCK_CYCLE], error: null }]);
    const result = await billingCyclesService.listByGroup(GROUP_ID);

    expect(result).toEqual([MOCK_CYCLE]);
    expect(hasCall(calls, "from", "billing_cycles")).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.method === "order" &&
          c.args[0] === "period_start" &&
          (c.args[1] as { ascending: boolean }).ascending === false,
      ),
    ).toBe(true);
  });

  it("fetches open billing cycle for a group using BILLING_CYCLE_STATUS.OPEN", async () => {
    const openCycle: BillingCycle = {
      ...MOCK_CYCLE,
      status: BILLING_CYCLE_STATUS.OPEN,
      closed_by: null,
      closed_at: null,
    };
    const calls = mockClientWith([{ data: openCycle, error: null }]);
    const result = await billingCyclesService.getOpenByGroup(GROUP_ID);

    expect(result).toEqual(openCycle);
    expect(hasCall(calls, "eq", "status", BILLING_CYCLE_STATUS.OPEN)).toBe(
      true,
    );
  });
});
