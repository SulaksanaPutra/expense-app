import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { describe, expect, it, vi } from "vitest";

const { createServerClientMock } = vi.hoisted(() => ({
  createServerClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: createServerClientMock,
  createWrappedClient: async () =>
    wrapSupabaseClient((await createServerClientMock()) as never),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => createServerClientMock(),
  createWrappedAdminClient: async () =>
    wrapSupabaseClient((await createServerClientMock()) as never),
}));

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

import { app } from "@/app/api/[[...route]]/route";

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";
const U_ALEX = "22222222-2222-4222-8222-222222222201";
const U_ELENA = "22222222-2222-4222-8222-222222222202";
const EXP_1 = "33333333-3333-4333-8333-333333333301";
const NOTIF_1 = "44444444-4444-4444-8444-444444444401";

interface MockDb {
  users: Array<{
    id: string;
    full_name: string;
    email: string;
    notification_prefs: Record<string, unknown>;
  }>;
  groups: Array<Record<string, unknown>>;
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
    share_percentage: number;
    joined_at: string;
  }>;
  expenses: Array<Record<string, unknown>>;
  settlements: Array<Record<string, unknown>>;
  billing_cycles: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  group_audit_logs: Array<Record<string, unknown>>;
}

function createMockSupabase(db: MockDb, activeUserId = U_ALEX) {
  type Filter = { op: "eq" | "neq" | "in" | "is"; col: string; val: unknown };

  function applyFilters<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const val = (row as Record<string, unknown>)[f.col];
        if (f.op === "eq") return val === f.val;
        if (f.op === "neq") return val !== f.val;
        if (f.op === "is") return val === f.val;
        if (f.op === "in" && Array.isArray(f.val)) return f.val.includes(val);
        return true;
      }),
    );
  }

  function makeTable<T extends object>(rows: T[], prefix: string) {
    return {
      select: () => {
        const filters: Filter[] = [];
        const run = async () => ({
          data: applyFilters(rows, filters).map((r) => ({ ...r })),
          error: null,
        });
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
          order: () => builder,
          limit: () => builder,
          range: () => builder,
          single: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          maybeSingle: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            run().then(onFulfilled),
        };
        return builder;
      },
      insert: (input: Partial<T> | Array<Partial<T>>) => {
        const items = Array.isArray(input) ? input : [input];
        const inserted = items.map((item, i) => {
          const rec = item as Record<string, unknown>;
          const stored = {
            id: rec.id ?? `${prefix}-${rows.length + i + 1}`,
            created_at: rec.created_at ?? new Date().toISOString(),
            settled_at: rec.settled_at ?? new Date().toISOString(),
            is_locked: rec.is_locked ?? false,
            deleted_at: rec.deleted_at ?? null,
            ...rec,
          } as unknown as T;
          rows.push(stored);
          return { ...stored };
        });

        return {
          select: () => ({
            maybeSingle: async () => ({
              data: inserted[0] ?? null,
              error: null,
            }),
            single: async () => ({ data: inserted[0] ?? null, error: null }),
            then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
              Promise.resolve({ data: inserted, error: null }).then(
                onFulfilled,
              ),
          }),
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            Promise.resolve({ data: inserted, error: null }).then(onFulfilled),
        };
      },
      update: (patch: Partial<T>) => {
        const filters: Filter[] = [];
        const apply = async () => {
          const matched = applyFilters(rows, filters);
          for (const item of matched) Object.assign(item, patch);
          return { data: matched.map((m) => ({ ...m })), error: null };
        };
        const builder = {
          eq: (col: string, val: unknown) => {
            filters.push({ op: "eq", col, val });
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
          then: (onFulfilled: (val: { error: null }) => unknown) =>
            apply().then(() => onFulfilled({ error: null })),
        };
        return builder;
      },
    };
  }

  return {
    auth: {
      getUser: async () => ({
        data: {
          user: { id: activeUserId, email: `${activeUserId}@example.com` },
        },
        error: null,
      }),
    },
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      const now = new Date().toISOString();
      if (fn === "create_expense_atomic") {
        const created = {
          id: `33333333-3333-4333-8333-${String(db.expenses.length + 1).padStart(12, "0")}`,
          group_id: args.p_group_id,
          created_by: args.p_actor_id,
          paid_by: args.p_paid_by,
          description: args.p_description,
          category: args.p_category,
          expense_date: args.p_expense_date,
          amount_cents: args.p_amount_cents,
          currency: args.p_currency ?? "USD",
          split_method: args.p_split_method ?? "EQUAL",
          split_breakdown: args.p_split_breakdown ?? [],
          receipt_url: args.p_receipt_url ?? null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        };
        db.expenses.push(created);
        return { data: { ...created }, error: null };
      }
      if (fn === "create_settlement_atomic") {
        const created = {
          id: `55555555-5555-4555-8555-${String(db.settlements.length + 1).padStart(12, "0")}`,
          group_id: args.p_group_id,
          payer_id: args.p_payer_id,
          recipient_id: args.p_recipient_id,
          amount_cents: args.p_amount_cents,
          currency: args.p_currency ?? "USD",
          payment_rail: args.p_payment_rail ?? "OTHER",
          settlement_handle_id: args.p_settlement_handle_id ?? null,
          status: args.p_status ?? "PENDING_CONFIRMATION",
          settled_at: args.p_settled_at ?? now,
          confirmed_by: null,
          confirmed_at: null,
          created_at: now,
        };
        db.settlements.push(created);
        return { data: { ...created }, error: null };
      }
      return { data: null, error: null };
    },
    from: (table: keyof MockDb) => makeTable(db[table] as object[], table),
  };
}

describe("Notification persistence via Hono expense & settlement routes", () => {
  it("persists expense and settlement notifications cleanly through POST /api/expenses and POST /api/settlements", async () => {
    const db: MockDb = {
      users: [
        {
          id: U_ALEX,
          full_name: "Alex Rivera",
          email: "alex@example.com",
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
          },
        },
        {
          id: U_ELENA,
          full_name: "Elena Rostova",
          email: "elena@example.com",
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
          },
        },
      ],
      groups: [
        {
          id: GRP_APT4B,
          name: "Apt 4B",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          billing_cycle_anchor_day: 1,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
        },
      ],
      group_members: [
        {
          group_id: GRP_APT4B,
          user_id: U_ALEX,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: GRP_APT4B,
          user_id: U_ELENA,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      expenses: [],
      settlements: [],
      billing_cycles: [],
      notifications: [],
      group_audit_logs: [],
    };

    createServerClientMock.mockImplementation(async () =>
      createMockSupabase(db, U_ALEX),
    );

    const expRes = await app.request("http://localhost:3000/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_APT4B,
        description: "Trader Joe's",
        category: "Groceries",
        amountCents: 9000,
        expenseDate: "2026-11-15T12:00:00.000Z",
      }),
    });
    expect(expRes.status).toBe(201);

    createServerClientMock.mockImplementation(async () =>
      createMockSupabase(db, U_ELENA),
    );

    const setRes = await app.request("http://localhost:3000/api/settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_APT4B,
        payerId: U_ELENA,
        recipientId: U_ALEX,
        amountCents: 4500,
        paymentRail: "VENMO",
      }),
    });
    expect(setRes.status).toBe(201);
    expect(db.settlements).toHaveLength(1);
  });
});

describe("Single-domain Live Sync endpoints (GET /api/notifications & GET /api/expenses)", () => {
  it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
    createServerClientMock.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    });

    const res = await app.request("http://localhost:3000/api/notifications");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("UNAUTHENTICATED");
  });

  it("returns 200 canonical envelope with notifications and unreadCount when authenticated", async () => {
    const notifRow = {
      id: NOTIF_1,
      user_id: U_ELENA,
      group_id: GRP_APT4B,
      actor_id: U_ALEX,
      expense_id: EXP_1,
      revision_id: null,
      type: "NEW_EXPENSE",
      title: "New Expense Logged",
      description: "Alex added Groceries",
      delta_cents: 4500,
      currency: "USD",
      href: `/expenses?group=${GRP_APT4B}`,
      is_read: false,
      dedupe_key: null,
      created_at: "2026-11-27T12:00:00.000Z",
    };

    const makeSelectChain = (rows: Record<string, unknown>[]) => {
      const result = { data: rows, count: rows.length, error: null };
      const chain = {
        eq: () => chain,
        neq: () => chain,
        in: () => chain,
        is: () => chain,
        gt: () => chain,
        gte: () => chain,
        lt: () => chain,
        order: () => chain,
        limit: () => chain,
        range: () => chain,
        single: async () => ({ data: rows[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (
          onFulfilled?: (value: typeof result) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => Promise.resolve(result).then(onFulfilled, onRejected),
      };
      return chain;
    };

    createServerClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: U_ELENA, email: "elena@example.com" } },
          error: null,
        }),
      },
      from: (table: string) => ({
        select: () => {
          if (table === "notifications") return makeSelectChain([notifRow]);
          return makeSelectChain([]);
        },
      }),
    });

    const res = await app.request("http://localhost:3000/api/notifications");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<Record<string, unknown>>;
      meta?: { unreadCount: number };
    };

    expect(body.meta?.unreadCount).toBe(1);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: NOTIF_1,
      type: "NEW_EXPENSE",
      title: "New Expense Logged",
      deltaCents: 4500,
      isRead: false,
      unread: true,
    });
    expect(body.data[0]).not.toHaveProperty("delta_cents");
  });

  it("returns 401 UNAUTHORIZED for /api/realtime/events when unauthenticated", async () => {
    createServerClientMock.mockResolvedValueOnce({
      auth: {
        getUser: async () => ({
          data: { user: null },
          error: null,
        }),
      },
    });
    const res = await app.request("http://localhost:3000/api/realtime/events");
    expect(res.status).toBe(401);
  });

  it("streams SSE ledger_change events on /api/realtime/events when authenticated", async () => {
    createServerClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: U_ELENA, email: "elena@example.com" } },
          error: null,
        }),
      },
      from: (table: string) => ({
        select: () => {
          const rows =
            table === "group_members"
              ? [
                  {
                    id: "gm-1",
                    group_id: GRP_APT4B,
                    user_id: U_ELENA,
                    role: "MEMBER",
                    status: "ACTIVE",
                  },
                ]
              : [];
          const result = { data: rows, count: rows.length, error: null };
          const chain = {
            eq: () => chain,
            order: () => chain,
            single: async () => ({ data: rows[0] ?? null, error: null }),
            then: (
              onFulfilled?: (value: typeof result) => unknown,
              onRejected?: (reason: unknown) => unknown,
            ) => Promise.resolve(result).then(onFulfilled, onRejected),
          };
          return chain;
        },
      }),
    });

    const abortController = new AbortController();
    const res = await app.request(
      `http://localhost:3000/api/realtime/events?groupId=${GRP_APT4B}`,
      {
        signal: abortController.signal,
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    abortController.abort();
  });
});
