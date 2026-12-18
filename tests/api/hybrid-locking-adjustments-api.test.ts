import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";

const getUserMock = vi.fn();

interface InMemoryGroupRow {
  id: string;
  name: string;
  slug: string;
  group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  default_split_mode: "EQUAL" | "CUSTOM_RATIOS";
  simplify_debts: boolean;
  allow_any_member_add_expense: boolean;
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

interface InMemoryBillingCycleRow {
  id: string;
  group_id: string;
  period_start: string;
  period_end: string;
  status: "OPEN" | "CLOSED";
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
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

interface Store {
  groups: InMemoryGroupRow[];
  group_members: InMemoryMemberRow[];
  expenses: InMemoryExpenseRow[];
  billing_cycles: InMemoryBillingCycleRow[];
  settlements: InMemorySettlementRow[];
  expense_adjustments: Array<Record<string, unknown>>;
  group_audit_logs: Array<Record<string, unknown>>;
  users: Array<{ id: string; full_name: string; email: string }>;
}

let store: Store;

function makeMockSupabase() {
  return {
    auth: {
      getUser: getUserMock,
    },
    from(table: keyof Store) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let pendingOp: "select" | "insert" | "update" = "select";
      let insertPayload: Record<string, unknown> | null = null;
      let updatePayload: Record<string, unknown> | null = null;
      let rangeBounds: [number, number] | null = null;
      let wantCount = false;

      const applyFilters = (rows: Record<string, unknown>[]) =>
        rows.filter((r) => filters.every((fn) => fn(r)));

      const execute = async () => {
        const list =
          (store[table] as unknown as Record<string, unknown>[] | undefined) ??
          [];
        if (pendingOp === "insert" && insertPayload) {
          const created: Record<string, unknown> = {
            id: insertPayload.id ?? crypto.randomUUID(),
            created_at: new Date().toISOString(),
            settled_at: insertPayload.settled_at ?? new Date().toISOString(),
            is_locked: insertPayload.is_locked ?? false,
            deleted_at: insertPayload.deleted_at ?? null,
            is_recurring_generated:
              insertPayload.is_recurring_generated ?? false,
            recurring_rule_id: insertPayload.recurring_rule_id ?? null,
            adjustment_for_expense_id:
              insertPayload.adjustment_for_expense_id ?? null,
            ...insertPayload,
          };
          list.push(created);
          return { data: created, error: null };
        }
        if (pendingOp === "update" && updatePayload) {
          const matched = applyFilters(list);
          for (const row of matched) {
            Object.assign(row, updatePayload);
          }
          return { data: matched[0] ?? null, error: null };
        }
        const matched = applyFilters(list);
        const totalCount = matched.length;
        const sliced = rangeBounds
          ? matched.slice(rangeBounds[0], rangeBounds[1] + 1)
          : matched;
        return {
          data: sliced,
          error: null,
          ...(wantCount ? { count: totalCount } : {}),
        };
      };

      const builder: Record<string, unknown> = {
        select(_cols?: string, opts?: { count?: string }) {
          if (opts?.count) {
            wantCount = true;
          }
          return builder;
        },
        insert(payload: Record<string, unknown> | Record<string, unknown>[]) {
          pendingOp = "insert";
          insertPayload = Array.isArray(payload) ? payload[0] : payload;
          return builder;
        },
        update(payload: Record<string, unknown>) {
          pendingOp = "update";
          updatePayload = payload;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return builder;
        },
        neq(col: string, val: unknown) {
          filters.push((row) => row[col] !== val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((row) => vals.includes(row[col]));
          return builder;
        },
        is(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return builder;
        },
        gte(col: string, val: string) {
          filters.push((row) => String(row[col] ?? "") >= val);
          return builder;
        },
        lte(col: string, val: string) {
          filters.push((row) => String(row[col] ?? "") <= val);
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        range(from: number, to: number) {
          rangeBounds = [from, to];
          return builder;
        },
        async single() {
          const res = await execute();
          const row = Array.isArray(res.data)
            ? (res.data[0] ?? null)
            : res.data;
          return { data: row, error: res.error };
        },
        async maybeSingle() {
          const res = await execute();
          const row = Array.isArray(res.data)
            ? (res.data[0] ?? null)
            : res.data;
          return { data: row, error: res.error };
        },
        then(
          onFulfilled: (value: { data: unknown; error: null }) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) {
          return execute().then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "close_billing_cycle_atomic") {
        const groupIdArg = String(args.p_group_id ?? "");
        const periodStart = String(args.p_period_start ?? "");
        const periodEnd = String(args.p_period_end ?? "");
        const closedBy = String(args.p_closed_by ?? "");

        const actor = store.group_members.find(
          (m) =>
            m.group_id === groupIdArg &&
            m.user_id === closedBy &&
            m.status === "ACTIVE",
        );
        if (!actor || actor.role !== "ADMIN") {
          return {
            data: null,
            error: { code: "42501", message: "Group admin required" },
          };
        }

        const existingClosed = store.billing_cycles.find(
          (c) =>
            c.group_id === groupIdArg &&
            c.period_start === periodStart &&
            c.period_end === periodEnd &&
            c.status === "CLOSED",
        );
        if (existingClosed) {
          return {
            data: null,
            error: { code: "23505", message: "Billing cycle already closed" },
          };
        }

        let lockedCount = 0;
        for (const exp of store.expenses) {
          if (exp.group_id !== groupIdArg || exp.deleted_at !== null) continue;
          const expDate = exp.expense_date.slice(0, 10);
          if (expDate >= periodStart && expDate <= periodEnd) {
            exp.is_locked = true;
            lockedCount += 1;
          }
        }

        const cycleId = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        store.billing_cycles.push({
          id: cycleId,
          group_id: groupIdArg,
          period_start: periodStart,
          period_end: periodEnd,
          status: "CLOSED",
          closed_by: closedBy,
          closed_at: nowIso,
          created_at: nowIso,
        });
        store.group_audit_logs.push({
          id: crypto.randomUUID(),
          group_id: groupIdArg,
          actor_id: closedBy,
          event_type: "BILLING_CYCLE_CLOSED",
          created_at: nowIso,
        });

        return {
          data: {
            billing_cycle_id: cycleId,
            auto_settlements_created: 0,
            locked_expense_count: lockedCount,
          },
          error: null,
        };
      }

      if (fn === "create_settlement_atomic") {
        const groupIdArg = String(args.p_group_id ?? "");
        const payerId = String(args.p_payer_id ?? "");
        const recipientId = String(args.p_recipient_id ?? "");
        const amountCents = Number(args.p_amount_cents ?? 0);
        const currency = String(args.p_currency ?? "USD");
        const paymentRail = String(
          args.p_payment_rail ?? "OTHER",
        ) as InMemorySettlementRow["payment_rail"];
        const settlementHandleId =
          (args.p_settlement_handle_id as string | null | undefined) ?? null;
        const nowIso = new Date().toISOString();

        const created = {
          id: crypto.randomUUID(),
          group_id: groupIdArg,
          payer_id: payerId,
          recipient_id: recipientId,
          amount_cents: amountCents,
          currency,
          payment_rail: paymentRail,
          settlement_handle_id: settlementHandleId,
          status: "PENDING_CONFIRMATION" as const,
          confirmed_by: null,
          confirmed_at: null,
          settled_at: nowIso,
        };
        store.settlements.push(created);
        return { data: created, error: null };
      }

      if (fn === "confirm_settlement_atomic") {
        const groupIdArg = String(args.p_group_id ?? "");
        const settlementId = String(args.p_settlement_id ?? "");
        const actorId = String(args.p_actor_id ?? "");
        const target = store.settlements.find(
          (s) => s.id === settlementId && s.group_id === groupIdArg,
        );
        if (!target) {
          return {
            data: null,
            error: { code: "P0002", message: "Settlement not found" },
          };
        }
        const nowIso = new Date().toISOString();
        target.status = "CONFIRMED";
        const confirmed = {
          ...target,
          confirmed_by: actorId,
          confirmed_at: nowIso,
        };
        Object.assign(target, confirmed);

        for (const exp of store.expenses) {
          if (exp.group_id !== groupIdArg || exp.deleted_at !== null) continue;
          const involved = new Set<string>([
            exp.paid_by,
            ...exp.split_breakdown.map((b) => b.user_id),
          ]);
          if (
            involved.has(target.payer_id) &&
            involved.has(target.recipient_id)
          ) {
            exp.is_locked = true;
          }
        }

        return { data: confirmed, error: null };
      }

      if (fn === "update_expense_atomic") {
        const groupIdArg = String(args.p_group_id ?? "");
        const expenseId = String(args.p_expense_id ?? "");
        const target = store.expenses.find(
          (e) => e.id === expenseId && e.group_id === groupIdArg,
        );
        if (!target) {
          return {
            data: null,
            error: { code: "P0002", message: "Expense not found" },
          };
        }
        if (target.is_locked) {
          return {
            data: null,
            error: {
              code: "P0001",
              message: "Locked expense cannot be edited",
            },
          };
        }
        return { data: target, error: null };
      }

      if (fn === "delete_expense_atomic") {
        const groupIdArg = String(args.p_group_id ?? "");
        const expenseId = String(args.p_expense_id ?? "");
        const target = store.expenses.find(
          (e) => e.id === expenseId && e.group_id === groupIdArg,
        );
        if (!target) {
          return {
            data: null,
            error: { code: "P0002", message: "Expense not found" },
          };
        }
        if (target.is_locked) {
          return {
            data: null,
            error: {
              code: "P0001",
              message: "Locked expense cannot be deleted",
            },
          };
        }
        target.deleted_at = new Date().toISOString();
        return { data: target, error: null };
      }

      if (fn === "create_expense_adjustment_atomic") {
        const groupIdArg = String(args.p_group_id ?? "");
        const expenseId = String(args.p_expense_id ?? "");
        const actorId = String(args.p_actor_id ?? "");
        const paidBy = String(args.p_paid_by ?? "");
        const reason = String(args.p_reason ?? "");
        const deltaCents = Number(args.p_delta_cents ?? 0);
        const currency = String(args.p_currency ?? "USD");
        const splitMethod = String(args.p_split_method ?? "EQUAL");
        const splitBreakdown = args.p_split_breakdown ?? [];

        const target = store.expenses.find(
          (e) => e.id === expenseId && e.group_id === groupIdArg,
        );
        if (!target) {
          return {
            data: null,
            error: { code: "P0002", message: "Target expense not found" },
          };
        }
        if (!target.is_locked) {
          return {
            data: null,
            error: {
              code: "P0001",
              message:
                "Target expense must be locked before creating an adjustment",
            },
          };
        }

        const created = {
          id: crypto.randomUUID(),
          group_id: groupIdArg,
          expense_id: expenseId,
          created_by: actorId,
          paid_by: paidBy,
          reason,
          delta_cents: deltaCents,
          currency,
          split_method: splitMethod,
          split_breakdown: splitBreakdown,
          adjusted_at: new Date().toISOString(),
        };
        store.expense_adjustments.push(created);
        return { data: created, error: null };
      }

      return {
        data: null,
        error: { code: "42883", message: `Unhandled RPC: ${fn}` },
      };
    },
  };
}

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
  createClient: async () => makeMockSupabase(),
  createWrappedClient: async () =>
    wrapSupabaseClient(makeMockSupabase() as never),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => makeMockSupabase(),
  createWrappedAdminClient: () =>
    wrapSupabaseClient(makeMockSupabase() as never),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Issue #85 — Hybrid Locking (Cycle Close + Pairwise Watermark) & Offsetting Adjustments API", () => {
  const groupId = "11111111-1111-4111-8111-111111111111";
  const aliceId = "aaaa1111-1111-4111-8111-111111111111";
  const bobId = "bbbb1111-1111-4111-8111-111111111111";
  const charlieId = "cccc1111-1111-4111-8111-111111111111";
  const liamId = "dddd1111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
    store = {
      users: [
        { id: aliceId, full_name: "Alice Admin", email: "alice@test.local" },
        { id: bobId, full_name: "Bob Member", email: "bob@test.local" },
        {
          id: charlieId,
          full_name: "Charlie Member",
          email: "charlie@test.local",
        },
        { id: liamId, full_name: "Liam Member", email: "liam@test.local" },
      ],
      groups: [
        {
          id: groupId,
          name: "Apt 4B",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          simplify_debts: true,
          allow_any_member_add_expense: true,
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          created_at: "2026-10-01T00:00:00.000Z",
        },
      ],
      group_members: [
        {
          group_id: groupId,
          user_id: aliceId,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 25,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: groupId,
          user_id: bobId,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 25,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: groupId,
          user_id: charlieId,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 25,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: groupId,
          user_id: liamId,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 25,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "eeee1111-1111-4111-8111-111111111111",
          group_id: groupId,
          created_by: aliceId,
          paid_by: aliceId,
          description: "4-Way Utility Bill",
          category: "Utilities",
          expense_date: "2026-11-10T12:00:00.000Z",
          amount_cents: 12000,
          currency: "USD",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: aliceId, share_cents: 3000, percentage: 25 },
            { user_id: bobId, share_cents: 3000, percentage: 25 },
            { user_id: charlieId, share_cents: 3000, percentage: 25 },
            { user_id: liamId, share_cents: 3000, percentage: 25 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
        {
          id: "eeee2222-2222-4222-8222-222222222222",
          group_id: groupId,
          created_by: charlieId,
          paid_by: charlieId,
          description: "Coffee Beans",
          category: "Groceries & Food",
          expense_date: "2026-11-15T12:00:00.000Z",
          amount_cents: 4000,
          currency: "USD",
          original_amount_cents: null,
          original_currency: null,
          exchange_rate: null,
          exchange_rate_source: null,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: charlieId, share_cents: 2000, percentage: 50 },
            { user_id: liamId, share_cents: 2000, percentage: 50 },
          ],
          receipt_url: null,
          is_recurring_generated: false,
          recurring_rule_id: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
      ],
      billing_cycles: [],
      settlements: [],
      expense_adjustments: [],
      group_audit_logs: [],
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces ADMIN-only Close & Lock Billing Cycle, locks all cycle expenses, and rejects duplicate close with 409", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: bobId } },
      error: null,
    });
    const memberRes = await app.request(
      "http://localhost:3000/api/billing-cycles/close",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId, cycleSlug: "2026-11" }),
      },
    );
    expect(memberRes.status).toBe(403);

    getUserMock.mockResolvedValue({
      data: { user: { id: aliceId } },
      error: null,
    });
    const adminRes = await app.request(
      "http://localhost:3000/api/billing-cycles/close",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId, cycleSlug: "2026-11" }),
      },
    );
    expect(adminRes.status).toBe(200);
    const adminJson = (await adminRes.json()) as {
      data: {
        lockedExpenseCount: number;
        billingCycle: {
          status: string;
          periodStart: string;
          periodEnd: string;
        };
      };
    };
    expect(adminJson.data.billingCycle.status).toBe("CLOSED");
    expect(adminJson.data.billingCycle.periodStart).toBe("2026-11-01");
    expect(adminJson.data.billingCycle.periodEnd).toBe("2026-11-30");
    expect(adminJson.data.lockedExpenseCount).toBe(2);
    expect(store.expenses.every((e) => e.is_locked)).toBe(true);
    expect(
      store.group_audit_logs.some(
        (l) => l.event_type === "BILLING_CYCLE_CLOSED",
      ),
    ).toBe(true);

    getUserMock.mockResolvedValue({
      data: { user: { id: aliceId } },
      error: null,
    });
    const dupRes = await app.request(
      "http://localhost:3000/api/billing-cycles/close",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId, cycleSlug: "2026-11" }),
      },
    );
    expect(dupRes.status).toBe(409);

    getUserMock.mockResolvedValue({
      data: { user: { id: charlieId } },
      error: null,
    });
    const patchRes = await app.request(
      "http://localhost:3000/api/expenses/eeee2222-2222-4222-8222-222222222222",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId,
          description: "Attempt edit",
          category: "Groceries & Food",
          amountCents: 5000,
        }),
      },
    );
    expect(patchRes.status).toBe(409);

    getUserMock.mockResolvedValue({
      data: { user: { id: aliceId } },
      error: null,
    });
    const delRes = await app.request(
      `http://localhost:3000/api/expenses/eeee2222-2222-4222-8222-222222222222?groupId=${groupId}`,
      { method: "DELETE" },
    );
    expect(delRes.status).toBe(409);
  });

  it("locks entire 4-way expense (is_locked = true) for Charlie & Liam when Bob settles with Alice, while leaving unrelated expense unlocked", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: aliceId } },
      error: null,
    });
    const settleRes = await app.request(
      "http://localhost:3000/api/settlements",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId,
          payerId: bobId,
          recipientId: aliceId,
          amountCents: 3000,
          paymentRail: "VENMO",
        }),
      },
    );
    expect(settleRes.status).toBe(201);
    const settleJson = (await settleRes.json()) as { data: { id: string } };
    const confirmRes = await app.request(
      `http://localhost:3000/api/settlements/${settleJson.data.id}/confirm?groupId=${groupId}`,
      { method: "POST" },
    );
    expect(confirmRes.status).toBe(200);

    expect(store.expenses[0].is_locked).toBe(true);
    expect(store.expenses[1].is_locked).toBe(false);

    getUserMock.mockResolvedValue({
      data: { user: { id: charlieId } },
      error: null,
    });
    const charliePatch = await app.request(
      "http://localhost:3000/api/expenses/eeee1111-1111-4111-8111-111111111111",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId,
          description: "Charlie tries edit",
          category: "Utilities",
          amountCents: 10000,
        }),
      },
    );
    expect(charliePatch.status).toBe(409);

    getUserMock.mockResolvedValue({
      data: { user: { id: charlieId } },
      error: null,
    });
    const charlieDel = await app.request(
      `http://localhost:3000/api/expenses/eeee1111-1111-4111-8111-111111111111?groupId=${groupId}`,
      { method: "DELETE" },
    );
    expect(charlieDel.status).toBe(409);
  });

  it("rejects Offsetting Adjustment on unlocked expense and allows negative Offsetting Adjustment on locked expense", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: charlieId } },
      error: null,
    });
    const unlockedAdjRes = await app.request(
      "http://localhost:3000/api/expenses/eeee2222-2222-4222-8222-222222222222/adjustments",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId,
          paidBy: charlieId,
          reason: "Invalid adj",
          deltaCents: -1000,
          currency: "USD",
        }),
      },
    );
    expect(unlockedAdjRes.status).toBe(409);

    store.expenses[0].is_locked = true;

    getUserMock.mockResolvedValue({
      data: { user: { id: aliceId } },
      error: null,
    });
    const adjRes = await app.request(
      "http://localhost:3000/api/expenses/eeee1111-1111-4111-8111-111111111111/adjustments",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId,
          paidBy: aliceId,
          reason: "Adjustment: 4-Way Utility Bill",
          deltaCents: -4000,
          currency: "USD",
          splitMethod: "EQUAL",
          splitBreakdown: [
            { userId: aliceId, shareCents: -1000 },
            { userId: bobId, shareCents: -1000 },
            { userId: charlieId, shareCents: -1000 },
            { userId: liamId, shareCents: -1000 },
          ],
        }),
      },
    );
    expect(adjRes.status).toBe(201);
    const adjJson = (await adjRes.json()) as {
      data: ExpenseAdjustmentResource;
    };
    expect(adjJson.data.deltaCents).toBe(-4000);
    expect(adjJson.data.expenseId).toBe("eeee1111-1111-4111-8111-111111111111");
  });
});
