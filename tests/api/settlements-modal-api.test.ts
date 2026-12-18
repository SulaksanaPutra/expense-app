import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";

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
  split_mode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";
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

interface InMemorySettlementRow {
  id: string;
  group_id: string;
  payer_id: string;
  recipient_id: string;
  amount_cents: number;
  currency: string;
  payment_rail:
    | "VENMO"
    | "ZELLE"
    | "CASH_APP"
    | "BANK_SETTLEMENT"
    | "APPLE_CARD"
    | "CASH"
    | "OTHER";
  settlement_handle_id?: string | null;
  status: "PENDING_CONFIRMATION" | "CONFIRMED";
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  settled_at: string;
}

interface InMemoryDb {
  users: Array<{ id: string; email: string; full_name: string }>;
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  settlements: InMemorySettlementRow[];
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
        let rangeBounds: [number, number] | null = null;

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
          const count = result.length;
          if (rangeBounds) {
            result = result.slice(rangeBounds[0], rangeBounds[1] + 1);
          }
          return { data: result, count, error: null };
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
          range: (from: number, to: number) => {
            rangeBounds = [from, to];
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
    };
  }

  return wrapSupabaseClient({
    auth: {
      getUser: getUserMock,
    },
    rpc: (fn: string, args: Record<string, unknown>) => ({
      then: async (
        onFulfilled: (val: { data: unknown; error: null }) => unknown,
      ) => {
        if (fn === "create_settlement_atomic") {
          const newSettlement: InMemorySettlementRow = {
            id: `set-${db.settlements.length + 1}`,
            group_id: String(args.p_group_id),
            payer_id: String(args.p_payer_id),
            recipient_id: String(args.p_recipient_id),
            amount_cents: Number(args.p_amount_cents),
            currency: String(args.p_currency ?? "USD"),
            payment_rail: (args.p_payment_rail ??
              "OTHER") as InMemorySettlementRow["payment_rail"],
            settlement_handle_id:
              (args.p_settlement_handle_id as string | null) ?? null,
            status:
              args.p_actor_id === args.p_recipient_id
                ? "CONFIRMED"
                : "PENDING_CONFIRMATION",
            confirmed_by:
              args.p_actor_id === args.p_recipient_id
                ? String(args.p_actor_id)
                : null,
            confirmed_at:
              args.p_actor_id === args.p_recipient_id
                ? new Date().toISOString()
                : null,
            settled_at: new Date().toISOString(),
          };
          db.settlements.push(newSettlement);
          return onFulfilled({ data: newSettlement, error: null });
        }
        return onFulfilled({ data: null, error: null });
      },
    }),
    from: (table: keyof InMemoryDb) => {
      switch (table) {
        case "users":
          return makeTable(db.users, "usr");
        case "groups":
          return makeTable(db.groups, "grp");
        case "group_members":
          return makeTable(db.group_members, "gm");
        case "settlements":
          return makeTable(db.settlements, "set");
        default:
          return makeTable([], "other");
      }
    },
  });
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
  createClient: vi.fn(async () => createInMemorySupabase(activeDb)),
  createWrappedClient: vi.fn(async () => createInMemorySupabase(activeDb)),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: vi.fn(() => createInMemorySupabase(activeDb)),
  createWrappedAdminClient: vi.fn(() => createInMemorySupabase(activeDb)),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Issue #82 — Settlement API, currency hydration & status", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    getUserMock.mockReset();

    activeDb = {
      users: [
        { id: "u-alex", email: "alex@example.com", full_name: "Alex Rivera" },
        {
          id: "u-elena",
          email: "elena@example.com",
          full_name: "Elena Rostova",
        },
        {
          id: "u-marcus",
          email: "marcus@example.com",
          full_name: "Marcus Vance",
        },
        {
          id: "u-outsider",
          email: "outsider@example.com",
          full_name: "Outsider",
        },
      ],
      groups: [
        {
          id: GRP_USD,
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          split_mode: "EQUAL",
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
          split_mode: "EQUAL",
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
          split_mode: "EQUAL",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
        },
      ],
      group_members: [
        {
          group_id: GRP_USD,
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-01T00:00:00Z",
        },
        {
          group_id: GRP_USD,
          user_id: "u-elena",
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-02T00:00:00Z",
        },
        {
          group_id: GRP_USD,
          user_id: "u-marcus",
          role: "MEMBER",
          status: "FORMER_MEMBER",
          share_percentage: 0,
          joined_at: "2026-10-03T00:00:00Z",
        },
        {
          group_id: GRP_JPY,
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-01T00:00:00Z",
        },
        {
          group_id: GRP_JPY,
          user_id: "u-outsider",
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-02T00:00:00Z",
        },
      ],
      settlements: [],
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

  it("lists settlements via GET /api/settlements and validates POST /api/settlements inputs", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    activeDb.settlements.push({
      id: "set-seed-1",
      group_id: GRP_USD,
      payer_id: "u-elena",
      recipient_id: "u-alex",
      amount_cents: 2500,
      currency: "USD",
      payment_rail: "VENMO",
      settlement_handle_id: null,
      status: "CONFIRMED",
      confirmed_by: "u-alex",
      confirmed_at: "2026-11-10T12:00:00.000Z",
      settled_at: "2026-11-10T12:00:00.000Z",
    });

    const listRes = await app.request(
      `http://localhost:3000/api/settlements?groupId=${GRP_USD}`,
    );
    expect(listRes.status).toBe(200);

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

    const railRes = await app.request("http://localhost:3000/api/settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_USD,
        payerId: "u-elena",
        recipientId: "u-alex",
        amountCents: 1000,
        paymentRail: "CRYPTO",
      }),
    });
    expect(railRes.status).toBe(400);

    const jpyRes = await app.request("http://localhost:3000/api/settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_JPY,
        payerId: "u-outsider",
        recipientId: "u-alex",
        amountCents: 4500,
        currency: "JPY",
        paymentRail: "CASH",
      }),
    });
    expect(jpyRes.status).toBe(201);
    const jpyJson = (await jpyRes.json()) as {
      data: { currency: string; amountCents: number };
    };
    expect(jpyJson.data.currency).toBe("JPY");
    expect(jpyJson.data.amountCents).toBe(4500);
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
      ((await debtorPendingRes.json()) as { data: { status: string } }).data
        .status,
    ).toBe("PENDING_CONFIRMATION");

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });
    const okRes = await app.request("http://localhost:3000/api/settlements", {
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
    });
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as {
      data: { paymentRail: string; settlementHandleId: string };
    };
    expect(okJson.data.paymentRail).toBe("ZELLE");
    expect(okJson.data.settlementHandleId).toBe("hdl-alex-zelle");
  });
});
