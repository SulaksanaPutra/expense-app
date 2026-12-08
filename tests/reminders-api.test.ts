import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearInMemoryRateLimits } from "@/lib/security/rate-limit";
import { computeReminderCooldownWindow } from "@/services/reminders.service";

const originalFetch = globalThis.fetch;

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";
const U_MARCUS = "11111111-1111-4111-8111-111111111103";
const U_SAM = "11111111-1111-4111-8111-111111111104";

const GRP_APT4B = "22222222-2222-4222-8222-222222222201";
const GRP_TAHOE = "22222222-2222-4222-8222-222222222202";
const GRP_ARCHIVED = "22222222-2222-4222-8222-222222222203";

interface InMemoryUserRow {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  phone_verified: boolean;
  notification_prefs: {
    new_expense: boolean;
    settlement_confirmation: boolean;
    monthly_recap: boolean;
    sms_nudges_opt_in: boolean;
  };
}

interface InMemoryGroupRow {
  id: string;
  name: string;
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  simplify_debts: boolean;
}

interface InMemoryMemberRow {
  group_id: string;
  user_id: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "FORMER_MEMBER";
}

interface InMemoryReminderRow {
  id: string;
  creditor_id: string;
  debtor_id: string;
  group_id: string;
  channel: "PUSH" | "EMAIL" | "SMS";
  sent_at: string;
}

interface InMemoryNotificationRow {
  id: string;
  user_id: string;
  group_id: string | null;
  actor_id: string | null;
  type: string;
  title: string;
  description: string;
  delta_cents: number | null;
  currency: string | null;
  href: string | null;
  is_read: boolean;
  created_at: string;
}

interface MockDbState {
  currentUserId: string | null;
  users: InMemoryUserRow[];
  groups: InMemoryGroupRow[];
  members: InMemoryMemberRow[];
  reminderLogs: InMemoryReminderRow[];
  notifications: InMemoryNotificationRow[];
  expenses: Array<{
    group_id: string;
    paid_by: string;
    amount_cents: number;
    split_breakdown: Array<{ user_id: string; share_cents: number }>;
    deleted_at: string | null;
  }>;
  settlements: Array<{
    group_id: string;
    payer_id: string;
    recipient_id: string;
    amount_cents: number;
  }>;
}

let mockState: MockDbState;

function createMockSupabase(state: MockDbState) {
  return {
    auth: {
      getUser: async () => {
        if (!state.currentUserId) {
          return { data: { user: null }, error: null };
        }
        return {
          data: {
            user: {
              id: state.currentUserId,
              email:
                state.users.find((u) => u.id === state.currentUserId)?.email ??
                "user@example.com",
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
      let limitCount: number | null = null;

      const getSourceRows = (): Array<Record<string, unknown>> => {
        if (table === "users") return state.users as unknown as Array<Record<string, unknown>>;
        if (table === "groups") return state.groups as unknown as Array<Record<string, unknown>>;
        if (table === "group_members") return state.members as unknown as Array<Record<string, unknown>>;
        if (table === "reminder_logs") return state.reminderLogs as unknown as Array<Record<string, unknown>>;
        if (table === "notifications") return state.notifications as unknown as Array<Record<string, unknown>>;
        if (table === "expenses") return state.expenses as unknown as Array<Record<string, unknown>>;
        if (table === "settlements") return state.settlements as unknown as Array<Record<string, unknown>>;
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
        if (limitCount !== null) {
          rows = rows.slice(0, limitCount);
        }
        return rows;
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
        limit(n: number) {
          limitCount = n;
          return builder;
        },
        async maybeSingle() {
          const rows = executeQuery();
          return { data: rows[0] ?? null, error: null };
        },
        async single() {
          const rows = executeQuery();
          return { data: rows[0] ?? null, error: null };
        },
        then(
          resolve: (val: { data: unknown[]; error: null }) => unknown,
          reject?: (err: unknown) => unknown,
        ) {
          return Promise.resolve({ data: executeQuery(), error: null }).then(
            resolve,
            reject,
          );
        },
        insert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted: Record<string, unknown>[] = [];
          for (const item of items) {
            const row = {
              id: item.id ?? crypto.randomUUID(),
              ...item,
            };
            if (table === "reminder_logs") {
              state.reminderLogs.push(row as unknown as InMemoryReminderRow);
            } else if (table === "notifications") {
              state.notifications.push(row as unknown as InMemoryNotificationRow);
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
      };

      return builder;
    },
  };
}

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createMockSupabase(mockState),
}));

import { app } from "@/app/api/[[...route]]/route";

beforeEach(() => {
  clearInMemoryRateLimits();
  mockState = {
    currentUserId: U_ALEX,
    users: [
      {
        id: U_ALEX,
        full_name: "Alex Rivera",
        email: "alex@example.com",
        phone_number: "+14155550101",
        phone_verified: true,
        notification_prefs: {
          new_expense: true,
          settlement_confirmation: true,
          monthly_recap: true,
          sms_nudges_opt_in: false,
        },
      },
      {
        id: U_ELENA,
        full_name: "Elena Rostova",
        email: "elena@example.com",
        phone_number: "+14155550102",
        phone_verified: true,
        notification_prefs: {
          new_expense: true,
          settlement_confirmation: true,
          monthly_recap: true,
          sms_nudges_opt_in: false,
        },
      },
      {
        id: U_MARCUS,
        full_name: "Marcus Vance",
        email: "marcus@example.com",
        phone_number: "+14155550103",
        phone_verified: true,
        notification_prefs: {
          new_expense: true,
          settlement_confirmation: true,
          monthly_recap: true,
          sms_nudges_opt_in: true,
        },
      },
      {
        id: U_SAM,
        full_name: "Samira Patel",
        email: "sam@example.com",
        phone_number: "+14155550104",
        phone_verified: false,
        notification_prefs: {
          new_expense: true,
          settlement_confirmation: true,
          monthly_recap: true,
          sms_nudges_opt_in: true,
        },
      },
    ],
    groups: [
      {
        id: GRP_APT4B,
        name: "Apt 4B Roommates",
        status: "ACTIVE",
        base_currency: "USD",
        simplify_debts: true,
      },
      {
        id: GRP_TAHOE,
        name: "Tahoe Ski Trip",
        status: "ACTIVE",
        base_currency: "USD",
        simplify_debts: true,
      },
      {
        id: GRP_ARCHIVED,
        name: "Old Lease 2024",
        status: "ARCHIVED",
        base_currency: "USD",
        simplify_debts: true,
      },
    ],
    members: [
      { group_id: GRP_APT4B, user_id: U_ALEX, role: "ADMIN", status: "ACTIVE" },
      { group_id: GRP_APT4B, user_id: U_ELENA, role: "MEMBER", status: "ACTIVE" },
      { group_id: GRP_APT4B, user_id: U_MARCUS, role: "MEMBER", status: "ACTIVE" },
      { group_id: GRP_APT4B, user_id: U_SAM, role: "MEMBER", status: "ACTIVE" },
      { group_id: GRP_TAHOE, user_id: U_ALEX, role: "ADMIN", status: "ACTIVE" },
      { group_id: GRP_TAHOE, user_id: U_ELENA, role: "MEMBER", status: "ACTIVE" },
      { group_id: GRP_ARCHIVED, user_id: U_ALEX, role: "ADMIN", status: "ACTIVE" },
      { group_id: GRP_ARCHIVED, user_id: U_ELENA, role: "MEMBER", status: "ACTIVE" },
    ],
    reminderLogs: [],
    notifications: [],
    expenses: [
      {
        group_id: GRP_APT4B,
        paid_by: U_ALEX,
        amount_cents: 12000,
        split_breakdown: [
          { user_id: U_ALEX, share_cents: 4000 },
          { user_id: U_ELENA, share_cents: 4000 },
          { user_id: U_MARCUS, share_cents: 4000 },
        ],
        deleted_at: null,
      },
    ],
    settlements: [],
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.unstubAllEnvs();
});

describe("Settlement Reminders API & Domain (24h Cooldown + SMS Opt-In Gating)", () => {
  it("dispatches Push/in-app by default and rejects second reminder within 24h with 429", async () => {
    const res1 = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ELENA }),
    });
    expect(res1.status).toBe(200);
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
    expect(mockState.notifications).toHaveLength(1);
    expect(mockState.notifications[0]).toMatchObject({
      user_id: U_ELENA,
      group_id: GRP_APT4B,
      actor_id: U_ALEX,
      type: "REMINDER_NUDGE",
      delta_cents: null,
      currency: null,
    });

    const res2 = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ELENA }),
    });
    expect(res2.status).toBe(429);
    const body2 = (await res2.json()) as {
      code: string;
      details: { remainingHours: number };
    };
    expect(body2.code).toBe("REMINDER_COOLDOWN");
    expect(body2.details.remainingHours).toBe(24);
    expect(mockState.reminderLogs).toHaveLength(1);

    const resDiffGroup = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_TAHOE, debtorId: U_ELENA }),
    });
    expect(resDiffGroup.status).toBe(200);
    expect(mockState.reminderLogs).toHaveLength(2);
  });

  it("enforces exact 24h boundary and computes remaining hours accurately", () => {
    const t0 = Date.UTC(2026, 10, 27, 12, 0, 0);
    const sentAt = new Date(t0).toISOString();

    const at10h = computeReminderCooldownWindow(sentAt, t0 + 10 * 3_600_000);
    expect(at10h?.remainingHours).toBe(14);

    const at23h30m = computeReminderCooldownWindow(sentAt, t0 + 23.5 * 3_600_000);
    expect(at23h30m?.remainingHours).toBe(1);

    const at24h = computeReminderCooldownWindow(sentAt, t0 + 24 * 3_600_000);
    expect(at24h).toBeNull();
  });

  it("gates Twilio SMS strictly on sms_nudges_opt_in == true AND phone_verified == true", async () => {
    const fetchStub = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ sid: "SM_TWILIO_123" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );
    globalThis.fetch = fetchStub as unknown as typeof fetch;

    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC_TEST_123");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "auth_secret");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+15005550006");

    const samRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_SAM }),
    });
    expect(samRes.status).toBe(200);
    const samBody = (await samRes.json()) as {
      data: { channel: string; deliveryMode: string };
    };
    expect(samBody.data.channel).toBe("PUSH");
    expect(samBody.data.deliveryMode).toBe("push");
    expect(fetchStub).not.toHaveBeenCalled();

    const elenaRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_ELENA }),
    });
    expect(elenaRes.status).toBe(200);
    const elenaBody = (await elenaRes.json()) as {
      data: { channel: string };
    };
    expect(elenaBody.data.channel).toBe("PUSH");
    expect(fetchStub).not.toHaveBeenCalled();

    const marcusRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_MARCUS }),
    });
    expect(marcusRes.status).toBe(200);
    const marcusBody = (await marcusRes.json()) as {
      data: { channel: string; deliveryMode: string };
    };
    expect(marcusBody.data.channel).toBe("SMS");
    expect(marcusBody.data.deliveryMode).toBe("sms");
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls[0]?.[0]).toBe(
      "https://api.twilio.com/2010-04-01/Accounts/AC_TEST_123/Messages.json",
    );
    expect(mockState.reminderLogs.find((r) => r.debtor_id === U_MARCUS)?.channel).toBe(
      "SMS",
    );
  });

  it("supports sandbox SMS when Twilio credentials are absent and falls back to PUSH on Twilio HTTP failure", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    vi.stubEnv("TWILIO_FROM_NUMBER", "");

    const sandboxRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_MARCUS }),
    });
    expect(sandboxRes.status).toBe(200);
    const sandboxBody = (await sandboxRes.json()) as {
      data: { channel: string; deliveryMode: string };
    };
    expect(sandboxBody.data.channel).toBe("SMS");
    expect(sandboxBody.data.deliveryMode).toBe("sandbox_sms");

    mockState.reminderLogs = [];
    clearInMemoryRateLimits();
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC_FAIL");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "bad_token");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+15005550006");
    globalThis.fetch = vi.fn<typeof fetch>(
      async () => new Response("Twilio Error", { status: 500 }),
    ) as unknown as typeof fetch;

    const failRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_MARCUS }),
    });
    expect(failRes.status).toBe(200);
    const failBody = (await failRes.json()) as {
      data: { channel: string; deliveryMode: string };
    };
    expect(failBody.data.channel).toBe("PUSH");
    expect(failBody.data.deliveryMode).toBe("push");
  });

  it("handles batch reminders across groups, active cooldown GET endpoints, and FORMER_MEMBER/ARCHIVED guards", async () => {
    const batchRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targets: [
          { groupId: GRP_APT4B, debtorId: U_ELENA, amountCents: 4000 },
          { groupId: GRP_APT4B, debtorId: U_MARCUS, amountCents: 4000 },
          { groupId: GRP_TAHOE, debtorId: U_ELENA, amountCents: 2500 },
        ],
      }),
    });
    expect(batchRes.status).toBe(200);
    const batchBody = (await batchRes.json()) as {
      data: { sent: unknown[]; rateLimited: unknown[] };
    };
    expect(batchBody.data.sent).toHaveLength(3);
    expect(batchBody.data.rateLimited).toHaveLength(0);

    const batchRes2 = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targets: [
          { groupId: GRP_APT4B, debtorId: U_ELENA },
          { groupId: GRP_TAHOE, debtorId: U_ELENA },
        ],
      }),
    });
    expect(batchRes2.status).toBe(200);
    const batchBody2 = (await batchRes2.json()) as {
      data: { sent: unknown[]; rateLimited: unknown[] };
    };
    expect(batchBody2.data.sent).toHaveLength(0);
    expect(batchBody2.data.rateLimited).toHaveLength(2);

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

    const archRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_ARCHIVED, debtorId: U_ELENA }),
    });
    expect(archRes.status).toBe(409);

    mockState.members[0].status = "FORMER_MEMBER";
    const formerRes = await app.request("http://localhost:3000/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_APT4B, debtorId: U_SAM }),
    });
    expect(formerRes.status).toBe(403);
  });
});
