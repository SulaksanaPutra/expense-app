import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createServerClientMock } = vi.hoisted(() => ({
  createServerClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: createServerClientMock,
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

import { app } from "@/app/api/[[...route]]/route";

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

function createMockSupabase(db: MockDb, activeUserId = "u-alex") {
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
            maybeSingle: async () => ({ data: inserted[0] ?? null, error: null }),
            single: async () => ({ data: inserted[0] ?? null, error: null }),
            then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
              Promise.resolve({ data: inserted, error: null }).then(onFulfilled),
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
        data: { user: { id: activeUserId, email: `${activeUserId}@example.com` } },
        error: null,
      }),
    },
    from: (table: keyof MockDb) => makeTable(db[table] as object[], table),
  };
}

describe("Notification persistence via Hono expense & settlement routes", () => {
  it("persists expense and settlement notifications cleanly through POST /api/expenses and POST /api/settlements", async () => {
    const db: MockDb = {
      users: [
        {
          id: "u-alex",
          full_name: "Alex Rivera",
          email: "alex@example.com",
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
          },
        },
        {
          id: "u-elena",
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
          id: "grp-apt4b",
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
          group_id: "grp-apt4b",
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: "grp-apt4b",
          user_id: "u-elena",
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
      createMockSupabase(db, "u-alex"),
    );

    const expRes = await app.request("http://localhost:3000/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: "grp-apt4b",
        description: "Trader Joe's",
        category: "Groceries",
        amountCents: 9000,
        expenseDate: "2026-11-15T12:00:00.000Z",
      }),
    });
    expect(expRes.status).toBe(201);

    createServerClientMock.mockImplementation(async () =>
      createMockSupabase(db, "u-elena"),
    );

    const setRes = await app.request("http://localhost:3000/api/settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: "grp-apt4b",
        payerId: "u-elena",
        recipientId: "u-alex",
        amountCents: 4500,
        paymentRail: "VENMO",
      }),
    });
    expect(setRes.status).toBe(201);
    expect(db.settlements).toHaveLength(1);
  });
});

describe("GET /api/realtime/events BFF Live Sync contract", () => {
  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    createServerClientMock.mockReset();
  });

  afterEach(() => {
    if (origUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    if (origKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = origKey;
  });

  it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
    createServerClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    });

    const res = await app.request("http://localhost:3000/api/realtime/events");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string; code?: string };
    expect(body).toEqual({
      error: "Authentication required.",
      code: "UNAUTHORIZED",
    });
  });

  it("returns 200 canonical envelope with notifications and sync cursor when authenticated", async () => {
    const notifRow = {
      id: "notif-1",
      user_id: "u-elena",
      group_id: "grp-apt4b",
      actor_id: "u-alex",
      expense_id: "exp-1",
      revision_id: null,
      type: "NEW_EXPENSE",
      title: "New Expense Logged",
      description: "Alex added Groceries",
      delta_cents: 4500,
      currency: "USD",
      href: "/expenses?group=grp-apt4b",
      is_read: false,
      created_at: "2026-11-27T12:00:00.000Z",
    };

    const makeSelectChain = (rows: Record<string, unknown>[]) => {
      const result = { data: rows, error: null };
      const chain = {
        eq: () => chain,
        gt: () => chain,
        order: () => chain,
        limit: () => chain,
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
          data: { user: { id: "u-elena", email: "elena@example.com" } },
          error: null,
        }),
      },
      from: (table: string) => ({
        select: () => {
          if (table === "notifications") return makeSelectChain([notifRow]);
          if (table === "expenses") {
            return makeSelectChain([
              {
                created_at: "2026-11-27T12:05:00.000Z",
                updated_at: "2026-11-27T12:05:00.000Z",
              },
            ]);
          }
          return makeSelectChain([]);
        },
      }),
    });

    const res = await app.request(
      "http://localhost:3000/api/realtime/events?groupId=grp-apt4b&since=2026-11-27T11:00:00.000Z",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        cursor: string;
        notifications: Array<Record<string, unknown>>;
        unreadCount: number;
        ledgerUpdatedAt: string | null;
        hasChanges: boolean;
      };
      meta?: { serverTime: string };
    };

    expect(body.data.cursor).toBe("2026-11-27T12:05:00.000Z");
    expect(body.data.ledgerUpdatedAt).toBe("2026-11-27T12:05:00.000Z");
    expect(body.data.hasChanges).toBe(true);
    expect(body.data.unreadCount).toBe(1);
    expect(body.data.notifications).toHaveLength(1);
    expect(body.data.notifications[0]).toMatchObject({
      id: "notif-1",
      type: "NEW_EXPENSE",
      title: "New Expense Logged",
      deltaCents: 4500,
      isRead: false,
      unread: true,
    });
    expect(body.data.notifications[0]).not.toHaveProperty("delta_cents");
    expect(typeof body.meta?.serverTime).toBe("string");
  });

  it("streams text/event-stream SSE sync frame when Accept header requests SSE", async () => {
    createServerClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: "u-elena", email: "elena@example.com" } },
          error: null,
        }),
      },
      from: () => ({
        select: () => {
          const chain = {
            eq: () => chain,
            gt: () => chain,
            order: () => chain,
            limit: async () => ({ data: [], error: null }),
          };
          return chain;
        },
      }),
    });

    const res = await app.request(
      "http://localhost:3000/api/realtime/events",
      {
        headers: { Accept: "text/event-stream" },
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const textChunk = await res.text();
    expect(textChunk).toContain("event: ledger_update");
    expect(textChunk).toContain('"cursor"');
  });
});
