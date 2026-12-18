import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";
const U_ALEX = "22222222-2222-4222-8222-222222222201";
const U_ELENA = "22222222-2222-4222-8222-222222222202";
const U_MARCUS = "22222222-2222-4222-8222-222222222203";
const EXP_ELENA_1 = "33333333-3333-4333-8333-333333333301";
const EXP_LOCKED_COL = "33333333-3333-4333-8333-333333333302";
const EXP_CLOSED_CYCLE = "33333333-3333-4333-8333-333333333303";

interface InMemoryUserRow {
  id: string;
  email: string;
  full_name: string;
  base_currency: string;
  personal_share_cap_cents: number | null;
  instant_settlement_tag: string | null;
}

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
  created_at: string;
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
  created_at: string;
  updated_at: string;
}

interface InMemoryRevisionRow {
  id: string;
  expense_id: string;
  updated_by: string;
  old_snapshot: Record<string, unknown>;
  new_snapshot: Record<string, unknown>;
  created_at: string;
}

interface InMemoryNotificationRow {
  id: string;
  user_id: string;
  group_id: string | null;
  actor_id: string | null;
  expense_id: string | null;
  revision_id: string | null;
  type: string;
  title: string;
  description: string;
  delta_cents: number | null;
  currency: string | null;
  href: string | null;
  is_read: boolean;
  created_at: string;
}

interface InMemoryBillingCycleRow {
  id: string;
  group_id: string;
  period_start: string;
  period_end: string;
  status: "OPEN" | "CLOSED";
}

interface InMemorySettlementRow {
  id: string;
  group_id: string;
  payer_id: string;
  recipient_id: string;
  amount_cents: number;
  currency: string;
  payment_rail: "VENMO" | "APPLE_CARD" | "CASH" | "OTHER";
  status: "CONFIRMED" | "PENDING_CONFIRMATION";
  settled_at: string;
}

interface InMemoryDb {
  users: InMemoryUserRow[];
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  expenses: InMemoryExpenseRow[];
  expense_revisions: InMemoryRevisionRow[];
  notifications: InMemoryNotificationRow[];
  billing_cycles: InMemoryBillingCycleRow[];
  settlements: InMemorySettlementRow[];
  group_audit_logs: Array<Record<string, unknown>>;
}

function computeActiveUserNetCents(
  expenses: InMemoryExpenseRow[],
  userId: string,
): number {
  let net = 0;
  for (const exp of expenses) {
    if (exp.deleted_at) continue;
    if (exp.paid_by === userId) net += exp.amount_cents;
    const share =
      exp.split_breakdown.find((s) => s.user_id === userId)?.share_cents ?? 0;
    net -= share;
  }
  return net;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter =
    | { op: "eq" | "neq" | "in"; col: string; val: unknown }
    | { op: "ilike"; col: string; val: string }
    | { op: "is"; col: string; val: null }
    | { op: "or"; expr: string };

  function filterRows<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const rec = row as Record<string, unknown>;
        if (f.op === "eq") return rec[f.col] === f.val;
        if (f.op === "neq") return rec[f.col] !== f.val;
        if (f.op === "in" && Array.isArray(f.val))
          return f.val.includes(rec[f.col]);
        if (f.op === "is") return rec[f.col] === f.val;
        if (f.op === "ilike") {
          const needle = f.val.replace(/%/g, "").toLowerCase();
          return String(rec[f.col] ?? "")
            .toLowerCase()
            .includes(needle);
        }
        if (f.op === "or") {
          const match = /%([^%]+)%/.exec(f.expr);
          if (!match) return true;
          const needle = match[1].toLowerCase();
          return (
            String(rec.description ?? "")
              .toLowerCase()
              .includes(needle) ||
            String(rec.category ?? "")
              .toLowerCase()
              .includes(needle)
          );
        }
        return true;
      }),
    );
  }

  function makeTable<T extends object>(rows: T[], prefix: string) {
    return {
      select() {
        const filters: Filter[] = [];
        const run = async () => ({
          data: filterRows(rows, filters).map((r) => ({ ...r })),
          error: null,
        });
        const builder = {
          eq(col: string, val: unknown) {
            filters.push({ op: "eq", col, val });
            return builder;
          },
          neq(col: string, val: unknown) {
            filters.push({ op: "neq", col, val });
            return builder;
          },
          in(col: string, val: unknown[]) {
            filters.push({ op: "in", col, val });
            return builder;
          },
          is(col: string, val: null) {
            filters.push({ op: "is", col, val });
            return builder;
          },
          ilike(col: string, val: string) {
            filters.push({ op: "ilike", col, val });
            return builder;
          },
          or(expr: string) {
            filters.push({ op: "or", expr });
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return builder;
          },
          range() {
            return builder;
          },
          async single() {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          async maybeSingle() {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then(cb: (v: { data: T[]; error: null }) => unknown) {
            return run().then(cb);
          },
        };
        return builder;
      },
      insert(payload: Partial<T> | Array<Partial<T>>) {
        const items = Array.isArray(payload) ? payload : [payload];
        const created = items.map((item, i) => {
          const rec = item as Record<string, unknown>;
          const row = {
            id: rec.id ?? `${prefix}-${rows.length + i + 1}`,
            created_at: new Date().toISOString(),
            ...rec,
          } as unknown as T;
          rows.push(row);
          return { ...row };
        });
        return {
          select: () => ({
            maybeSingle: async () => ({
              data: created[0] ?? null,
              error: null,
            }),
            single: async () => ({ data: created[0] ?? null, error: null }),
          }),
          then: (cb: (v: { data: T[]; error: null }) => unknown) =>
            Promise.resolve({ data: created, error: null }).then(cb),
        };
      },
      update(patch: Partial<T>) {
        const filters: Filter[] = [];
        const apply = () => {
          const matched = filterRows(rows, filters);
          for (const item of matched) Object.assign(item, patch);
          return matched;
        };
        const builder = {
          eq(col: string, val: unknown) {
            filters.push({ op: "eq", col, val });
            return builder;
          },
          in(col: string, val: unknown[]) {
            filters.push({ op: "in", col, val });
            return builder;
          },
          is(col: string, val: null) {
            filters.push({ op: "is", col, val });
            return builder;
          },
          select: () => ({
            maybeSingle: async () => ({
              data: apply()[0] ?? null,
              error: null,
            }),
            single: async () => ({ data: apply()[0] ?? null, error: null }),
          }),
          then: (cb: (v: { data: T[]; error: null }) => unknown) =>
            Promise.resolve({ data: apply(), error: null }).then(cb),
        };
        return builder;
      },
    };
  }

  const isExpenseLocked = (exp: InMemoryExpenseRow): boolean => {
    if (exp.is_locked) return true;
    const expDate = exp.expense_date.slice(0, 10);
    const inClosedCycle = db.billing_cycles.some(
      (bc) =>
        bc.group_id === exp.group_id &&
        bc.status === "CLOSED" &&
        expDate >= bc.period_start &&
        expDate <= bc.period_end,
    );
    if (inClosedCycle) return true;
    const hasWatermark = db.settlements.some(
      (s) =>
        s.group_id === exp.group_id &&
        s.status === "CONFIRMED" &&
        s.settled_at >= exp.expense_date,
    );
    return hasWatermark;
  };

  return {
    auth: { getUser: getUserMock },
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "update_expense_atomic") {
        const exp = db.expenses.find(
          (e) =>
            e.id === args.p_expense_id &&
            e.group_id === args.p_group_id &&
            e.deleted_at === null,
        );
        if (!exp) {
          return {
            data: null,
            error: { code: "P0002", message: "EXPENSE_NOT_FOUND" },
          };
        }
        if (isExpenseLocked(exp)) {
          return {
            data: null,
            error: { code: "P0001", message: "EXPENSE_LOCKED" },
          };
        }
        if (args.p_paid_by != null) exp.paid_by = String(args.p_paid_by);
        if (args.p_description != null)
          exp.description = String(args.p_description);
        if (args.p_category != null) exp.category = String(args.p_category);
        if (args.p_expense_date != null)
          exp.expense_date = String(args.p_expense_date);
        if (args.p_amount_cents != null)
          exp.amount_cents = Number(args.p_amount_cents);
        if (args.p_currency != null) exp.currency = String(args.p_currency);
        if (args.p_split_method != null) {
          exp.split_method = String(
            args.p_split_method,
          ) as InMemoryExpenseRow["split_method"];
        }
        if (args.p_split_breakdown != null) {
          exp.split_breakdown =
            args.p_split_breakdown as InMemoryExpenseRow["split_breakdown"];
        }
        if (args.p_clear_receipt_url === true) exp.receipt_url = null;
        else if (args.p_receipt_url != null)
          exp.receipt_url = String(args.p_receipt_url);
        exp.updated_at = new Date().toISOString();
        return { data: { ...exp }, error: null };
      }
      if (fn === "delete_expense_atomic") {
        const exp = db.expenses.find(
          (e) =>
            e.id === args.p_expense_id &&
            e.group_id === args.p_group_id &&
            e.deleted_at === null,
        );
        if (!exp) {
          return {
            data: null,
            error: { code: "P0002", message: "EXPENSE_NOT_FOUND" },
          };
        }
        if (isExpenseLocked(exp)) {
          return {
            data: null,
            error: { code: "P0001", message: "EXPENSE_LOCKED" },
          };
        }
        exp.deleted_at = new Date().toISOString();
        return { data: { ...exp }, error: null };
      }
      return { data: null, error: null };
    },
    from: (table: keyof InMemoryDb) =>
      makeTable(db[table] as unknown as object[], table),
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/auth/guards")>(
      "@/lib/auth/guards",
    );
  return {
    ...actual,
    hasSupabaseEnv: () => true,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
  createWrappedClient: async () =>
    wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => createInMemorySupabase(activeDb),
  createWrappedAdminClient: () =>
    wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Expense Revision, Locking & Soft Delete APIs", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    getUserMock.mockReset();

    activeDb = {
      users: [
        {
          id: U_ALEX,
          email: "alex@example.com",
          full_name: "Alex Rivera",
          base_currency: "USD",
          personal_share_cap_cents: null,
          instant_settlement_tag: null,
        },
        {
          id: U_ELENA,
          email: "elena@example.com",
          full_name: "Elena Rostova",
          base_currency: "USD",
          personal_share_cap_cents: null,
          instant_settlement_tag: null,
        },
        {
          id: U_MARCUS,
          email: "marcus@example.com",
          full_name: "Marcus Vance",
          base_currency: "USD",
          personal_share_cap_cents: null,
          instant_settlement_tag: null,
        },
      ],
      groups: [
        {
          id: GRP_APT4B,
          name: "Apt 4B",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          simplify_debts: true,
          operational_budget_cents: 300000,
          billing_cycle_anchor_day: 1,
          created_at: "2026-09-01T00:00:00.000Z",
        },
      ],
      group_members: [
        {
          group_id: GRP_APT4B,
          user_id: U_ALEX,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 33.34,
          joined_at: "2026-09-01T00:00:00.000Z",
        },
        {
          group_id: GRP_APT4B,
          user_id: U_ELENA,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 33.33,
          joined_at: "2026-09-02T00:00:00.000Z",
        },
        {
          group_id: GRP_APT4B,
          user_id: U_MARCUS,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 33.33,
          joined_at: "2026-09-03T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: EXP_ELENA_1,
          group_id: GRP_APT4B,
          created_by: U_ELENA,
          paid_by: U_ELENA,
          description: "Trader Joe's",
          category: "Groceries & Food",
          expense_date: "2026-11-20T12:00:00.000Z",
          amount_cents: 12000,
          currency: "USD",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: U_ALEX, share_cents: 4000, percentage: 33.33 },
            { user_id: U_ELENA, share_cents: 4000, percentage: 33.34 },
            { user_id: U_MARCUS, share_cents: 4000, percentage: 33.33 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
          created_at: "2026-11-20T12:00:00.000Z",
          updated_at: "2026-11-20T12:00:00.000Z",
        },
        {
          id: EXP_LOCKED_COL,
          group_id: GRP_APT4B,
          created_by: U_ELENA,
          paid_by: U_ELENA,
          description: "Locked Electricity",
          category: "Utilities",
          expense_date: "2026-11-18T12:00:00.000Z",
          amount_cents: 9000,
          currency: "USD",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: U_ALEX, share_cents: 3000, percentage: 33.33 },
            { user_id: U_ELENA, share_cents: 3000, percentage: 33.34 },
            { user_id: U_MARCUS, share_cents: 3000, percentage: 33.33 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: true,
          deleted_at: null,
          created_at: "2026-11-18T12:00:00.000Z",
          updated_at: "2026-11-18T12:00:00.000Z",
        },
      ],
      expense_revisions: [],
      notifications: [],
      billing_cycles: [
        {
          id: "bc-oct",
          group_id: GRP_APT4B,
          period_start: "2026-10-01",
          period_end: "2026-10-31",
          status: "CLOSED",
        },
      ],
      settlements: [],
      group_audit_logs: [],
    };
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnonKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnonKey;
  });

  it("blocks edits and soft-deletes on locked expenses (is_locked, closed billing cycle, or settlement watermark) with 409 EXPENSE_LOCKED", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ELENA, email: "elena@example.com" } },
      error: null,
    });

    const lockedPatchRes = await app.request(
      `http://localhost:3000/api/expenses/${EXP_LOCKED_COL}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          description: "Try Edit",
          category: "Utilities",
          amountCents: 9000,
        }),
      },
    );
    expect(lockedPatchRes.status).toBe(409);
    expect(((await lockedPatchRes.json()) as { code: string }).code).toBe(
      "DOMAIN_CONFLICT",
    );

    activeDb.expenses.push({
      ...activeDb.expenses[0],
      id: EXP_CLOSED_CYCLE,
      expense_date: "2026-10-15T12:00:00.000Z",
      is_locked: false,
    });
    const closedCycleRes = await app.request(
      `http://localhost:3000/api/expenses/${EXP_CLOSED_CYCLE}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          description: "Try Closed Cycle",
          category: "General",
          amountCents: 12000,
        }),
      },
    );
    expect(closedCycleRes.status).toBe(409);
    expect(((await closedCycleRes.json()) as { code: string }).code).toBe(
      "DOMAIN_CONFLICT",
    );

    activeDb.settlements.push({
      id: "set-1",
      group_id: GRP_APT4B,
      payer_id: U_ALEX,
      recipient_id: U_ELENA,
      amount_cents: 1000,
      currency: "USD",
      payment_rail: "VENMO",
      status: "CONFIRMED",
      settled_at: "2026-11-21T00:00:00.000Z",
    });

    const watermarkDelRes = await app.request(
      `http://localhost:3000/api/expenses/${EXP_ELENA_1}?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(watermarkDelRes.status).toBe(409);
    expect(((await watermarkDelRes.json()) as { code: string }).code).toBe(
      "DOMAIN_CONFLICT",
    );
  });

  it("updates unlocked expense for creator/ADMIN via PATCH /api/expenses/:expenseId", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ELENA, email: "elena@example.com" } },
      error: null,
    });

    const descEditRes = await app.request(
      `http://localhost:3000/api/expenses/${EXP_ELENA_1}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: U_ELENA,
          description: "Trader Joe's Organic Market",
          category: "Groceries & Food",
          amountCents: 12000,
          expenseDate: "2026-11-20T12:00:00.000Z",
          splitMethod: "EQUAL",
          splitBreakdown: [
            { userId: U_ALEX, shareCents: 4000, percentage: 33.33 },
            { userId: U_ELENA, shareCents: 4000, percentage: 33.34 },
            { userId: U_MARCUS, shareCents: 4000, percentage: 33.33 },
          ],
        }),
      },
    );
    expect(descEditRes.status).toBe(200);
    const descEditJson = (await descEditRes.json()) as {
      data: { description: string };
    };
    expect(descEditJson.data.description).toBe("Trader Joe's Organic Market");

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ALEX, email: "alex@example.com" } },
      error: null,
    });

    const adminEditRes = await app.request(
      `http://localhost:3000/api/expenses/${EXP_ELENA_1}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: U_ELENA,
          description: "Trader Joe's Organic Market",
          category: "Groceries & Food",
          amountCents: 15000,
          expenseDate: "2026-11-20T12:00:00.000Z",
          splitMethod: "EQUAL",
          splitBreakdown: [
            { userId: U_ALEX, shareCents: 5000, percentage: 33.33 },
            { userId: U_ELENA, shareCents: 5000, percentage: 33.34 },
            { userId: U_MARCUS, shareCents: 5000, percentage: 33.33 },
          ],
        }),
      },
    );
    expect(adminEditRes.status).toBe(200);
    expect(
      ((await adminEditRes.json()) as { data: { amountCents: number } }).data
        .amountCents,
    ).toBe(15000);
  });

  it("soft-deletes unlocked expense by setting deleted_at and excludes it from active balances and ledger lists", async () => {
    expect(computeActiveUserNetCents(activeDb.expenses, U_ELENA)).toBe(14000);

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ELENA, email: "elena@example.com" } },
      error: null,
    });
    const delRes = await app.request(
      `http://localhost:3000/api/expenses/${EXP_ELENA_1}?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as {
      data: { expenseId: string; deletedAt: string };
    };
    expect(delJson.data.expenseId).toBe(EXP_ELENA_1);
    expect(delJson.data.deletedAt).toBeTruthy();

    const storedRow = activeDb.expenses.find((e) => e.id === EXP_ELENA_1);
    expect(storedRow?.deleted_at).not.toBeNull();

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ALEX, email: "alex@example.com" } },
      error: null,
    });
    const listRes = await app.request(
      `http://localhost:3000/api/expenses?groupId=${GRP_APT4B}&cycleSlug=2026-11`,
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { data: Array<{ id: string }> };
    expect(listJson.data.map((e) => e.id)).toEqual([EXP_LOCKED_COL]);

    const searchRes = await app.request(
      `http://localhost:3000/api/expenses?groupId=${GRP_APT4B}&searchQuery=Trader`,
    );
    expect(searchRes.status).toBe(404);
    expect(((await searchRes.json()) as { code: string }).code).toBe(
      "RECORD_NOT_FOUND",
    );

    expect(computeActiveUserNetCents(activeDb.expenses, U_ELENA)).toBe(6000);

    const secondDel = await app.request(
      `http://localhost:3000/api/expenses/${EXP_ELENA_1}?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(secondDel.status).toBe(404);
  });
});
