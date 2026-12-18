import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearInMemoryRateLimits } from "@/lib/security/rate-limit";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";
const U_MARCUS = "11111111-1111-4111-8111-111111111103";

const GRP_APT4B = "22222222-2222-4222-8222-222222222201";
const GRP_TAHOE = "22222222-2222-4222-8222-222222222202";

interface InMemoryReminderRow {
  id: string;
  creditor_id: string;
  debtor_id: string;
  group_id: string;
  channel: "PUSH" | "EMAIL" | "SMS";
  sent_at: string;
}

interface MockDbState {
  currentUserId: string | null;
  reminderLogs: InMemoryReminderRow[];
}

let mockState: MockDbState;

function createMockSupabase(state: MockDbState) {
  return wrapSupabaseClient({
    auth: {
      getUser: async () => {
        if (!state.currentUserId) {
          return { data: { user: null }, error: null };
        }
        return {
          data: {
            user: {
              id: state.currentUserId,
              email: "alex@example.com",
            },
          },
          error: null,
        };
      },
    },
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderCol: string | null = null;
      let orderAsc = true;
      let rangeBounds: [number, number] | null = null;

      const getSourceRows = (): Array<Record<string, unknown>> => {
        if (table === "reminder_logs") {
          return state.reminderLogs as unknown as Array<
            Record<string, unknown>
          >;
        }
        if (table === "group_debts") {
          return [
            {
              id: "debt-1",
              group_id: GRP_APT4B,
              payer_id: U_ELENA,
              recipient_id: U_ALEX,
              amount_cents: 4000,
              currency: "USD",
              updated_at: "2026-11-01T00:00:00.000Z",
            },
            {
              id: "debt-2",
              group_id: GRP_APT4B,
              payer_id: U_MARCUS,
              recipient_id: U_ALEX,
              amount_cents: 4000,
              currency: "USD",
              updated_at: "2026-11-01T00:00:00.000Z",
            },
            {
              id: "debt-3",
              group_id: GRP_TAHOE,
              payer_id: U_ELENA,
              recipient_id: U_ALEX,
              amount_cents: 2500,
              currency: "USD",
              updated_at: "2026-11-01T00:00:00.000Z",
            },
          ];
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
            {
              group_id: GRP_TAHOE,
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

      const executeQuery = () => {
        let rows = getSourceRows().filter((row) =>
          filters.every((fn) => fn(row)),
        );
        if (orderCol) {
          const col = orderCol;
          rows = [...rows].sort((a, b) => {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        const count = rows.length;
        if (rangeBounds) {
          rows = rows.slice(rangeBounds[0], rangeBounds[1] + 1);
        }
        return { rows, count };
      };

      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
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
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending ?? true;
          return builder;
        },
        range(from: number, to: number) {
          rangeBounds = [from, to];
          return builder;
        },
        limit(n: number) {
          rangeBounds = [0, n - 1];
          return builder;
        },
        async maybeSingle() {
          const { rows } = executeQuery();
          return { data: rows[0] ?? null, error: null };
        },
        async single() {
          const { rows } = executeQuery();
          return { data: rows[0] ?? null, error: null };
        },
        then(
          resolve: (val: {
            data: unknown[];
            count: number;
            error: null;
          }) => unknown,
          reject?: (err: unknown) => unknown,
        ) {
          const { rows, count } = executeQuery();
          return Promise.resolve({ data: rows, count, error: null }).then(
            resolve,
            reject,
          );
        },
        insert(
          payload: Record<string, unknown> | Array<Record<string, unknown>>,
        ) {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted: Record<string, unknown>[] = [];
          for (const item of items) {
            const row = {
              id: item.id ?? crypto.randomUUID(),
              ...item,
            };
            if (table === "reminder_logs") {
              state.reminderLogs.push(row as unknown as InMemoryReminderRow);
            }
            inserted.push(row);
          }

          return {
            select() {
              return {
                single: async () => ({
                  data: inserted[0] ?? null,
                  error: null,
                }),
                maybeSingle: async () => ({
                  data: inserted[0] ?? null,
                  error: null,
                }),
                then(
                  resolve: (val: { data: unknown[]; error: null }) => unknown,
                  reject?: (err: unknown) => unknown,
                ) {
                  return Promise.resolve({ data: inserted, error: null }).then(
                    resolve,
                    reject,
                  );
                },
              };
            },
            then(
              resolve: (val: { data: null; error: null }) => unknown,
              reject?: (err: unknown) => unknown,
            ) {
              return Promise.resolve({ data: null, error: null }).then(
                resolve,
                reject,
              );
            },
          };
        },
        delete() {
          return {
            eq() {
              return this;
            },
            select() {
              return {
                single: async () => ({
                  data: state.reminderLogs.shift() ?? null,
                  error: null,
                }),
              };
            },
          };
        },
      };

      return builder;
    },
    rpc: (
      fnName: string,
      args?: {
        p_group_id?: string;
        p_creditor_id?: string;
        p_debtor_id?: string;
        p_channel?: string;
        p_sent_after?: string;
        p_targets?: Array<{
          group_id: string;
          debtor_id: string;
          channel?: string;
        }>;
      },
    ) => {
      const allDebts = [
        {
          group_id: GRP_APT4B,
          payer_id: U_ELENA,
          recipient_id: U_ALEX,
          amount_cents: 4000,
        },
        {
          group_id: GRP_APT4B,
          payer_id: U_MARCUS,
          recipient_id: U_ALEX,
          amount_cents: 4000,
        },
        {
          group_id: GRP_TAHOE,
          payer_id: U_ELENA,
          recipient_id: U_ALEX,
          amount_cents: 2500,
        },
      ];
      if (fnName === "create_reminder_atomic") {
        const groupId = args?.p_group_id ?? "";
        const creditorId = args?.p_creditor_id ?? "";
        const debtorId = args?.p_debtor_id ?? "";
        const channel = (args?.p_channel ??
          "PUSH") as InMemoryReminderRow["channel"];
        const sentAfter = args?.p_sent_after ?? "";
        const hasDebt = allDebts.some(
          (d) =>
            d.group_id === groupId &&
            d.recipient_id === creditorId &&
            d.payer_id === debtorId &&
            d.amount_cents > 0,
        );
        if (!hasDebt) {
          return Promise.resolve({
            data: null,
            error: { code: "P0001", message: "NO_POSITIVE_DEBT" },
          });
        }
        const cooldown = state.reminderLogs.find(
          (r) =>
            r.group_id === groupId &&
            r.creditor_id === creditorId &&
            r.debtor_id === debtorId &&
            r.sent_at >= sentAfter,
        );
        if (cooldown) {
          return Promise.resolve({
            data: { rate_limited: true, cooldown_sent_at: cooldown.sent_at },
            error: null,
          });
        }
        const created: InMemoryReminderRow = {
          id: crypto.randomUUID(),
          group_id: groupId,
          creditor_id: creditorId,
          debtor_id: debtorId,
          channel,
          sent_at: new Date().toISOString(),
        };
        state.reminderLogs.push(created);
        return Promise.resolve({
          data: { rate_limited: false, reminder: created },
          error: null,
        });
      }
      if (fnName === "create_reminders_batch_atomic") {
        const creditorId = args?.p_creditor_id ?? "";
        const sentAfter = args?.p_sent_after ?? "";
        const sent: InMemoryReminderRow[] = [];
        const rate_limited: Array<{ group_id: string; debtor_id: string }> = [];
        const failed: Array<{
          group_id: string;
          debtor_id: string;
          reason: string;
        }> = [];
        for (const target of args?.p_targets ?? []) {
          const hasDebt = allDebts.some(
            (d) =>
              d.group_id === target.group_id &&
              d.recipient_id === creditorId &&
              d.payer_id === target.debtor_id &&
              d.amount_cents > 0,
          );
          if (creditorId === target.debtor_id) {
            failed.push({
              group_id: target.group_id,
              debtor_id: target.debtor_id,
              reason: "SELF_REMINDER_NOT_ALLOWED",
            });
          } else if (!hasDebt) {
            failed.push({
              group_id: target.group_id,
              debtor_id: target.debtor_id,
              reason: "DOMAIN_CONFLICT",
            });
          } else if (
            state.reminderLogs.some(
              (r) =>
                r.group_id === target.group_id &&
                r.creditor_id === creditorId &&
                r.debtor_id === target.debtor_id &&
                r.sent_at >= sentAfter,
            )
          ) {
            rate_limited.push({
              group_id: target.group_id,
              debtor_id: target.debtor_id,
            });
          } else {
            const created: InMemoryReminderRow = {
              id: crypto.randomUUID(),
              group_id: target.group_id,
              creditor_id: creditorId,
              debtor_id: target.debtor_id,
              channel: (target.channel ??
                "PUSH") as InMemoryReminderRow["channel"],
              sent_at: new Date().toISOString(),
            };
            state.reminderLogs.push(created);
            sent.push(created);
          }
        }
        return Promise.resolve({
          data: { sent, rate_limited, failed },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
  });
}

vi.mock("@/lib/auth/guards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/guards")>();
  return {
    ...actual,
    hasSupabaseEnv: () => true,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createMockSupabase(mockState),
  createWrappedClient: async () => createMockSupabase(mockState),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => createMockSupabase(mockState),
  createWrappedAdminClient: () => createMockSupabase(mockState),
}));

import { app } from "@/app/api/[[...route]]/route";

beforeEach(() => {
  clearInMemoryRateLimits();
  mockState = {
    currentUserId: U_ALEX,
    reminderLogs: [],
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Settlement Reminders API (ADR-0011)", () => {
  it("creates single reminder via POST /api/reminders and returns cooldown resource", async () => {
    const res1 = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ELENA }),
    });
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as {
      data: {
        reminderId: string;
        channel: string;
        deliveryMode: string;
        cooldown: { remainingHours: number };
      };
    };
    expect(body1.data.reminderId).toBeTruthy();
    expect(body1.data.channel).toBe("PUSH");
    expect(body1.data.deliveryMode).toBe("push");
    expect(body1.data.cooldown.remainingHours).toBe(24);
    expect(mockState.reminderLogs).toHaveLength(1);
  });

  it("rejects self-reminder with 409 and unauthenticated requests with 401", async () => {
    const selfRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ALEX }),
    });
    expect(selfRes.status).toBe(409);

    mockState.currentUserId = null;
    const unauthRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ELENA }),
    });
    expect(unauthRes.status).toBe(401);
  });

  it("handles batch reminders and GET /api/reminders filtering by groupId", async () => {
    const batchRes = await app.request(
      "http://localhost:3000/api/reminders/batch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targets: [
            { groupId: GRP_APT4B, debtorId: U_ELENA, amountCents: 4000 },
            {
              groupId: GRP_APT4B,
              debtorId: U_MARCUS,
              amountCents: 4000,
              channel: "SMS",
            },
            { groupId: GRP_TAHOE, debtorId: U_ELENA, amountCents: 2500 },
          ],
        }),
      },
    );
    expect(batchRes.status).toBe(200);
    const batchBody = (await batchRes.json()) as {
      data: { sent: Array<{ channel: string }>; rateLimited: unknown[] };
    };
    expect(batchBody.data.sent).toHaveLength(3);
    expect(batchBody.data.rateLimited).toHaveLength(0);

    const getAllRes = await app.request("http://localhost:3000/api/reminders");
    expect(getAllRes.status).toBe(200);
    const getAllBody = (await getAllRes.json()) as { data: unknown[] };
    expect(getAllBody.data).toHaveLength(3);

    const getGroupRes = await app.request(
      `http://localhost:3000/api/reminders?groupId=${GRP_TAHOE}`,
    );
    expect(getGroupRes.status).toBe(200);
    const getGroupBody = (await getGroupRes.json()) as {
      data: Array<{ debtorId: string }>;
    };
    expect(getGroupBody.data).toHaveLength(1);
    expect(getGroupBody.data[0].debtorId).toBe(U_ELENA);
  });
});
