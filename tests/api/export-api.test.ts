import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeExpensesReportCsv } from "@/utils/export";
import { formatMinorUnits, formatMinorUnitsDecimal } from "@/utils/money";

const getUserMock = vi.fn();

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";
const U_OUTSIDER = "11111111-1111-4111-8111-111111111103";

const GRP_USD = "22222222-2222-4222-8222-222222222201";
const GRP_TOKYO = "22222222-2222-4222-8222-222222222202";
const GRP_ARCHIVED = "22222222-2222-4222-8222-222222222203";
const GRP_OTHER = "22222222-2222-4222-8222-222222222204";
const GRP_MISSING = "22222222-2222-4222-8222-222222222299";

const EXP_USD_NOV = "33333333-3333-4333-8333-333333333301";
const EXP_USD_OCT = "33333333-3333-4333-8333-333333333302";
const EXP_TOKYO_NOV = "33333333-3333-4333-8333-333333333303";
const EXP_ARCHIVED_EUR = "33333333-3333-4333-8333-333333333304";
const EXP_OUTSIDER = "33333333-3333-4333-8333-333333333305";

interface InMemoryDb {
  users: Array<{
    id: string;
    full_name: string;
    email: string;
    phone_number: string | null;
    phone_verified: boolean;
    timezone: string;
    base_currency: string;
    display_currency: string;
    personal_share_cap_cents: number | null;
    created_at: string;
    updated_at: string;
  }>;
  groups: Array<{
    id: string;
    name: string;
    slug: string;
    group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
    category: "HOME" | "TRIP" | "DINING" | "UTILITIES" | "OTHER";
    status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
    base_currency: string;
    split_mode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";
    operational_budget_cents: number | null;
    billing_cycle_anchor_day: number;
    cycle_reset_day: number;
    trip_auto_archive_enabled: boolean;
    trip_auto_archive_days: number;
    residential_lease_prompt_enabled: boolean;
    zero_balance_since: string | null;
    lease_prompt_snoozed_until: string | null;
    archived_at: string | null;
    archived_by: string | null;
    invite_token: string;
    invite_token_version: number;
    created_by: string | null;
    created_at: string;
    updated_at: string;
  }>;
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
    share_percentage: number;
    share_units: number;
    joined_at: string;
  }>;
  expense_reports: Array<{
    expense_id: string;
    group_id: string;
    cycle_slug: string;
    expense_date: string;
    description: string;
    category: string;
    paid_by: string;
    amount_cents: number;
    currency: string;
    split_method: "EQUAL" | "PERCENTAGE" | "EXACT" | "SHARES";
    is_locked: boolean;
    synced_at: string;
  }>;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter =
    | { col: string; val: unknown; op: "eq" | "neq" | "in" | "is" }
    | { col: string; pattern: string; op: "ilike" };

  function filterRows<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "neq") return value !== f.val;
        if (f.op === "in" && Array.isArray(f.val)) return f.val.includes(value);
        if (f.op === "ilike") {
          const needle = f.pattern.replace(/^%|%$/g, "").toLowerCase();
          return String(value ?? "").toLowerCase().includes(needle);
        }
        return value === f.val;
      }),
    );
  }

  function makeTable<T extends object>(rows: T[]) {
    return {
      select() {
        const filters: Filter[] = [];
        let limitVal: number | null = null;
        let rangeBounds: [number, number] | null = null;

        const run = async () => {
          const matched = filterRows(rows, filters);
          const total = matched.length;
          let sliced = matched;
          if (rangeBounds) {
            sliced = matched.slice(rangeBounds[0], rangeBounds[1] + 1);
          } else if (limitVal !== null) {
            sliced = matched.slice(0, limitVal);
          }
          return { data: sliced, count: total, error: null };
        };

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
          ilike(col: string, pattern: string) {
            filters.push({ col, pattern, op: "ilike" });
            return builder;
          },
          order() {
            return builder;
          },
          limit(n: number) {
            limitVal = n;
            return builder;
          },
          range(from: number, to: number) {
            rangeBounds = [from, to];
            return builder;
          },
          async single() {
            const { data } = await run();
            if (!data[0]) {
              return { data: null, error: { code: "PGRST116", message: "No rows" } };
            }
            return { data: data[0], error: null };
          },
          async maybeSingle() {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then<TResult1 = { data: T[]; count: number; error: null }>(
            onfulfilled?:
              | ((value: { data: T[]; count: number; error: null }) => TResult1 | PromiseLike<TResult1>)
              | null,
          ) {
            return run().then(onfulfilled);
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

vi.mock("@/lib/auth/guards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/guards")>();
  return {
    ...actual,
    hasSupabaseEnv: () => true,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
  createWrappedClient: async () => wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Issue #89 — CSV & JSON Ledger Report APIs, Scoping & Integer Minor-Unit Formatting", () => {
  const TS = "2026-11-20T00:00:00.000Z";

  beforeEach(() => {
    activeDb = {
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
        {
          id: U_OUTSIDER,
          full_name: "Outsider User",
          email: "outsider@example.com",
          phone_number: null,
          phone_verified: false,
          timezone: "UTC",
          base_currency: "GBP",
          display_currency: "GBP",
          personal_share_cap_cents: null,
          created_at: TS,
          updated_at: TS,
        },
      ],
      groups: [
        {
          id: GRP_USD,
          name: "Apt 4B, Roommates",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          category: "HOME",
          status: "ACTIVE",
          base_currency: "USD",
          split_mode: "EQUAL",
          operational_budget_cents: null,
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
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-01T00:00:00.000Z",
        },
        {
          id: GRP_TOKYO,
          name: "Tokyo Trip",
          slug: "tokyo-trip",
          group_type: "TRIP",
          category: "TRIP",
          status: "ACTIVE",
          base_currency: "JPY",
          split_mode: "EQUAL",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 15,
          cycle_reset_day: 15,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: false,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "tok-2",
          invite_token_version: 1,
          created_by: U_ALEX,
          created_at: "2026-02-01T00:00:00.000Z",
          updated_at: "2026-02-01T00:00:00.000Z",
        },
        {
          id: GRP_ARCHIVED,
          name: "Euro Summer 2025",
          slug: "euro-summer",
          group_type: "TRIP",
          category: "TRIP",
          status: "ARCHIVED",
          base_currency: "EUR",
          split_mode: "EQUAL",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          cycle_reset_day: 1,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: false,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: "2025-09-01T00:00:00.000Z",
          archived_by: U_ALEX,
          invite_token: "tok-3",
          invite_token_version: 1,
          created_by: U_ALEX,
          created_at: "2025-06-01T00:00:00.000Z",
          updated_at: "2025-06-01T00:00:00.000Z",
        },
        {
          id: GRP_OTHER,
          name: "Private Group",
          slug: "private-group",
          group_type: "RESIDENTIAL",
          category: "HOME",
          status: "ACTIVE",
          base_currency: "GBP",
          split_mode: "EQUAL",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          cycle_reset_day: 1,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: true,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "tok-4",
          invite_token_version: 1,
          created_by: U_OUTSIDER,
          created_at: "2026-03-01T00:00:00.000Z",
          updated_at: "2026-03-01T00:00:00.000Z",
        },
      ],
      group_members: [
        { group_id: GRP_USD, user_id: U_ALEX, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: TS },
        { group_id: GRP_USD, user_id: U_ELENA, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: TS },
        { group_id: GRP_TOKYO, user_id: U_ALEX, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: TS },
        { group_id: GRP_TOKYO, user_id: U_ELENA, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: TS },
        { group_id: GRP_ARCHIVED, user_id: U_ALEX, role: "ADMIN", status: "ACTIVE", share_percentage: 100, share_units: 1, joined_at: TS },
        { group_id: GRP_OTHER, user_id: U_OUTSIDER, role: "ADMIN", status: "ACTIVE", share_percentage: 100, share_units: 1, joined_at: TS },
      ],
      expense_reports: [
        {
          expense_id: EXP_USD_NOV,
          group_id: GRP_USD,
          cycle_slug: "2026-11",
          expense_date: "2026-11-18T12:00:00.000Z",
          description: 'Coffee "Special", Roast',
          category: "Groceries & Food",
          paid_by: U_ALEX,
          amount_cents: 18250,
          currency: "USD",
          split_method: "EQUAL",
          is_locked: false,
          synced_at: TS,
        },
        {
          expense_id: EXP_USD_OCT,
          group_id: GRP_USD,
          cycle_slug: "2026-10",
          expense_date: "2026-10-12T12:00:00.000Z",
          description: "Utility Credit Adjustment",
          category: "Utilities",
          paid_by: U_ELENA,
          amount_cents: -2550,
          currency: "USD",
          split_method: "EXACT",
          is_locked: true,
          synced_at: TS,
        },
        {
          expense_id: EXP_TOKYO_NOV,
          group_id: GRP_TOKYO,
          cycle_slug: "2026-11",
          expense_date: "2026-11-16T09:00:00.000Z",
          description: "Shinkansen Tickets",
          category: "Transit & Travel",
          paid_by: U_ALEX,
          amount_cents: 28400,
          currency: "JPY",
          split_method: "EQUAL",
          is_locked: false,
          synced_at: TS,
        },
        {
          expense_id: EXP_ARCHIVED_EUR,
          group_id: GRP_ARCHIVED,
          cycle_slug: "2025-06",
          expense_date: "2025-06-10T10:00:00.000Z",
          description: "Paris Hotel",
          category: "Transit & Travel",
          paid_by: U_ALEX,
          amount_cents: 45075,
          currency: "EUR",
          split_method: "EQUAL",
          is_locked: true,
          synced_at: TS,
        },
      ],
    };

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ALEX, email: "alex@example.com" } },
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
        payer: { fullName: "Alex" },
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

  it("GET /api/expenses/report scopes expenses to ?groupId= and ?cycleSlug= with hydrated payer", async () => {
    const allNovRes = await app.request(
      "http://localhost:3000/api/expenses/report?cycleSlug=2026-11",
    );
    expect(allNovRes.status).toBe(200);
    const allNovBody = (await allNovRes.json()) as {
      data: Array<{ expenseId: string; description: string; payer: { fullName: string } }>;
      meta: { totalCount: number };
    };
    const ids = allNovBody.data.map((e) => e.expenseId);
    expect(ids).toContain(EXP_USD_NOV);
    expect(ids).toContain(EXP_TOKYO_NOV);
    expect(ids).not.toContain(EXP_USD_OCT);
    expect(ids).not.toContain(EXP_OUTSIDER);
    expect(allNovBody.data[0].payer.fullName).toBe("Alex Rivera");

    const octUsdRes = await app.request(
      `http://localhost:3000/api/expenses/report?groupId=${GRP_USD}&cycleSlug=2026-10`,
    );
    expect(octUsdRes.status).toBe(200);
    const octJson = (await octUsdRes.json()) as {
      data: Array<{
        expenseId: string;
        currency: string;
        amountCents: number;
        isLocked: boolean;
      }>;
    };
    expect(octJson.data).toHaveLength(1);
    expect(octJson.data[0]).toMatchObject({
      expenseId: EXP_USD_OCT,
      currency: "USD",
      amountCents: -2550,
      isLocked: true,
    });
  });

  it("enforces auth, membership, and query validation on report endpoints", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    const unauthRes = await app.request(
      "http://localhost:3000/api/expenses/report?cycleSlug=2026-11",
    );
    expect(unauthRes.status).toBe(401);

    const forbiddenRes = await app.request(
      `http://localhost:3000/api/expenses/report?groupId=${GRP_OTHER}&cycleSlug=2026-11`,
    );
    expect(forbiddenRes.status).toBe(403);

    const notFoundRes = await app.request(
      `http://localhost:3000/api/expenses/report?groupId=${GRP_MISSING}&cycleSlug=2026-11`,
    );
    expect(notFoundRes.status).toBe(403);

    const badCycleRes = await app.request(
      "http://localhost:3000/api/expenses/report?cycleSlug=invalid",
    );
    expect(badCycleRes.status).toBe(400);
  });

  it("GET /api/expenses/report with no filters exports full user expense history across active & archived groups", async () => {
    const res = await app.request("http://localhost:3000/api/expenses/report");
    expect(res.status).toBe(200);
    const jsonBody = (await res.json()) as {
      data: Array<{
        expenseId: string;
        currency: string;
        amountCents: number;
      }>;
    };
    const ids = jsonBody.data.map((e) => e.expenseId);
    expect(ids).toContain(EXP_USD_NOV);
    expect(ids).toContain(EXP_USD_OCT);
    expect(ids).toContain(EXP_TOKYO_NOV);
    expect(ids).toContain(EXP_ARCHIVED_EUR);
    expect(ids).not.toContain(EXP_OUTSIDER);
  });
});
