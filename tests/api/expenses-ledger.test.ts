import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const GRP_APT4B = "22222222-2222-4222-8222-222222222201";
const GRP_TAHOE = "22222222-2222-4222-8222-222222222202";
const EXP_1 = "33333333-3333-4333-8333-333333333301";
const EXP_2 = "33333333-3333-4333-8333-333333333302";

interface InMemorySearchDb {
  users: Array<Record<string, unknown>>;
  group_members: Array<Record<string, unknown>>;
  groups: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
}

let activeDb: InMemorySearchDb;

function createInMemorySupabase(db: InMemorySearchDb) {
  function makeTable<T extends Record<string, unknown>>(rows: T[]) {
    return {
      select: () => {
        const filters: Array<
          | { op: "eq" | "neq" | "in"; col: string; val: unknown }
          | { op: "is"; col: string; val: null }
          | { op: "or"; expr: string }
          | { op: "ilike"; col: string; pattern: string }
        > = [];
        let orderCol: string | null = null;
        let orderAsc = true;
        let limitCount: number | null = null;

        const run = async () => {
          let result = rows.filter((row) =>
            filters.every((f) => {
              if (f.op === "eq") return row[f.col] === f.val;
              if (f.op === "neq") return row[f.col] !== f.val;
              if (f.op === "in" && Array.isArray(f.val)) {
                return f.val.includes(row[f.col]);
              }
              if (f.op === "is") return row[f.col] === f.val;
              if (f.op === "ilike") {
                const needle = f.pattern.replace(/%/g, "").toLowerCase();
                return String(row[f.col] ?? "")
                  .toLowerCase()
                  .includes(needle);
              }
              if (f.op === "or") {
                const match = /%([^%]+)%/.exec(f.expr);
                if (!match) return true;
                const needle = match[1].toLowerCase();
                return (
                  String(row.description ?? "")
                    .toLowerCase()
                    .includes(needle) ||
                  String(row.category ?? "")
                    .toLowerCase()
                    .includes(needle) ||
                  String(row.name ?? "")
                    .toLowerCase()
                    .includes(needle) ||
                  String(row.slug ?? "")
                    .toLowerCase()
                    .includes(needle)
                );
              }
              return true;
            }),
          );

          if (orderCol) {
            const col = orderCol;
            result = [...result].sort((a, b) => {
              const av = String(a[col] ?? "");
              const bv = String(b[col] ?? "");
              return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }

          const count = result.length;
          if (limitCount !== null) {
            result = result.slice(0, limitCount);
          }

          return { data: result, count, error: null };
        };

        const builder = {
          eq: (col: string, val: unknown) => {
            filters.push({ op: "eq", col, val });
            return builder;
          },
          neq: (col: string, val: unknown) => {
            filters.push({ op: "neq", col, val });
            return builder;
          },
          in: (col: string, val: unknown[]) => {
            filters.push({ op: "in", col, val });
            return builder;
          },
          is: (col: string, val: null) => {
            filters.push({ op: "is", col, val });
            return builder;
          },
          ilike: (col: string, pattern: string) => {
            filters.push({ op: "ilike", col, pattern });
            return builder;
          },
          or: (expr: string) => {
            filters.push({ op: "or", expr });
            return builder;
          },
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending ?? true;
            return builder;
          },
          limit: (n: number) => {
            limitCount = n;
            return builder;
          },
          range: () => builder,
          maybeSingle: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          single: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then: (
            onFulfilled: (val: {
              data: T[];
              count: number;
              error: null;
            }) => unknown,
          ) => run().then(onFulfilled),
        };

        return builder;
      },
    };
  }

  return {
    auth: { getUser: getUserMock },
    from: (table: keyof InMemorySearchDb) => {
      if (table === "users") return makeTable(db.users);
      if (table === "group_members") return makeTable(db.group_members);
      if (table === "groups") return makeTable(db.groups);
      return makeTable(db.expenses);
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => createInMemorySupabase(activeDb)),
  createWrappedClient: vi.fn(async () =>
    wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
  ),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Single-domain search via GET /api/groups?q= and GET /api/expenses?searchQuery=", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
    getUserMock.mockReset();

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
          is_guest: false,
          guest_created_by: null,
          created_at: "2026-10-01T00:00:00.000Z",
          updated_at: "2026-10-01T00:00:00.000Z",
        },
      ],
      group_members: [
        {
          group_id: GRP_APT4B,
          user_id: U_ALEX,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: GRP_TAHOE,
          user_id: U_ALEX,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      groups: [
        {
          id: GRP_APT4B,
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          category: "HOME",
          base_currency: "USD",
          status: "ACTIVE",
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
          invite_token: "inv-apt",
          invite_token_version: 1,
          created_by: U_ALEX,
          created_at: "2026-10-01T00:00:00.000Z",
          updated_at: "2026-10-01T00:00:00.000Z",
        },
        {
          id: GRP_TAHOE,
          name: "Tahoe Ski Trip",
          slug: "tahoe-ski",
          group_type: "TRIP",
          category: "TRIP",
          base_currency: "USD",
          status: "ACTIVE",
          split_mode: "EQUAL",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 15,
          cycle_reset_day: 15,
          trip_auto_archive_enabled: true,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: false,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "inv-tahoe",
          invite_token_version: 1,
          created_by: U_ALEX,
          created_at: "2026-10-02T00:00:00.000Z",
          updated_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: EXP_1,
          group_id: GRP_APT4B,
          created_by: U_ALEX,
          paid_by: U_ALEX,
          description: "Trader Joe's Weekly Groceries",
          category: "Groceries & Food",
          amount_cents: 18420,
          currency: "USD",
          expense_date: "2026-11-20T12:00:00.000Z",
          split_method: "EQUAL",
          split_breakdown: [{ user_id: U_ALEX, share_cents: 18420 }],
          receipt_url: null,
          is_locked: false,
          deleted_at: null,
          created_at: "2026-11-20T12:00:00.000Z",
          updated_at: "2026-11-20T12:00:00.000Z",
        },
        {
          id: EXP_2,
          group_id: GRP_TAHOE,
          created_by: U_ALEX,
          paid_by: U_ALEX,
          description: "Tahoe Lift Passes",
          category: "Entertainment",
          amount_cents: 32000,
          currency: "USD",
          expense_date: "2026-11-10T12:00:00.000Z",
          split_method: "EQUAL",
          split_breakdown: [{ user_id: U_ALEX, share_cents: 32000 }],
          receipt_url: null,
          is_locked: false,
          deleted_at: null,
          created_at: "2026-11-10T12:00:00.000Z",
          updated_at: "2026-11-10T12:00:00.000Z",
        },
      ],
    };
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnonKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnonKey;
  });

  it("returns 401 when unauthenticated", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    const [groupsRes, expensesRes] = await Promise.all([
      app.request("http://localhost:3000/api/groups?q=tahoe"),
      app.request("http://localhost:3000/api/expenses?searchQuery=tahoe"),
    ]);
    expect(groupsRes.status).toBe(401);
    expect(expensesRes.status).toBe(401);
  });

  it("returns matching groups and expenses across single-domain search endpoints", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ALEX, email: "alex@example.com" } },
      error: null,
    });

    const [groupsRes, expensesRes] = await Promise.all([
      app.request("http://localhost:3000/api/groups?q=tahoe"),
      app.request("http://localhost:3000/api/expenses?searchQuery=tahoe"),
    ]);
    expect(groupsRes.status).toBe(200);
    expect(expensesRes.status).toBe(200);

    const groupsJson = (await groupsRes.json()) as {
      data: Array<{ id: string; name: string; billingCycleAnchorDay: number }>;
    };
    const expensesJson = (await expensesRes.json()) as {
      data: Array<{
        id: string;
        groupId: string;
        description: string;
        amountCents: number;
        currency: string;
      }>;
    };

    expect(groupsJson.data).toHaveLength(1);
    expect(groupsJson.data[0]).toMatchObject({
      id: GRP_TAHOE,
      name: "Tahoe Ski Trip",
      billingCycleAnchorDay: 15,
    });

    expect(expensesJson.data).toHaveLength(1);
    expect(expensesJson.data[0]).toMatchObject({
      id: EXP_2,
      groupId: GRP_TAHOE,
      description: "Tahoe Lift Passes",
      amountCents: 32000,
      currency: "USD",
    });
  });
});
