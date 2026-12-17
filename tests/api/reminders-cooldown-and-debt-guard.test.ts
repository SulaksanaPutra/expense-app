/**
 * Issue #136 — Positive-debt & 24-hour cooldown guards for reminders.
 *
 * Verifies that:
 * 1. POST /api/reminders rejects reminders when the debtor owes 0 to the creditor (409).
 * 2. POST /api/reminders rejects duplicate reminders within 24 hours (429).
 * 3. POST /api/reminders/batch routes active-cooldown targets to `rateLimited`
 *    and zero-debt targets to `failed`, sending only eligible positive-debt targets.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearInMemoryRateLimits } from "@/lib/security/rate-limit";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";
const U_MARCUS = "11111111-1111-4111-8111-111111111103";
const U_ZERO = "11111111-1111-4111-8111-111111111104";
const GRP_APT4B = "22222222-2222-4222-8222-222222222201";

interface ReminderRow {
  id: string;
  creditor_id: string;
  debtor_id: string;
  group_id: string;
  channel: "PUSH" | "EMAIL" | "SMS";
  sent_at: string;
}

let state: {
  reminderLogs: ReminderRow[];
  debts: Array<{
    id: string;
    group_id: string;
    payer_id: string;
    recipient_id: string;
    amount_cents: number;
    currency: string;
    updated_at: string;
  }>;
};

function createMockSupabase() {
  return wrapSupabaseClient({
    auth: {
      getUser: async () => ({
        data: { user: { id: U_ALEX, email: "alex@example.com" } },
        error: null,
      }),
    },
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const getRows = (): Array<Record<string, unknown>> => {
        if (table === "reminder_logs") {
          return state.reminderLogs as unknown as Array<Record<string, unknown>>;
        }
        if (table === "group_debts") {
          return state.debts as unknown as Array<Record<string, unknown>>;
        }
        if (table === "group_members") {
          return [
            {
              group_id: GRP_APT4B,
              user_id: U_ALEX,
              role: "ADMIN",
              status: "ACTIVE",
              share_percentage: 50,
              share_units: 1,
              joined_at: "2026-11-01T00:00:00.000Z",
            },
          ];
        }
        return [];
      };
      const exec = () => {
        const rows = getRows().filter((r) => filters.every((f) => f(r)));
        return { rows, count: rows.length };
      };
      const builder = {
        select() { return builder; },
        eq(c: string, v: unknown) { filters.push((r) => r[c] === v); return builder; },
        in(c: string, vals: unknown[]) { filters.push((r) => vals.includes(r[c])); return builder; },
        is(c: string, v: unknown) { filters.push((r) => r[c] === v); return builder; },
        gte(c: string, v: string) { filters.push((r) => String(r[c] ?? "") >= v); return builder; },
        order() { return builder; },
        range() { return builder; },
        limit() { return builder; },
        async maybeSingle() {
          const { rows } = exec();
          return { data: rows[0] ?? null, error: null };
        },
        async single() {
          const { rows } = exec();
          return { data: rows[0] ?? null, error: null };
        },
        then(
          resolve: (val: { data: unknown[]; count: number; error: null }) => unknown,
          reject?: (err: unknown) => unknown,
        ) {
          const { rows, count } = exec();
          return Promise.resolve({ data: rows, count, error: null }).then(resolve, reject);
        },
        insert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((item) => {
            const row = { id: item.id ?? crypto.randomUUID(), ...item };
            if (table === "reminder_logs") {
              state.reminderLogs.push(row as unknown as ReminderRow);
            }
            return row;
          });
          return {
            select() {
              return {
                single: async () => ({ data: inserted[0] ?? null, error: null }),
                then(
                  resolve: (val: { data: unknown[]; error: null }) => unknown,
                  reject?: (err: unknown) => unknown,
                ) {
                  return Promise.resolve({ data: inserted, error: null }).then(resolve, reject);
                },
              };
            },
          };
        },
      };
      return builder;
    },
    rpc: (fnName: string, args?: { p_group_ids?: string[]; p_creditor_id?: string }) => {
      if (fnName === "list_positive_debt_targets") {
        const groupIds = args?.p_group_ids ?? [];
        const creditorId = args?.p_creditor_id;
        const targets = state.debts
          .filter(
            (d) =>
              d.amount_cents > 0 &&
              groupIds.includes(d.group_id) &&
              d.recipient_id === creditorId,
          )
          .map((d) => ({ group_id: d.group_id, debtor_id: d.payer_id }));
        return Promise.resolve({ data: { targets }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  });
}

vi.mock("@/lib/auth/guards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/guards")>();
  return { ...actual, hasSupabaseEnv: () => true };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createMockSupabase(),
  createWrappedClient: async () => createMockSupabase(),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Issue #136: reminder positive-debt & 24h cooldown enforcement", () => {
  beforeEach(() => {
    clearInMemoryRateLimits();
    state = {
      reminderLogs: [],
      debts: [
        {
          id: "debt-elena",
          group_id: GRP_APT4B,
          payer_id: U_ELENA,
          recipient_id: U_ALEX,
          amount_cents: 3500,
          currency: "USD",
          updated_at: "2026-11-01T00:00:00.000Z",
        },
        {
          id: "debt-marcus",
          group_id: GRP_APT4B,
          payer_id: U_MARCUS,
          recipient_id: U_ALEX,
          amount_cents: 1500,
          currency: "USD",
          updated_at: "2026-11-01T00:00:00.000Z",
        },
      ],
    };
  });

  it("rejects single reminder with 409 when debtor has no positive debt to creditor", async () => {
    const res = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ZERO }),
    });
    expect(res.status).toBe(409);
    expect(state.reminderLogs).toHaveLength(0);
  });

  it("enforces 24h cooldown with 429 on repeat single reminder", async () => {
    const first = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ELENA }),
    });
    expect(first.status).toBe(201);

    const second = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ELENA }),
    });
    expect(second.status).toBe(429);
    expect(state.reminderLogs).toHaveLength(1);
  });

  it("routes cooldown and zero-debt batch targets into rateLimited and failed", async () => {
    state.reminderLogs.push({
      id: "33333333-3333-4333-8333-333333333301",
      creditor_id: U_ALEX,
      debtor_id: U_ELENA,
      group_id: GRP_APT4B,
      channel: "PUSH",
      sent_at: new Date().toISOString(),
    });

    const batchRes = await app.request("http://localhost:3000/api/reminders/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targets: [
          { groupId: GRP_APT4B, debtorId: U_ELENA },
          { groupId: GRP_APT4B, debtorId: U_ZERO },
          { groupId: GRP_APT4B, debtorId: U_MARCUS },
        ],
      }),
    });
    expect(batchRes.status).toBe(200);
    const body = (await batchRes.json()) as {
      data: {
        sent: Array<{ reminderId: string }>;
        rateLimited: Array<{ debtorId: string }>;
        failed: Array<{ debtorId: string }>;
      };
    };
    expect(body.data.sent).toHaveLength(1);
    expect(body.data.rateLimited.map((r) => r.debtorId)).toEqual([U_ELENA]);
    expect(body.data.failed.map((f) => f.debtorId)).toEqual([U_ZERO]);
  });
});
