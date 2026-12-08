import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeExpensesReportCsv } from "@/utils/export";
import { formatMinorUnits, formatMinorUnitsDecimal } from "@/utils/money";

const getUserMock = vi.fn();

interface InMemoryUserRow {
  id: string;
  full_name: string;
}

interface InMemoryGroupRow {
  id: string;
  name: string;
  slug: string;
  group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  billing_cycle_anchor_day: number;
  created_at: string;
}

interface InMemoryMemberRow {
  group_id: string;
  user_id: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "FORMER_MEMBER";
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
  payment_rail: "VENMO" | "APPLE_CARD" | "CASH" | "OTHER";
  settled_at: string;
}

interface InMemoryBillingCycleRow {
  id: string;
  group_id: string;
  period_start: string;
  period_end: string;
  status: "OPEN" | "CLOSED";
}

interface InMemoryDb {
  users: InMemoryUserRow[];
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  expenses: InMemoryExpenseRow[];
  settlements: InMemorySettlementRow[];
  billing_cycles: InMemoryBillingCycleRow[];
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter = {
    col: string;
    val: unknown;
    op: "eq" | "neq" | "in" | "is";
  };

  function filterRows<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "neq") return value !== f.val;
        if (f.op === "in" && Array.isArray(f.val)) {
          return f.val.includes(value);
        }
        return value === f.val;
      }),
    );
  }

  function makeTable<T extends object>(rows: T[]) {
    return {
      select() {
        const filters: Filter[] = [];
        const builder = {
          eq(col: string, val: unknown) {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          neq(col: string, val: unknown) {
            filters.push({ col, val, op: "neq" });
            return builder;
          },
          in(col: string, val: unknown[]) {
            filters.push({ col, val, op: "in" });
            return builder;
          },
          is(col: string, val: unknown) {
            filters.push({ col, val, op: "is" });
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return builder;
          },
          async maybeSingle() {
            const matched = filterRows(rows, filters);
            return { data: matched[0] ?? null, error: null };
          },
          then<TResult1 = { data: T[]; error: null }>(
            onfulfilled?:
              | ((value: { data: T[]; error: null }) => TResult1 | PromiseLike<TResult1>)
              | null,
          ) {
            const matched = filterRows(rows, filters);
            return Promise.resolve({ data: matched, error: null }).then(onfulfilled);
          },
        };
        return builder;
      },
    };
  }

  return {
    auth: {
      getUser: getUserMock,
    },
    from(table: keyof InMemoryDb) {
      return makeTable(db[table] as unknown as object[]);
    },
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

describe("Issue #89 — CSV & JSON Ledger Report APIs, Scoping & Integer Minor-Unit Formatting", () => {
  beforeEach(() => {
    activeDb = {
      users: [
        { id: "u-alex", full_name: "Alex Rivera" },
        { id: "u-elena", full_name: "Elena Rostova" },
        { id: "u-outsider", full_name: "Outsider User" },
      ],
      groups: [
        {
          id: "grp-usd",
          name: "Apt 4B, Roommates",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          billing_cycle_anchor_day: 1,
          created_at: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "grp-tokyo",
          name: "Tokyo Trip",
          slug: "tokyo-trip",
          group_type: "TRIP",
          status: "ACTIVE",
          base_currency: "JPY",
          billing_cycle_anchor_day: 15,
          created_at: "2026-02-01T00:00:00.000Z",
        },
        {
          id: "grp-archived",
          name: "Euro Summer 2025",
          slug: "euro-summer",
          group_type: "TRIP",
          status: "ARCHIVED",
          base_currency: "EUR",
          billing_cycle_anchor_day: 1,
          created_at: "2025-06-01T00:00:00.000Z",
        },
        {
          id: "grp-other",
          name: "Private Group",
          slug: "private-group",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "GBP",
          billing_cycle_anchor_day: 1,
          created_at: "2026-03-01T00:00:00.000Z",
        },
      ],
      group_members: [
        { group_id: "grp-usd", user_id: "u-alex", role: "ADMIN", status: "ACTIVE" },
        { group_id: "grp-usd", user_id: "u-elena", role: "MEMBER", status: "ACTIVE" },
        { group_id: "grp-tokyo", user_id: "u-alex", role: "ADMIN", status: "ACTIVE" },
        { group_id: "grp-tokyo", user_id: "u-elena", role: "MEMBER", status: "ACTIVE" },
        { group_id: "grp-archived", user_id: "u-alex", role: "ADMIN", status: "ACTIVE" },
        { group_id: "grp-other", user_id: "u-outsider", role: "ADMIN", status: "ACTIVE" },
      ],
      expenses: [
        {
          id: "exp-usd-nov",
          group_id: "grp-usd",
          created_by: "u-alex",
          paid_by: "u-alex",
          description: 'Coffee "Special", Roast',
          category: "Groceries & Food",
          expense_date: "2026-11-18T12:00:00.000Z",
          amount_cents: 18250,
          currency: "USD",
          original_amount_cents: 16820,
          original_currency: "EUR",
          exchange_rate: 1.085018,
          exchange_rate_source: "MANUAL_OVERRIDE",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: "u-alex", share_cents: 9125 },
            { user_id: "u-elena", share_cents: 9125 },
          ],
          receipt_url: "u-alex/receipt-1.jpg",
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
        {
          id: "exp-usd-oct",
          group_id: "grp-usd",
          created_by: "u-elena",
          paid_by: "u-elena",
          description: "Utility Credit Adjustment",
          category: "Utilities",
          expense_date: "2026-10-12T12:00:00.000Z",
          amount_cents: -2550,
          currency: "USD",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EXACT",
          split_breakdown: [
            { user_id: "u-alex", share_cents: -1275 },
            { user_id: "u-elena", share_cents: -1275 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
        {
          id: "exp-tokyo-nov",
          group_id: "grp-tokyo",
          created_by: "u-alex",
          paid_by: "u-alex",
          description: "Shinkansen Tickets",
          category: "Transit & Travel",
          expense_date: "2026-11-16T09:00:00.000Z",
          amount_cents: 28400,
          currency: "JPY",
          original_amount_cents: 19000,
          original_currency: "USD",
          exchange_rate: 149.473684,
          exchange_rate_source: "API",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: "u-alex", share_cents: 14200 },
            { user_id: "u-elena", share_cents: 14200 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
        {
          id: "exp-archived-eur",
          group_id: "grp-archived",
          created_by: "u-alex",
          paid_by: "u-alex",
          description: "Paris Hotel",
          category: "Transit & Travel",
          expense_date: "2025-06-10T10:00:00.000Z",
          amount_cents: 45075,
          currency: "EUR",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [{ user_id: "u-alex", share_cents: 45075 }],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: true,
          deleted_at: null,
        },
        {
          id: "exp-deleted",
          group_id: "grp-usd",
          created_by: "u-alex",
          paid_by: "u-alex",
          description: "Deleted Mistake",
          category: "General",
          expense_date: "2026-11-19T10:00:00.000Z",
          amount_cents: 9999,
          currency: "USD",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [{ user_id: "u-alex", share_cents: 9999 }],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: "2026-11-20T00:00:00.000Z",
        },
        {
          id: "exp-outsider",
          group_id: "grp-other",
          created_by: "u-outsider",
          paid_by: "u-outsider",
          description: "Secret Expense",
          category: "General",
          expense_date: "2026-11-19T10:00:00.000Z",
          amount_cents: 5000,
          currency: "GBP",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [{ user_id: "u-outsider", share_cents: 5000 }],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
      ],
      settlements: [
        {
          id: "set-1",
          group_id: "grp-usd",
          payer_id: "u-elena",
          recipient_id: "u-alex",
          amount_cents: 5000,
          currency: "USD",
          payment_rail: "VENMO",
          settled_at: "2026-11-19T15:00:00.000Z",
        },
      ],
      billing_cycles: [
        {
          id: "bc-oct",
          group_id: "grp-usd",
          period_start: "2026-10-01",
          period_end: "2026-10-31",
          status: "CLOSED",
        },
      ],
    };

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("formats integer minor units without IEEE 754 float drift", () => {
    expect(formatMinorUnitsDecimal(18250, "USD")).toBe("182.50");
    expect(formatMinorUnitsDecimal(28400, "JPY")).toBe("28400");
    expect(formatMinorUnitsDecimal(-2550, "EUR")).toBe("-25.50");
    expect(formatMinorUnitsDecimal(BigInt("9007199254740991"), "USD")).toBe(
      "90071992547409.91",
    );
    expect(formatMinorUnits(BigInt("9007199254740991"), "USD")).toBe(
      "$90,071,992,547,409.91",
    );
    expect(formatMinorUnits(28400, "JPY")).toBe("¥28,400");
  });

  it("produces CSV with proper quoting and formula injection protection", () => {
    const csv = serializeExpensesReportCsv([
      {
        id: "exp-1",
        groupName: 'Roommates, "4B"',
        expenseDate: "2026-11-10T10:00:00.000Z",
        description: '=HYPERLINK("http://bad")\nLine2',
        category: "General",
        payerName: "Alex",
        amountCents: -2550,
        currency: "EUR",
        splitMethod: "EXACT",
        isLocked: false,
      },
    ]);

    expect(csv).toContain('"Roommates, ""4B"""');
    expect(csv).toContain('"\'=HYPERLINK(""http://bad"")\nLine2"');
    expect(csv).toContain("'-25.50,EUR,EXACT,No");
  });

  it("GET /api/expenses/report scopes expenses to ?groupId= and ?cycleSlug= and excludes deleted/outsider rows", async () => {
    const allNovRes = await app.request(
      "http://localhost:3000/api/expenses/report?groupId=all&cycleSlug=2026-11",
    );
    expect(allNovRes.status).toBe(200);
    const allNovBody = (await allNovRes.json()) as {
      data: {
        scopeLabel: string;
        cycleSlug: string;
        expenses: Array<{ id: string; description: string }>;
      };
    };
    const ids = allNovBody.data.expenses.map((e) => e.id);
    expect(ids).toContain("exp-usd-nov");
    expect(ids).toContain("exp-tokyo-nov");
    expect(ids).not.toContain("exp-usd-oct");
    expect(ids).not.toContain("exp-deleted");
    expect(ids).not.toContain("exp-outsider");

    const octUsdRes = await app.request(
      "http://localhost:3000/api/expenses/report?groupId=grp-usd&cycleSlug=2026-10",
    );
    expect(octUsdRes.status).toBe(200);
    const octJson = (await octUsdRes.json()) as {
      data: {
        expenses: Array<{
          id: string;
          currency: string;
          amountCents: number;
          isLocked: boolean;
        }>;
      };
    };
    expect(octJson.data.expenses).toHaveLength(1);
    expect(octJson.data.expenses[0]).toMatchObject({
      id: "exp-usd-oct",
      currency: "USD",
      amountCents: -2550,
      isLocked: true,
    });
  });

  it("enforces auth, membership, and query validation on report endpoints", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    const unauthRes = await app.request(
      "http://localhost:3000/api/expenses/report?groupId=all&cycleSlug=2026-11",
    );
    expect(unauthRes.status).toBe(401);

    const forbiddenRes = await app.request(
      "http://localhost:3000/api/expenses/report?groupId=grp-other&cycleSlug=2026-11",
    );
    expect(forbiddenRes.status).toBe(403);

    const notFoundRes = await app.request(
      "http://localhost:3000/api/expenses/report?groupId=grp-missing&cycleSlug=2026-11",
    );
    expect(notFoundRes.status).toBe(403);

    const badOwnershipRes = await app.request(
      "http://localhost:3000/api/expenses/report?groupId=all&ownership=invalid",
    );
    expect(badOwnershipRes.status).toBe(400);
  });

  it("GET /api/settings/report exports full user expense history across active & archived groups", async () => {
    const res = await app.request("http://localhost:3000/api/settings/report");
    expect(res.status).toBe(200);
    const jsonBody = (await res.json()) as {
      data: {
        expenses: Array<{
          id: string;
          currency: string;
          amountCents: number;
        }>;
      };
    };
    const ids = jsonBody.data.expenses.map((e) => e.id);
    expect(ids).toContain("exp-usd-nov");
    expect(ids).toContain("exp-usd-oct");
    expect(ids).toContain("exp-tokyo-nov");
    expect(ids).toContain("exp-archived-eur");
    expect(ids).not.toContain("exp-outsider");
    expect(ids).not.toContain("exp-deleted");
  });
});
