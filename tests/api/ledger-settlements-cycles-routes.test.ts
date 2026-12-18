// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SETTLEMENT_STATUS,
  SPLIT_MODE,
} from "@/types";

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";
const GRP_1 = "22222222-2222-4222-8222-222222222201";
const SET_1 = "44444444-4444-4444-8444-444444444401";
const CYC_1 = "55555555-5555-4555-8555-555555555501";
const TS = "2026-12-05T12:00:00.000Z";

const {
  listSettlementsMock,
  confirmSettlementAtomicMock,
  listBillingCyclesMock,
  getBillingCycleByIdMock,
  closeBillingCycleAtomicMock,
  getUserIdMock,
  getClientMock,
} = vi.hoisted(() => ({
  listSettlementsMock: vi.fn(),
  confirmSettlementAtomicMock: vi.fn(),
  listBillingCyclesMock: vi.fn(),
  getBillingCycleByIdMock: vi.fn(),
  closeBillingCycleAtomicMock: vi.fn(),
  getUserIdMock: vi.fn(),
  getClientMock: vi.fn(),
}));

vi.mock("@/services/settlements.service", () => ({
  settlementsService: {
    list: listSettlementsMock,
    listByGroup: listSettlementsMock,
  },
}));

vi.mock("@/services/billing-cycles.service", () => ({
  billingCyclesService: {
    listByGroup: listBillingCyclesMock,
    getById: getBillingCycleByIdMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    confirmSettlementAtomic: confirmSettlementAtomicMock,
    closeBillingCycleAtomic: closeBillingCycleAtomicMock,
  },
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
    getClient: getClientMock,
    resolveRateLimitActorKey: vi.fn(() => Promise.resolve(U_ALEX)),
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

import { app } from "@/app/api/[[...route]]/route";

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

function createTableMockClient(tableRows: Record<string, unknown[]>) {
  return wrapSupabaseClient({
    from: vi.fn((table: string) => {
      let isSingle = false;
      const builder: Record<string, unknown> = Object.fromEntries(
        BUILDER_METHODS.map((m) => [
          m,
          vi.fn(() => {
            if (m === "single" || m === "maybeSingle") {
              isSingle = true;
            }
            return builder;
          }),
        ]),
      );
      builder.then = (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (r: unknown) => unknown,
      ) => {
        const rows = tableRows[table] ?? [];
        const result = isSingle
          ? rows.length > 0
            ? { data: rows[0], error: null }
            : { data: null, error: { code: "PGRST116", message: "No rows" } }
          : { data: rows, error: null, count: rows.length };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      };
      return builder;
    }),
    rpc: vi.fn(),
  });
}

const SAMPLE_GROUP = {
  id: GRP_1,
  name: "Apt 4B",
  slug: "apt-4b",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  operational_budget_cents: 200_000,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: false,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "tok-1",
  invite_token_version: 1,
  created_by: U_ALEX,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_SETTLEMENT = {
  id: SET_1,
  group_id: GRP_1,
  payer_id: U_ELENA,
  recipient_id: U_ALEX,
  amount_cents: 5_000,
  currency: "USD",
  payment_rail: PAYMENT_RAIL.VENMO,
  settlement_handle_id: null,
  status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
  confirmed_by: null,
  confirmed_at: null,
  settled_at: TS,
};

const SAMPLE_CYCLE = {
  id: CYC_1,
  group_id: GRP_1,
  period_start: "2026-12-01",
  period_end: "2026-12-31",
  status: "CLOSED" as const,
  closed_by: U_ALEX,
  closed_at: TS,
  created_at: TS,
};

describe("Ledger Settlements & Billing Cycles Hono Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(U_ALEX);
    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [
          {
            id: U_ALEX,
            full_name: "Alex Rivera",
            email: "alex@example.com",
            phone_number: null,
            phone_verified: false,
            timezone: "UTC",
            base_currency: "USD",
            display_currency: "USD",
            personal_share_cap_cents: null,
            created_at: TS,
            updated_at: TS,
          },
          {
            id: U_ELENA,
            full_name: "Elena Rostova",
            email: "elena@example.com",
            phone_number: null,
            phone_verified: false,
            timezone: "UTC",
            base_currency: "USD",
            display_currency: "USD",
            personal_share_cap_cents: null,
            created_at: TS,
            updated_at: TS,
          },
        ],
        groups: [SAMPLE_GROUP],
        group_members: [
          {
            group_id: GRP_1,
            user_id: U_ALEX,
            role: MEMBER_ROLE.ADMIN,
            status: MEMBER_STATUS.ACTIVE,
            share_percentage: 50,
            share_units: 1,
            joined_at: TS,
          },
          {
            group_id: GRP_1,
            user_id: U_ELENA,
            role: MEMBER_ROLE.MEMBER,
            status: MEMBER_STATUS.ACTIVE,
            share_percentage: 50,
            share_units: 1,
            joined_at: TS,
          },
        ],
      }),
    );
    listSettlementsMock.mockResolvedValue({
      settlements: [SAMPLE_SETTLEMENT],
      totalCount: 1,
    });
    confirmSettlementAtomicMock.mockResolvedValue({
      ...SAMPLE_SETTLEMENT,
      status: SETTLEMENT_STATUS.CONFIRMED,
      confirmed_by: U_ALEX,
      confirmed_at: TS,
    });
    listBillingCyclesMock.mockResolvedValue([]);
    getBillingCycleByIdMock.mockResolvedValue(SAMPLE_CYCLE);
    closeBillingCycleAtomicMock.mockResolvedValue({
      billingCycleId: CYC_1,
      lockedExpenseCount: 1,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles settlements and billing-cycles routes", async () => {
    const listRes = await app.request(`/api/settlements?groupId=${GRP_1}`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      data: Array<{ id: string }>;
    };
    expect(listBody.data).toHaveLength(1);
    expect(listBody.data[0].id).toBe(SET_1);

    const confirmRes = await app.request(
      `/api/settlements/${SET_1}/confirm?groupId=${GRP_1}`,
      { method: "POST" },
    );
    expect(confirmRes.status).toBe(200);

    const closeRes = await app.request("/api/billing-cycles/close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_1, cycleSlug: "2026-12" }),
    });
    expect(closeRes.status).toBe(200);
    const closeBody = (await closeRes.json()) as {
      data: { billingCycle: { id: string }; lockedExpenseCount: number };
    };
    expect(closeBody.data.billingCycle.id).toBe(CYC_1);
    expect(closeBody.data.lockedExpenseCount).toBe(1);
  });
});
