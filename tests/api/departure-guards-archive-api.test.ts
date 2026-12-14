import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeEqualSplit } from "@/lib/expense-splits";

const getUserMock = vi.fn();
const deleteAuthUserMock = vi.fn();

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";
const GRP_TAHOE = "11111111-1111-4111-8111-111111111102";
const GRP_ARCHIVED = "11111111-1111-4111-8111-111111111103";

const U_ADMIN = "22222222-2222-4222-8222-222222222201";
const U_ELENA = "22222222-2222-4222-8222-222222222202";
const U_MARCUS = "22222222-2222-4222-8222-222222222203";
const U_ZERO = "22222222-2222-4222-8222-222222222204";

interface InMemoryUserRow {
  id: string;
  email: string;
  full_name: string;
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
  lease_end_date: string | null;
  trip_auto_archive_enabled: boolean;
  trip_auto_archive_days: number;
  residential_lease_prompt_enabled: boolean;
  zero_balance_since: string | null;
  lease_prompt_snoozed_until: string | null;
  archived_at: string | null;
  archived_by: string | null;
  invite_token: string;
  invite_token_version: number;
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
  split_method: "EQUAL" | "PERCENTAGE" | "EXACT";
  split_breakdown: Array<{
    user_id: string;
    share_cents: number;
    percentage?: number;
  }>;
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
  status: "CONFIRMED" | "PENDING_CONFIRMATION";
  settled_at: string;
}

interface InMemoryDb {
  users: InMemoryUserRow[];
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  expenses: InMemoryExpenseRow[];
  settlements: InMemorySettlementRow[];
  group_audit_logs: Array<Record<string, unknown>>;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter = {
    col: string;
    val: unknown;
    op: "eq" | "neq" | "in" | "is";
  };

  function filterRows<T extends object>(rows: T[] = [], filters: Filter[]): T[] {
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
          is(col: string, val: null) {
            filters.push({ col, val, op: "is" });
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
          async maybeSingle() {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          async single() {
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
            settled_at: rec.settled_at ?? new Date().toISOString(),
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
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          is(col: string, val: unknown) {
            filters.push({ col, val, op: "is" });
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
      delete() {
        const filters: Filter[] = [];
        const apply = () => {
          const matched = filterRows(rows, filters);
          const set = new Set(matched);
          const remaining = rows.filter((r) => !set.has(r));
          rows.splice(0, rows.length, ...remaining);
          return matched;
        };
        const builder = {
          eq(col: string, val: unknown) {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          select: () => ({
            maybeSingle: async () => ({ data: apply()[0] ?? null, error: null }),
            single: async () => {
              const matched = apply();
              if (!matched[0]) return { data: null, error: { code: "PGRST116", message: "No rows" } };
              return { data: matched[0], error: null };
            },
          }),
          then: (cb: (v: { data: T[]; error: null }) => unknown) =>
            Promise.resolve({ data: apply(), error: null }).then(cb),
        };
        return builder;
      },
    };
  }

  return {
    auth: {
      getUser: getUserMock,
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "delete_account_atomic") {
        const uid = String(args.p_user_id ?? "");
        const hasBalance = db.expenses.some(
          (e) => !e.deleted_at && e.split_breakdown.some((b) => b.user_id === uid),
        );
        if (hasBalance) {
          return { data: null, error: { code: "P0001", message: "UNSETTLED_BALANCES" } };
        }
        return { data: { deleted_user_id: uid }, error: null };
      }
      if (fn === "create_expense_atomic") {
        const grp = db.groups.find((g) => g.id === args.p_group_id);
        if (grp?.status === "ARCHIVED") {
          return { data: null, error: { code: "P0001", message: "GROUP_ARCHIVED" } };
        }
        const actorMember = db.group_members.find(
          (m) => m.group_id === args.p_group_id && m.user_id === args.p_actor_id && m.status === "ACTIVE",
        );
        if (!actorMember) {
          return { data: null, error: { code: "42501", message: "ACTIVE_GROUP_MEMBERSHIP_REQUIRED" } };
        }
        const now = new Date().toISOString();
        const created = {
          id: `exp-${db.expenses.length + 1}`,
          group_id: String(args.p_group_id),
          created_by: String(args.p_actor_id),
          paid_by: String(args.p_paid_by),
          description: String(args.p_description),
          category: String(args.p_category),
          expense_date: String(args.p_expense_date ?? now.slice(0, 10)),
          amount_cents: Number(args.p_amount_cents),
          currency: String(args.p_currency ?? "USD"),
          split_method: (args.p_split_method as InMemoryExpenseRow["split_method"]) ?? "EQUAL",
          split_breakdown: (args.p_split_breakdown as InMemoryExpenseRow["split_breakdown"]) ?? [],
          receipt_url: (args.p_receipt_url as string | null) ?? null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        };
        db.expenses.push(created);
        return { data: created, error: null };
      }
      if (fn === "create_settlement_atomic") {
        const grp = db.groups.find((g) => g.id === args.p_group_id);
        if (grp?.status === "ARCHIVED") {
          return { data: null, error: { code: "P0001", message: "GROUP_ARCHIVED" } };
        }
        const now = new Date().toISOString();
        const created = {
          id: `set-${db.settlements.length + 1}`,
          group_id: String(args.p_group_id),
          payer_id: String(args.p_payer_id),
          recipient_id: String(args.p_recipient_id),
          amount_cents: Number(args.p_amount_cents),
          currency: String(args.p_currency ?? "USD"),
          payment_rail: String(args.p_payment_rail ?? "VENMO") as InMemorySettlementRow["payment_rail"],
          settlement_handle_id: (args.p_settlement_handle_id as string | null) ?? null,
          status: "PENDING" as InMemorySettlementRow["status"],
          settled_at: now,
          confirmed_by: null,
          confirmed_at: null,
          created_at: now,
        };
        db.settlements.push(created);
        return { data: created, error: null };
      }
      return { data: null, error: null };
    },
    from: (table: keyof InMemoryDb) =>
      makeTable((db[table] as unknown as object[] | undefined) ?? [], table),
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
  createWrappedClient: async () => wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

const mockAdminClient = () => ({
  ...createInMemorySupabase(activeDb),
  auth: {
    admin: {
      deleteUser: deleteAuthUserMock,
    },
  },
});

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => true,
  createAdminClient: () => mockAdminClient(),
  createWrappedAdminClient: () => wrapSupabaseClient(mockAdminClient() as never),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Departure Guards, Archive/Restore & Zero-Balance Account Deletion APIs", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
    getUserMock.mockReset();
    deleteAuthUserMock.mockReset();
    deleteAuthUserMock.mockResolvedValue({ error: null });

    activeDb = {
      users: [
        { id: U_ADMIN, email: "alex@example.com", full_name: "Alex Rivera" },
        { id: U_ELENA, email: "elena@example.com", full_name: "Elena Rostova" },
        { id: U_MARCUS, email: "marcus@example.com", full_name: "Marcus Vance" },
        { id: U_ZERO, email: "zero@example.com", full_name: "Zero User" },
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
          lease_end_date: null,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: true,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "tok-1",
          invite_token_version: 1,
          created_at: "2026-09-01T00:00:00.000Z",
        },
        {
          id: GRP_TAHOE,
          name: "Tahoe Trip",
          slug: "tahoe-trip",
          group_type: "TRIP",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          simplify_debts: true,
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          lease_end_date: null,
          trip_auto_archive_enabled: true,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: false,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "tok-2",
          invite_token_version: 1,
          created_at: "2026-10-01T00:00:00.000Z",
        },
        {
          id: GRP_ARCHIVED,
          name: "Old Villa",
          slug: "old-villa",
          group_type: "TRIP",
          status: "ARCHIVED",
          base_currency: "EUR",
          default_split_mode: "EQUAL",
          simplify_debts: true,
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          lease_end_date: null,
          trip_auto_archive_enabled: true,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: false,
          zero_balance_since: "2025-09-01T00:00:00.000Z",
          lease_prompt_snoozed_until: null,
          archived_at: "2025-09-15T00:00:00.000Z",
          archived_by: U_ADMIN,
          invite_token: "tok-3",
          invite_token_version: 1,
          created_at: "2025-08-01T00:00:00.000Z",
        },
      ],
      group_members: [
        {
          group_id: GRP_APT4B,
          user_id: U_ADMIN,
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
        {
          group_id: GRP_TAHOE,
          user_id: U_ADMIN,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: GRP_TAHOE,
          user_id: U_ZERO,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-02T00:00:00.000Z",
        },
        {
          group_id: GRP_ARCHIVED,
          user_id: U_ADMIN,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2025-08-01T00:00:00.000Z",
        },
        {
          group_id: GRP_ARCHIVED,
          user_id: U_ELENA,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2025-08-01T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "exp-1",
          group_id: GRP_APT4B,
          created_by: U_ADMIN,
          paid_by: U_ADMIN,
          description: "November Rent",
          category: "Rent",
          expense_date: "2026-11-01T10:00:00.000Z",
          amount_cents: 30000,
          currency: "USD",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: U_ADMIN, share_cents: 10000 },
            { user_id: U_ELENA, share_cents: 10000 },
            { user_id: U_MARCUS, share_cents: 10000 },
          ],
          deleted_at: null,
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
    if (originalServiceKey === undefined)
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey;
  });

  it("blocks account deletion when net_balance_cents != 0 and allows leave and deletion when balanced at zero", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ELENA, email: "elena@example.com" } },
      error: null,
    });
    const blockedAccountDelete = await app.request(
      "http://localhost:3000/api/account",
      { method: "DELETE" },
    );
    expect(blockedAccountDelete.status).toBe(409);
    const blockedDeleteJson = (await blockedAccountDelete.json()) as {
      code: string;
      details?: { code?: string };
    };
    expect(blockedDeleteJson.code).toBe("DOMAIN_CONFLICT");
    expect(blockedDeleteJson.details?.code).toBe("P0001");

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ZERO, email: "zero@example.com" } },
      error: null,
    });
    const allowedLeaveRes = await app.request(
      `http://localhost:3000/api/group-members/${U_ZERO}?groupId=${GRP_TAHOE}`,
      { method: "DELETE" },
    );
    expect(allowedLeaveRes.status).toBe(200);
    expect(
      activeDb.group_members.some(
        (m) => m.group_id === GRP_TAHOE && m.user_id === U_ZERO,
      ),
    ).toBe(false);

    const allowedAccountDelete = await app.request(
      "http://localhost:3000/api/account",
      { method: "DELETE" },
    );
    expect(allowedAccountDelete.status).toBe(200);
  });

  it("transitions ADMIN force-removed member with non-zero balance to FORMER_MEMBER, excludes them from future default splits, and still permits debt settlement", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ELENA, email: "elena@example.com" } },
      error: null,
    });
    const forbiddenRes = await app.request(
      `http://localhost:3000/api/group-members/${U_MARCUS}?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(forbiddenRes.status).toBe(403);

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ADMIN, email: "alex@example.com" } },
      error: null,
    });
    const removeRes = await app.request(
      `http://localhost:3000/api/group-members/${U_MARCUS}?groupId=${GRP_APT4B}`,
      { method: "DELETE" },
    );
    expect(removeRes.status).toBe(200);
    const removeJson = (await removeRes.json()) as {
      data: { groupId: string; userId: string };
    };
    expect(removeJson.data).toEqual({ groupId: GRP_APT4B, userId: U_MARCUS });

    const activeIds = activeDb.group_members
      .filter((m) => m.group_id === GRP_APT4B && m.status === "ACTIVE")
      .map((m) => m.user_id);
    const futureDefault = computeEqualSplit({
      amountCents: 10001,
      paidBy: U_ADMIN,
      participantIds: activeIds,
    });
    expect(futureDefault.map((item) => item.user_id)).toEqual([U_ADMIN, U_ELENA]);
    expect(futureDefault.reduce((s, i) => s + i.share_cents, 0)).toBe(10001);

    const newExpenseRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          description: "Internet Bill",
          category: "Utilities",
          amountCents: 6000,
        }),
      },
    );
    expect(newExpenseRes.status).toBe(201);
    const newExpJson = (await newExpenseRes.json()) as {
      data: { splitBreakdown: Array<{ userId: string }> };
    };
    expect(newExpJson.data.splitBreakdown).toHaveLength(2);
    expect(
      newExpJson.data.splitBreakdown.some((b) => b.userId === U_MARCUS),
    ).toBe(false);

    getUserMock.mockResolvedValue({
      data: { user: { id: U_MARCUS, email: "marcus@example.com" } },
      error: null,
    });
    const formerExpRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          description: "Unauthorized Coffee",
          category: "Food",
          amountCents: 500,
        }),
      },
    );
    expect(formerExpRes.status).toBe(404);

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ADMIN, email: "alex@example.com" } },
      error: null,
    });
    const formerSettleRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          payerId: U_MARCUS,
          recipientId: U_ADMIN,
          amountCents: 10000,
          paymentRail: "VENMO",
        }),
      },
    );
    expect(formerSettleRes.status).toBe(201);
  });

  it("rejects all Expense and Settlement writes on ARCHIVED groups", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ADMIN, email: "alex@example.com" } },
      error: null,
    });
    const expRes = await app.request("http://localhost:3000/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_ARCHIVED,
        description: "Late Charge",
        category: "Travel",
        amountCents: 1500,
      }),
    });
    expect(expRes.status).toBe(409);
    expect(((await expRes.json()) as { code: string; details?: { supabaseMessage?: string } }).details?.supabaseMessage).toBe(
      "GROUP_ARCHIVED",
    );

    const settleRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_ARCHIVED,
          payerId: U_ELENA,
          recipientId: U_ADMIN,
          amountCents: 1000,
          paymentRail: "VENMO",
        }),
      },
    );
    expect(settleRes.status).toBe(409);
    expect(((await settleRes.json()) as { code: string; details?: { supabaseMessage?: string } }).details?.supabaseMessage).toBe(
      "GROUP_ARCHIVED",
    );
  });

  it("allows ADMIN to archive a group with unsettled balances, restore it to ACTIVE, and enforces $0.00-gated permanent Delete", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: U_ELENA, email: "elena@example.com" } },
      error: null,
    });
    const forbiddenArchive = await app.request(
      `http://localhost:3000/api/groups/${GRP_APT4B}/archive`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
    );
    expect(forbiddenArchive.status).toBe(403);

    getUserMock.mockResolvedValue({
      data: { user: { id: U_ADMIN, email: "alex@example.com" } },
      error: null,
    });
    const archiveRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_APT4B}/archive`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    expect(archiveRes.status).toBe(200);
    expect(((await archiveRes.json()) as { data: { status: string } }).data.status).toBe(
      "ARCHIVED",
    );

    const restoreRes = await app.request(
      `http://localhost:3000/api/groups/${GRP_APT4B}/restore`,
      { method: "POST" },
    );
    expect(restoreRes.status).toBe(200);
    expect(((await restoreRes.json()) as { data: { status: string } }).data.status).toBe(
      "ACTIVE",
    );

    const allowedDelete = await app.request(
      `http://localhost:3000/api/groups/${GRP_ARCHIVED}`,
      { method: "DELETE" },
    );
    expect(allowedDelete.status).toBe(200);
    expect(activeDb.groups.some((g) => g.id === GRP_ARCHIVED)).toBe(false);
  });
});
