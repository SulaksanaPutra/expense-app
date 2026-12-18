import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationPrefsRequest } from "@/dto/user-settings";

const getUserMock = vi.fn();
const updateUserAuthMock = vi.fn();

interface InMemoryUserRow {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  timezone: string;
  base_currency: string;
  display_currency: string;
  personal_share_cap_cents: number | null;
  auto_include_in_expenses: boolean;
  notification_prefs: NotificationPrefsRequest;
  created_at: string;
}

interface InMemoryGroupRow {
  id: string;
  name: string;
  slug: string;
  group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  default_split_mode: "EQUAL" | "CUSTOM_RATIOS";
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
  split_method: "EQUAL" | "PERCENTAGE" | "EXACT";
  split_breakdown: Array<{
    user_id: string;
    share_cents: number;
    percentage?: number;
  }>;
  receipt_url: string | null;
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
  payment_rail: "VENMO" | "ZELLE" | "CASH_APP" | "CASH" | "OTHER";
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
  user_settings: Array<{
    user_id: string;
    auto_include_in_expenses: boolean;
    notification_prefs: Record<string, unknown>;
    updated_at: string;
  }>;
  expense_reports: Array<{
    id: string;
    expense_id: string;
    group_id: string;
    group_name: string;
    paid_by: string;
    payer_name: string;
    description: string;
    category: string;
    expense_date: string;
    cycle_slug: string;
    amount_cents: number;
    currency: string;
    split_method: string;
    is_locked: boolean;
    synced_at: string;
  }>;
  users: InMemoryUserRow[];
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  expenses: InMemoryExpenseRow[];
  settlements: InMemorySettlementRow[];
  billing_cycles: InMemoryBillingCycleRow[];
  settlement_handles: Array<Record<string, unknown>>;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter = {
    col: string;
    val: unknown;
    op: "eq" | "neq" | "in" | "is";
  };

  function filterRows<T extends object>(
    rows: T[] = [],
    filters: Filter[],
  ): T[] {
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
          range() {
            return builder;
          },
          ilike() {
            return builder;
          },
          async single() {
            const matched = filterRows(rows, filters);
            if (!matched[0])
              return {
                data: null,
                error: { code: "PGRST116", message: "No rows" },
              };
            return { data: matched[0], error: null };
          },
          async maybeSingle() {
            const matched = filterRows(rows, filters);
            return { data: matched[0] ?? null, error: null };
          },
          then<TResult1 = { data: T[]; error: null }>(
            onfulfilled?:
              | ((value: {
                  data: T[];
                  error: null;
                }) => TResult1 | PromiseLike<TResult1>)
              | null,
          ) {
            const matched = filterRows(rows, filters);
            return Promise.resolve({ data: matched, error: null }).then(
              onfulfilled,
            );
          },
        };
        return builder;
      },
      upsert(row: Record<string, unknown>) {
        const existingIdx = rows.findIndex(
          (r) => (r as Record<string, unknown>).user_id === row.user_id,
        );
        let target: Record<string, unknown>;
        if (existingIdx >= 0) {
          Object.assign(rows[existingIdx], row);
          target = rows[existingIdx] as Record<string, unknown>;
        } else {
          target = { ...row };
          rows.push(target as T);
        }
        return {
          select() {
            return {
              async single() {
                return { data: target, error: null };
              },
              async maybeSingle() {
                return { data: target, error: null };
              },
            };
          },
        };
      },
      update(patch: Record<string, unknown>) {
        const filters: Filter[] = [];
        const applyUpdate = () => {
          const matched = filterRows(rows, filters);
          for (const item of matched) {
            Object.assign(item, patch);
          }
          return matched;
        };

        const builder = {
          eq(col: string, val: unknown) {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          select() {
            return {
              async maybeSingle() {
                const matched = applyUpdate();
                return { data: matched[0] ?? null, error: null };
              },
              async single() {
                const matched = applyUpdate();
                return { data: matched[0] ?? null, error: null };
              },
            };
          },
          then<TResult1 = { data: T[]; error: null }>(
            onfulfilled?:
              | ((value: {
                  data: T[];
                  error: null;
                }) => TResult1 | PromiseLike<TResult1>)
              | null,
          ) {
            const matched = applyUpdate();
            return Promise.resolve({ data: matched, error: null }).then(
              onfulfilled,
            );
          },
        };
        return builder;
      },
      delete() {
        const filters: Filter[] = [];
        const applyDelete = () => {
          const matched = filterRows(rows, filters);
          const matchedSet = new Set(matched);
          const remaining = rows.filter((r) => !matchedSet.has(r));
          rows.splice(0, rows.length, ...remaining);
          return matched;
        };
        const builder = {
          eq(col: string, val: unknown) {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          then<TResult1 = { data: T[]; error: null }>(
            onfulfilled?:
              | ((value: {
                  data: T[];
                  error: null;
                }) => TResult1 | PromiseLike<TResult1>)
              | null,
          ) {
            const matched = applyDelete();
            return Promise.resolve({ data: matched, error: null }).then(
              onfulfilled,
            );
          },
        };
        return builder;
      },
    };
  }

  return {
    auth: {
      getUser: getUserMock,
      updateUser: updateUserAuthMock,
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    async rpc(fn: string, args: { p_user_id?: string }) {
      if (fn === "delete_account_atomic") {
        const hasOpenExpense = db.expenses.some(
          (e) =>
            !e.deleted_at &&
            e.split_breakdown.some((b) => b.user_id === args.p_user_id),
        );
        if (hasOpenExpense) {
          return {
            data: null,
            error: {
              code: "P0001",
              message: "UNSETTLED_BALANCES",
              details: "User has unsettled balances",
            },
          };
        }
        return { data: { deleted_user_id: args.p_user_id }, error: null };
      }
      return { data: null, error: null };
    },
    from(table: keyof InMemoryDb) {
      return makeTable((db[table] as unknown as object[] | undefined) ?? []);
    },
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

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

describe("Settings v2 API & Account Guard Integration", () => {
  beforeEach(() => {
    activeDb = {
      user_settings: [
        {
          user_id: "u-alex",
          auto_include_in_expenses: true,
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
            cycle_close_reminder: true,
            monthly_summary_digest: false,
            sms_nudges_opt_in: false,
            auto_settlement_reminders: true,
            default_split_method: "EQUAL",
          },
          updated_at: "2026-11-01T10:00:00.000Z",
        },
      ],
      expense_reports: [
        {
          id: "rep-1",
          expense_id: "exp-1",
          group_id: "grp-apt4b",
          group_name: "Apt 4B Roommates",
          paid_by: "u-alex",
          payer_name: "Alex Rivera",
          description: "Trader Joe's",
          category: "Groceries & Food",
          expense_date: "2026-11-10T12:00:00.000Z",
          cycle_slug: "2026-11",
          amount_cents: 12000,
          currency: "USD",
          split_method: "EQUAL",
          is_locked: false,
          synced_at: "2026-11-10T12:00:00.000Z",
        },
      ],
      users: [
        {
          id: "u-alex",
          full_name: "Alex Rivera",
          email: "alex@example.com",
          phone_number: "+1 (415) 890-3412",
          timezone: "America/Los_Angeles",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: 160000,
          auto_include_in_expenses: true,
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
            cycle_close_reminder: true,
            monthly_summary_digest: false,
          },
          created_at: "2024-03-15T10:00:00.000Z",
        },
        {
          id: "u-elena",
          full_name: "Elena Rostova",
          email: "elena@example.com",
          phone_number: null,
          timezone: "UTC",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          auto_include_in_expenses: true,
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
            cycle_close_reminder: true,
            monthly_summary_digest: false,
          },
          created_at: "2024-02-01T10:00:00.000Z",
        },
      ],
      groups: [
        {
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b-roommates",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          billing_cycle_anchor_day: 1,
          created_at: "2024-01-15T10:00:00.000Z",
        },
        {
          id: "grp-trip",
          name: "Tokyo Trip",
          slug: "tokyo-trip",
          group_type: "TRIP",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          billing_cycle_anchor_day: 1,
          created_at: "2024-03-01T10:00:00.000Z",
        },
      ],
      group_members: [
        {
          group_id: "grp-apt4b",
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2024-01-15T10:00:00.000Z",
        },
        {
          group_id: "grp-apt4b",
          user_id: "u-elena",
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2024-01-16T10:00:00.000Z",
        },
        {
          group_id: "grp-trip",
          user_id: "u-alex",
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2024-03-01T10:00:00.000Z",
        },
        {
          group_id: "grp-trip",
          user_id: "u-elena",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2024-03-01T10:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "exp-1",
          group_id: "grp-apt4b",
          created_by: "u-alex",
          paid_by: "u-alex",
          description: "Trader Joe's",
          category: "Groceries & Food",
          expense_date: "2026-11-10T12:00:00.000Z",
          amount_cents: 12000,
          currency: "USD",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: "u-alex", share_cents: 6000 },
            { user_id: "u-elena", share_cents: 6000 },
          ],
          receipt_url: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
      ],
      settlements: [],
      billing_cycles: [],
      settlement_handles: [],
    };

    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "u-alex",
          email: "alex@example.com",
          user_metadata: { full_name: "Alex Rivera" },
        },
      },
      error: null,
    });
    updateUserAuthMock.mockResolvedValue({ data: { user: {} }, error: null });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("loads user settings via GET /api/settings/user", async () => {
    const res = await app.request("http://localhost:3000/api/settings/user");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        userId: string;
        autoIncludeInExpenses: boolean;
        notificationPrefs: {
          newExpenseAdded: boolean;
          settlementRecorded: boolean;
          cycleCloseReminder: boolean;
          monthlySummaryDigest: boolean;
        };
      };
    };

    expect(body.data.userId).toBe("u-alex");
    expect(body.data.autoIncludeInExpenses).toBe(true);
    expect(body.data.notificationPrefs).toMatchObject({
      newExpenseAdded: true,
      settlementRecorded: true,
      cycleCloseReminder: true,
      monthlySummaryDigest: false,
    });
  });

  it("persists user settings via PATCH /api/settings/user and reloads cleanly via GET", async () => {
    const patchRes = await app.request(
      "http://localhost:3000/api/settings/user",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoIncludeInExpenses: false,
          notificationPrefs: {
            newExpenseAdded: false,
            settlementRecorded: true,
            cycleCloseReminder: false,
            monthlySummaryDigest: true,
          },
        }),
      },
    );
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      data: {
        autoIncludeInExpenses: boolean;
        notificationPrefs: {
          newExpenseAdded: boolean;
          settlementRecorded: boolean;
          cycleCloseReminder: boolean;
          monthlySummaryDigest: boolean;
        };
      };
    };

    expect(patchBody.data).toMatchObject({
      autoIncludeInExpenses: false,
      notificationPrefs: {
        newExpenseAdded: false,
        settlementRecorded: true,
        cycleCloseReminder: false,
        monthlySummaryDigest: true,
      },
    });

    const getRes = await app.request("http://localhost:3000/api/settings/user");
    expect(getRes.status).toBe(200);
    const reloaded = (await getRes.json()) as {
      data: typeof patchBody.data;
    };
    expect(reloaded.data).toMatchObject(patchBody.data);
    expect(activeDb.user_settings[0].auto_include_in_expenses).toBe(false);
  });

  it("rejects invalid autoIncludeInExpenses and defaultSplitMethod on PATCH /api/settings/user", async () => {
    const badAuto = await app.request(
      "http://localhost:3000/api/settings/user",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoIncludeInExpenses: "yes" }),
      },
    );
    expect(badAuto.status).toBe(400);

    const badSplit = await app.request(
      "http://localhost:3000/api/settings/user",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notificationPrefs: { defaultSplitMethod: "INVALID" },
        }),
      },
    );
    expect(badSplit.status).toBe(400);
  });

  it("exports full ledger history across all groups via GET /api/expenses/report", async () => {
    const jsonRes = await app.request(
      "http://localhost:3000/api/expenses/report",
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get("content-type")).toContain("application/json");
    const jsonBody = (await jsonRes.json()) as {
      data: Array<{ id: string; description: string }>;
    };
    expect(jsonBody.data).toHaveLength(1);
    expect(jsonBody.data[0].description).toBe("Trader Joe's");
  });

  it("blocks DELETE /api/account when user has a non-zero net balance in any group", async () => {
    const blockedRes = await app.request("http://localhost:3000/api/account", {
      method: "DELETE",
    });
    expect(blockedRes.status).toBe(409);
    const blockedBody = (await blockedRes.json()) as {
      code?: string;
      details?: { code?: string };
    };
    expect(blockedBody.code).toBe("DOMAIN_CONFLICT");
    expect(blockedBody.details?.code).toBe("P0001");
  });
});
