import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();

interface InMemorySearchDb {
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
    share_percentage: number;
    joined_at: string;
  }>;
  groups: Array<{
    id: string;
    name: string;
    slug: string;
    base_currency: string;
    status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
    billing_cycle_anchor_day: number;
    created_at: string;
  }>;
  expenses: Array<{
    id: string;
    group_id: string;
    description: string;
    category: string;
    amount_cents: number;
    currency: string;
    expense_date: string;
    deleted_at: string | null;
  }>;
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
                return String(row[f.col] ?? "").toLowerCase().includes(needle);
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

          if (limitCount !== null) {
            result = result.slice(0, limitCount);
          }

          return { data: result, error: null };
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
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            run().then(onFulfilled),
        };

        return builder;
      },
    };
  }

  return {
    auth: { getUser: getUserMock },
    from: (table: keyof InMemorySearchDb) => {
      if (table === "group_members") return makeTable(db.group_members);
      if (table === "groups") return makeTable(db.groups);
      return makeTable(db.expenses);
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => createInMemorySupabase(activeDb)),
  createWrappedClient: vi.fn(async () => wrapSupabaseClient(createInMemorySupabase(activeDb) as never)),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("GET /api/search", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
    getUserMock.mockReset();

    activeDb = {
      group_members: [
        {
          group_id: "grp-apt4b",
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: "grp-tahoe",
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      groups: [
        {
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          base_currency: "USD",
          status: "ACTIVE",
          billing_cycle_anchor_day: 1,
          created_at: "2026-10-01T00:00:00.000Z",
        },
        {
          id: "grp-tahoe",
          name: "Tahoe Ski Trip",
          slug: "tahoe-ski",
          base_currency: "USD",
          status: "ACTIVE",
          billing_cycle_anchor_day: 15,
          created_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "exp-1",
          group_id: "grp-apt4b",
          description: "Trader Joe's Weekly Groceries",
          category: "Groceries & Food",
          amount_cents: 18420,
          currency: "USD",
          expense_date: "2026-11-20T12:00:00.000Z",
          deleted_at: null,
        },
        {
          id: "exp-2",
          group_id: "grp-tahoe",
          description: "Tahoe Lift Passes",
          category: "Entertainment",
          amount_cents: 32000,
          currency: "USD",
          expense_date: "2026-11-10T12:00:00.000Z",
          deleted_at: null,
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
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    const res = await app.request("http://localhost:3000/api/search?q=tahoe");
    expect(res.status).toBe(401);
  });

  it("returns matching groups and expenses with computed billing cycleSlug", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    const res = await app.request("http://localhost:3000/api/search?q=tahoe");
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: {
        groups: Array<{ id: string }>;
        expenses: Array<{
          id: string;
          groupId: string;
          groupName: string;
          description: string;
          amountCents: number;
          currency: string;
          cycleSlug: string;
        }>;
      };
    };

    expect(json.data.groups).toHaveLength(1);
    expect(json.data.groups[0].id).toBe("grp-tahoe");

    expect(json.data.expenses).toHaveLength(1);
    expect(json.data.expenses[0]).toMatchObject({
      id: "exp-2",
      groupId: "grp-tahoe",
      groupName: "Tahoe Ski Trip",
      description: "Tahoe Lift Passes",
      amountCents: 32000,
      currency: "USD",
      cycleSlug: "2026-10",
    });
  });
});

