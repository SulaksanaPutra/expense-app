import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computePerGroupDebtEdges } from "@/services/engines/debt-simplification";
import { evaluateExpenseLockAndSettlement } from "@/services/engines/expense-ledger";
import type { Expense, Settlement } from "@/types";

const getUserMock = vi.fn();

const GRP_USD = "11111111-1111-4111-8111-111111111101";
const GRP_JPY = "11111111-1111-4111-8111-111111111102";
const GRP_ARCHIVED = "11111111-1111-4111-8111-111111111103";

interface InMemoryGroupRow {
  id: string;
  name: string;
  slug: string;
  group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  default_split_mode: "EQUAL" | "CUSTOM_RATIOS";
  simplify_debts: boolean;
  operational_budget_cents: number | null;
  billing_cycle_anchor_day: number;
}

interface InMemoryMemberRow {
  group_id: string;
  user_id: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "FORMER_MEMBER";
  share_percentage: number;
  joined_at: string;
}

interface InMemoryExpenseRow {
  id: string;
  group_id: string;
  created_by: string;
  paid_by: string;
  description: string;
  category: string;
  expense_date: string;
  amount_cents: number;
  currency: string;
  original_amount_cents: number | null;
  original_currency: string | null;
  exchange_rate: number | null;
  exchange_rate_source: "API" | "MANUAL_OVERRIDE" | null;
  split_method: "EQUAL" | "PERCENTAGE" | "EXACT";
  split_breakdown: Array<{
    user_id: string;
    share_cents: number;
    percentage?: number;
  }>;
  receipt_url: string | null;
  is_recurring_generated: boolean;
  recurring_rule_id: string | null;
  adjustment_for_expense_id: string | null;
  is_locked: boolean;
  deleted_at: string | null;
}

interface InMemorySettlementRow {
  id: string;
  group_id: string;
  payer_id: string;
  recipient_id: string;
  amount_cents: number;
  currency: string;
  payment_rail: "VENMO" | "ZELLE" | "CASH_APP" | "BANK_SETTLEMENT" | "APPLE_CARD" | "CASH" | "OTHER";
  settlement_handle_id?: string | null;
  status: "PENDING_CONFIRMATION" | "CONFIRMED";
  settled_at: string;
}

interface InMemoryDb {
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  expenses: InMemoryExpenseRow[];
  settlements: InMemorySettlementRow[];
  settlement_handles: Array<{ id: string; user_id: string; provider: string; handle: string }>;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter = {
    col: string;
    val: unknown;
    op: "eq" | "in" | "is";
  };

  function filterRows<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "in" && Array.isArray(f.val)) {
          return f.val.includes(value);
        }
        return value === f.val;
      }),
    );
  }

  function makeTable<T extends object>(rows: T[], prefix: string) {
    return {
      select: () => {
        const filters: Filter[] = [];
        let orderCol: string | null = null;
        let orderAsc = true;

        const run = async () => {
          let result = filterRows(rows, filters).map((r) => ({ ...r }));
          if (orderCol) {
            const col = orderCol;
            result = result.sort((a, b) => {
              const av = String((a as Record<string, unknown>)[col] ?? "");
              const bv = String((b as Record<string, unknown>)[col] ?? "");
              return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          return { data: result, error: null };
        };

        const builder = {
          eq: (col: string, val: unknown) => {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          in: (col: string, val: unknown[]) => {
            filters.push({ col, val, op: "in" });
            return builder;
          },
          is: (col: string, val: unknown) => {
            filters.push({ col, val, op: "is" });
            return builder;
          },
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending ?? true;
            return builder;
          },
          maybeSingle: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          single: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            run().then(onFulfilled),
        };
        return builder;
      },
      insert: (row: Partial<T>) => {
        const stored = {
          id: `${prefix}-${rows.length + 1}`,
          settled_at: new Date().toISOString(),
          ...row,
        } as T;
        rows.push(stored);
        return {
          select: () => ({
            maybeSingle: async () => ({ data: { ...stored }, error: null }),
            single: async () => ({ data: { ...stored }, error: null }),
          }),
          then: (onFulfilled: (val: { error: null }) => unknown) =>
            Promise.resolve({ error: null }).then(onFulfilled),
        };
      },
      update: (patch: Partial<T>) => {
        const filters: Filter[] = [];
        const apply = async () => {
          const matched = filterRows(rows, filters);
          for (const item of matched) {
            Object.assign(item, patch);
          }
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        };
        const builder = {
          eq: (col: string, val: unknown) => {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          is: (col: string, val: unknown) => {
            filters.push({ col, val, op: "is" });
            return builder;
          },
          select: () => ({
            maybeSingle: () => apply(),
            single: () => apply(),
          }),
        };
        return builder;
      },
    };
  }

  return {
    auth: {
      getUser: getUserMock,
    },
    from: (table: keyof InMemoryDb) => {
      switch (table) {
        case "groups":
          return makeTable(db.groups, "grp");
        case "group_members":
          return makeTable(db.group_members, "gm");
        case "expenses":
          return makeTable(db.expenses, "exp");
        case "settlements":
          return makeTable(db.settlements, "set");
        case "settlement_handles":
          return makeTable(db.settlement_handles, "hdl");
        default:
          return makeTable([], "other");
      }
    },
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => createInMemorySupabase(activeDb)),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: vi.fn(),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Issue #82 — Settlement API, partial/full math, watermark locking & FORMER_MEMBER permissions", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    getUserMock.mockReset();

    activeDb = {
      groups: [
        {
          id: GRP_USD,
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          simplify_debts: true,
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
        },
        {
          id: GRP_JPY,
          name: "Tokyo Trip",
          slug: "tokyo-trip",
          group_type: "TRIP",
          status: "ACTIVE",
          base_currency: "JPY",
          default_split_mode: "EQUAL",
          simplify_debts: true,
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
        },
        {
          id: GRP_ARCHIVED,
          name: "Archived Trip",
          slug: "archived-trip",
          group_type: "TRIP",
          status: "ARCHIVED",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          simplify_debts: true,
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
        },
      ],
      group_members: [
        { group_id: GRP_USD, user_id: "u-alex", role: "ADMIN", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-01T00:00:00Z" },
        { group_id: GRP_USD, user_id: "u-elena", role: "MEMBER", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-02T00:00:00Z" },
        { group_id: GRP_USD, user_id: "u-marcus", role: "MEMBER", status: "FORMER_MEMBER", share_percentage: 0, joined_at: "2026-10-03T00:00:00Z" },
        { group_id: GRP_JPY, user_id: "u-alex", role: "ADMIN", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-01T00:00:00Z" },
        { group_id: GRP_JPY, user_id: "u-outsider", role: "MEMBER", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-02T00:00:00Z" },
        { group_id: GRP_ARCHIVED, user_id: "u-alex", role: "ADMIN", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-01T00:00:00Z" },
        { group_id: GRP_ARCHIVED, user_id: "u-elena", role: "MEMBER", status: "ACTIVE", share_percentage: 50, joined_at: "2026-10-02T00:00:00Z" },
      ],
      expenses: [
        {
          id: "exp-1",
          group_id: GRP_USD,
          created_by: "u-alex",
          paid_by: "u-alex",
          description: "Groceries",
          category: "Groceries",
          expense_date: "2026-11-10T12:00:00.000Z",
          amount_cents: 10000,
          currency: "USD",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: "u-alex", share_cents: 5000 },
            { user_id: "u-elena", share_cents: 5000 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
      ],
      settlements: [],
      settlement_handles: [
        { id: "hdl-alex-zelle", user_id: "u-alex", provider: "ZELLE", handle: "alex@zelle" },
        { id: "hdl-elena-venmo", user_id: "u-elena", provider: "VENMO", handle: "@elena" },
      ],
    };
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnonKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnonKey;
    if (originalServiceRoleKey === undefined)
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceRoleKey;
  });

  it("computes partial vs full settlement debt reduction and watermark locking", () => {
    const exp: Expense = {
      ...activeDb.expenses[0],
      created_at: "2026-11-10T12:00:00.000Z",
      updated_at: "2026-11-10T12:00:00.000Z",
    };

    const partialSettlement: Settlement = {
      id: "set-1",
      group_id: GRP_USD,
      payer_id: "u-elena",
      recipient_id: "u-alex",
      amount_cents: 2000,
      currency: "USD",
      payment_rail: "VENMO",
      settlement_handle_id: null,
      status: "CONFIRMED",
      confirmed_by: "u-alex",
      confirmed_at: "2026-11-15T12:00:00.000Z",
      settled_at: "2026-11-15T12:00:00.000Z",
    };

    const edgesAfterPartial = computePerGroupDebtEdges({
      group: {
        id: GRP_USD,
        name: "Apt 4B",
        base_currency: "USD",
        members: [
          { userId: "u-alex", name: "Alex" },
          { userId: "u-elena", name: "Elena" },
        ],
      },
      expenses: [exp],
      settlements: [partialSettlement],
    });
    expect(edgesAfterPartial).toHaveLength(1);
    expect(edgesAfterPartial[0].amountCents).toBe(3000);

    const lockEval = evaluateExpenseLockAndSettlement({
      expense: exp,
      currentUserId: "u-elena",
      billingCycles: [],
      settlements: [partialSettlement],
    });
    expect(lockEval.isSettledByWatermark).toBe(true);
    expect(lockEval.isLocked).toBe(true);
  });

  it("lists settlements via GET /api/settlements and enforces FORMER_MEMBER/validation guards", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-marcus", email: "marcus@example.com" } },
      error: null,
    });

    const listRes = await app.request(
      `http://localhost:3000/api/settlements?groupId=${GRP_USD}`,
    );
    expect(listRes.status).toBe(200);

    const blockedExpRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          description: "Unauthorized Expense",
          category: "General",
          amountCents: 1500,
        }),
      },
    );
    expect(blockedExpRes.status).toBe(403);

    const thirdPartyFormerRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          payerId: "u-elena",
          recipientId: "u-alex",
          amountCents: 2500,
          paymentRail: "VENMO",
        }),
      },
    );
    expect(thirdPartyFormerRes.status).toBe(403);

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    const crossGroupRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          payerId: "u-outsider",
          recipientId: "u-alex",
          amountCents: 1000,
          paymentRail: "CASH",
        }),
      },
    );
    expect(crossGroupRes.status).toBe(400);

    const floatRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          payerId: "u-elena",
          recipientId: "u-alex",
          amountCents: 12.5,
          paymentRail: "VENMO",
        }),
      },
    );
    expect(floatRes.status).toBe(400);

    const railRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          payerId: "u-elena",
          recipientId: "u-alex",
          amountCents: 1000,
          paymentRail: "CRYPTO",
        }),
      },
    );
    expect(railRes.status).toBe(400);

    const jpyRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_JPY,
          payerId: "u-outsider",
          recipientId: "u-alex",
          amountCents: 4500,
          paymentRail: "CASH",
        }),
      },
    );
    expect(jpyRes.status).toBe(201);
    const jpyJson = (await jpyRes.json()) as {
      data: { currency: string; amountCents: number };
    };
    expect(jpyJson.data.currency).toBe("JPY");
    expect(jpyJson.data.amountCents).toBe(4500);

    const archivedRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_ARCHIVED,
          payerId: "u-elena",
          recipientId: "u-alex",
          amountCents: 1000,
          paymentRail: "OTHER",
        }),
      },
    );
    expect(archivedRes.status).toBe(409);
  });

  it("enforces debtor PENDING_CONFIRMATION vs creditor CONFIRMED settlement recording and preserves settlementHandleId", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-elena", email: "elena@example.com" } },
      error: null,
    });
    const debtorPendingRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          payerId: "u-elena",
          recipientId: "u-alex",
          amountCents: 5000,
          paymentRail: "ZELLE",
          settlementHandleId: "hdl-alex-zelle",
        }),
      },
    );
    expect(debtorPendingRes.status).toBe(201);
    expect(
      ((await debtorPendingRes.json()) as { data: { status: string } }).data.status,
    ).toBe("PENDING_CONFIRMATION");

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });
    const okRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          payerId: "u-elena",
          recipientId: "u-alex",
          amountCents: 5000,
          paymentRail: "ZELLE",
          settlementHandleId: "hdl-alex-zelle",
        }),
      },
    );
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as {
      data: { paymentRail: string; settlementHandleId: string };
    };
    expect(okJson.data.paymentRail).toBe("ZELLE");
    expect(okJson.data.settlementHandleId).toBe("hdl-alex-zelle");

    const samePartyRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_USD,
          payerId: "u-alex",
          recipientId: "u-alex",
          amountCents: 5000,
          paymentRail: "VENMO",
        }),
      },
    );
    expect(samePartyRes.status).toBe(400);
  });
});
