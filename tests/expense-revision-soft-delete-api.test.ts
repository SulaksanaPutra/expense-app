import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeGroupMemberNetBalances } from "@/services/engines/debt-simplification";

const getUserMock = vi.fn();

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";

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

function createInMemorySupabase(db: InMemoryDb) {
  type Filter =
    | { op: "eq" | "neq" | "in"; col: string; val: unknown }
    | { op: "is"; col: string; val: null }
    | { op: "or"; expr: string };

  function filterRows<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const rec = row as Record<string, unknown>;
        if (f.op === "eq") return rec[f.col] === f.val;
        if (f.op === "neq") return rec[f.col] !== f.val;
        if (f.op === "in" && Array.isArray(f.val)) return f.val.includes(rec[f.col]);
        if (f.op === "is") return rec[f.col] === f.val;
        if (f.op === "or") {
          const match = /%([^%]+)%/.exec(f.expr);
          if (!match) return true;
          const needle = match[1].toLowerCase();
          return (
            String(rec.description ?? "").toLowerCase().includes(needle) ||
            String(rec.category ?? "").toLowerCase().includes(needle)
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
            maybeSingle: async () => ({ data: created[0] ?? null, error: null }),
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
            maybeSingle: async () => ({ data: apply()[0] ?? null, error: null }),
            single: async () => ({ data: apply()[0] ?? null, error: null }),
          }),
          then: (cb: (v: { data: T[]; error: null }) => unknown) =>
            Promise.resolve({ data: apply(), error: null }).then(cb),
        };
        return builder;
      },
    };
  }

  return {
    auth: { getUser: getUserMock },
    from: (table: keyof InMemoryDb) =>
      makeTable(db[table] as unknown as object[], table),
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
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
          id: "u-alex",
          email: "alex@example.com",
          full_name: "Alex Rivera",
          base_currency: "USD",
          personal_share_cap_cents: null,
          instant_settlement_tag: null,
        },
        {
          id: "u-elena",
          email: "elena@example.com",
          full_name: "Elena Rostova",
          base_currency: "USD",
          personal_share_cap_cents: null,
          instant_settlement_tag: null,
        },
        {
          id: "u-marcus",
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
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 33.34,
          joined_at: "2026-09-01T00:00:00.000Z",
        },
        {
          group_id: GRP_APT4B,
          user_id: "u-elena",
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 33.33,
          joined_at: "2026-09-02T00:00:00.000Z",
        },
        {
          group_id: GRP_APT4B,
          user_id: "u-marcus",
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 33.33,
          joined_at: "2026-09-03T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "exp-elena-1",
          group_id: GRP_APT4B,
          created_by: "u-elena",
          paid_by: "u-elena",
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
            { user_id: "u-alex", share_cents: 4000, percentage: 33.33 },
            { user_id: "u-elena", share_cents: 4000, percentage: 33.34 },
            { user_id: "u-marcus", share_cents: 4000, percentage: 33.33 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
        {
          id: "exp-locked-col",
          group_id: GRP_APT4B,
          created_by: "u-elena",
          paid_by: "u-elena",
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
            { user_id: "u-alex", share_cents: 3000, percentage: 33.33 },
            { user_id: "u-elena", share_cents: 3000, percentage: 33.34 },
            { user_id: "u-marcus", share_cents: 3000, percentage: 33.33 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: true,
          deleted_at: null,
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
      data: { user: { id: "u-elena", email: "elena@example.com" } },
      error: null,
    });

    const lockedPatchRes = await app.request(
      "http://localhost:3000/api/expenses/exp-locked-col",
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
      "EXPENSE_LOCKED",
    );

    activeDb.expenses.push({
      ...activeDb.expenses[0],
      id: "exp-closed-cycle",
      expense_date: "2026-10-15T12:00:00.000Z",
      is_locked: false,
    });
    const closedCycleRes = await app.request(
      "http://localhost:3000/api/expenses/exp-closed-cycle",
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
      "EXPENSE_LOCKED",
    );

    activeDb.settlements.push({
      id: "set-1",
      group_id: GRP_APT4B,
      payer_id: "u-alex",
      recipient_id: "u-elena",
      amount_cents: 1000,
      currency: "USD",
      payment_rail: "VENMO",
      status: "CONFIRMED",
      settled_at: "2026-11-21T00:00:00.000Z",
    });

    const watermarkDelRes = await app.request(
      `http://localhost:3000/api/expenses/exp-elena-1?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(watermarkDelRes.status).toBe(409);
    expect(((await watermarkDelRes.json()) as { code: string }).code).toBe(
      "EXPENSE_LOCKED",
    );
  });

  it("updates unlocked expense for creator/ADMIN via PATCH /api/expenses/:expenseId", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-elena", email: "elena@example.com" } },
      error: null,
    });

    const descEditRes = await app.request(
      "http://localhost:3000/api/expenses/exp-elena-1",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: "u-elena",
          description: "Trader Joe's Organic Market",
          category: "Groceries & Food",
          amountCents: 12000,
          expenseDate: "2026-11-20T12:00:00.000Z",
          splitMethod: "EQUAL",
          splitBreakdown: [
            { userId: "u-alex", shareCents: 4000, percentage: 33.33 },
            { userId: "u-elena", shareCents: 4000, percentage: 33.34 },
            { userId: "u-marcus", shareCents: 4000, percentage: 33.33 },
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
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    const adminEditRes = await app.request(
      "http://localhost:3000/api/expenses/exp-elena-1",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: "u-elena",
          description: "Trader Joe's Organic Market",
          category: "Groceries & Food",
          amountCents: 15000,
          expenseDate: "2026-11-20T12:00:00.000Z",
          splitMethod: "EQUAL",
          splitBreakdown: [
            { userId: "u-alex", shareCents: 5000, percentage: 33.33 },
            { userId: "u-elena", shareCents: 5000, percentage: 33.34 },
            { userId: "u-marcus", shareCents: 5000, percentage: 33.33 },
          ],
        }),
      },
    );
    expect(adminEditRes.status).toBe(200);
    expect(((await adminEditRes.json()) as { data: { amountCents: number } }).data.amountCents).toBe(
      15000,
    );
  });

  it("soft-deletes unlocked expense by setting deleted_at and excludes it from active balances and ledger lists", async () => {
    const beforeNet = computeGroupMemberNetBalances({
      groupId: GRP_APT4B,
      memberIds: ["u-alex", "u-elena", "u-marcus"],
      expenses: activeDb.expenses,
      settlements: activeDb.settlements,
    });
    expect(beforeNet.get("u-elena")).toBe(14000);

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-elena", email: "elena@example.com" } },
      error: null,
    });
    const delRes = await app.request(
      `http://localhost:3000/api/expenses/exp-elena-1?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as {
      data: { expenseId: string; deletedAt: string };
    };
    expect(delJson.data.expenseId).toBe("exp-elena-1");
    expect(delJson.data.deletedAt).toBeTruthy();

    const storedRow = activeDb.expenses.find((e) => e.id === "exp-elena-1");
    expect(storedRow?.deleted_at).not.toBeNull();

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });
    const listRes = await app.request(
      `http://localhost:3000/api/expenses?groupId=${GRP_APT4B}&cycleSlug=2026-11`,
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { data: Array<{ id: string }> };
    expect(listJson.data.map((e) => e.id)).toEqual(["exp-locked-col"]);

    const searchRes = await app.request(
      "http://localhost:3000/api/search?q=Trader",
    );
    expect(searchRes.status).toBe(200);
    expect(
      ((await searchRes.json()) as { data: { expenses: unknown[] } }).data.expenses,
    ).toHaveLength(0);

    const afterNet = computeGroupMemberNetBalances({
      groupId: GRP_APT4B,
      memberIds: ["u-alex", "u-elena", "u-marcus"],
      expenses: activeDb.expenses,
      settlements: activeDb.settlements,
    });
    expect(afterNet.get("u-elena")).toBe(6000);

    const secondDel = await app.request(
      `http://localhost:3000/api/expenses/exp-elena-1?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(secondDel.status).toBe(404);
  });
});
