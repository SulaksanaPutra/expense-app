import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCycleResetCron } from "@/services/cron.service";
import { computeGroupMemberNetBalances } from "@/services/engines/debt-simplification";

const mockCreateClient = vi.fn();
const mockCreateAdminClient = vi.fn();
const mockHasSupabaseEnv = vi.fn(() => true);
const mockHasSupabaseAdminEnv = vi.fn(() => true);

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => mockCreateAdminClient(),
  hasSupabaseAdminEnv: () => mockHasSupabaseAdminEnv(),
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => mockHasSupabaseEnv(),
}));

import { app } from "@/app/api/[[...route]]/route";

const GRP_AUTO = "11111111-1111-4111-8111-111111111101";
const GRP_MANUAL = "11111111-1111-4111-8111-111111111102";
const GRP_ARCHIVED = "11111111-1111-4111-8111-111111111103";

interface MockDb {
  users: Array<{
    id: string;
    full_name: string;
    email: string;
    notification_prefs: Record<string, unknown>;
  }>;
  groups: Array<{
    id: string;
    name: string;
    status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
    base_currency: string;
    billing_cycle_anchor_day: number;
    cycle_reset_day: number;
    auto_settle_on_reset: boolean;
    send_cycle_close_reminders: boolean;
  }>;
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
  }>;
  expenses: Array<{
    id: string;
    group_id: string;
    paid_by: string;
    amount_cents: number;
    expense_date: string;
    split_breakdown: Array<{ user_id: string; share_cents: number }>;
    is_locked: boolean;
    deleted_at: string | null;
  }>;
  settlements: Array<{
    id: string;
    group_id: string;
    payer_id: string;
    recipient_id: string;
    amount_cents: number;
    currency: string;
    payment_rail: string;
    settlement_handle_id: string | null;
    status: "CONFIRMED" | "PENDING_CONFIRMATION";
    settled_at: string;
  }>;
  billing_cycles: Array<{
    id: string;
    group_id: string;
    period_start: string;
    period_end: string;
    status: "OPEN" | "CLOSED";
    closed_by: string | null;
    closed_at: string | null;
    created_at: string;
  }>;
  notifications: Array<{
    id: string;
    user_id: string;
    group_id: string | null;
    actor_id: string | null;
    expense_id: string | null;
    revision_id: string | null;
    type: string;
    title: string;
    description: string;
    delta_cents: number | null;
    currency: string | null;
    href: string | null;
    dedupe_key: string | null;
    is_read: boolean;
    created_at: string;
  }>;
  group_audit_logs: Array<{
    id: string;
    group_id: string;
    actor_id: string | null;
    event_type: string;
    summary: string;
    metadata: Record<string, unknown>;
    created_at: string;
  }>;
}

function createMockSupabase(
  db: MockDb,
  authUser: { id: string } | null = null,
) {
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

  function makeTable<T extends object>(tableName: keyof MockDb, rows: T[]) {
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

        if (tableName === "billing_cycles") {
          for (const item of items) {
            const rec = item as Record<string, unknown>;
            const dup = db.billing_cycles.some(
              (bc) =>
                bc.group_id === rec.group_id &&
                bc.period_start === rec.period_start &&
                bc.period_end === rec.period_end,
            );
            if (dup) {
              const dupErr = {
                code: "23505",
                message: "duplicate key value violates unique constraint",
              };
              return {
                select: () => ({
                  maybeSingle: async () => ({ data: null, error: dupErr }),
                  then: (onFulfilled: (val: { data: null; error: typeof dupErr }) => unknown) =>
                    Promise.resolve({ data: null, error: dupErr }).then(onFulfilled),
                }),
                then: (onFulfilled: (val: { data: null; error: typeof dupErr }) => unknown) =>
                  Promise.resolve({ data: null, error: dupErr }).then(onFulfilled),
              };
            }
          }
        }

        if (tableName === "notifications") {
          for (const item of items) {
            const rec = item as Record<string, unknown>;
            if (
              typeof rec.dedupe_key === "string" &&
              db.notifications.some((n) => n.dedupe_key === rec.dedupe_key)
            ) {
              const dupErr = {
                code: "23505",
                message:
                  "duplicate key value violates unique constraint idx_notifications_dedupe_key_uniq",
              };
              return {
                select: () => ({
                  maybeSingle: async () => ({ data: null, error: dupErr }),
                  then: (onFulfilled: (val: { data: null; error: typeof dupErr }) => unknown) =>
                    Promise.resolve({ data: null, error: dupErr }).then(onFulfilled),
                }),
                then: (onFulfilled: (val: { data: null; error: typeof dupErr }) => unknown) =>
                  Promise.resolve({ data: null, error: dupErr }).then(onFulfilled),
              };
            }
          }
        }

        const inserted = items.map((item, i) => {
          const rec = item as Record<string, unknown>;
          const stored = {
            id: rec.id ?? `${tableName}-${rows.length + i + 1}`,
            created_at: rec.created_at ?? new Date().toISOString(),
            ...rec,
          } as unknown as T;
          rows.push(stored);
          return { ...stored };
        });

        return {
          select: () => ({
            maybeSingle: async () => ({ data: inserted[0] ?? null, error: null }),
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
          select: () => ({
            maybeSingle: async () => {
              const { data } = await apply();
              return { data: data[0] ?? null, error: null };
            },
            then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
              apply().then(onFulfilled),
          }),
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            apply().then(onFulfilled),
        };
        return builder;
      },
    };
  }

  return {
    auth: {
      getUser: async () => ({
        data: { user: authUser },
        error: null,
      }),
    },
    from: (table: keyof MockDb) => makeTable(table, db[table] as object[]),
  };
}

function createSeedDb(): MockDb {
  return {
    users: [
      {
        id: "u-alex",
        full_name: "Alex Rivera",
        email: "alex@example.com",
        notification_prefs: { cycle_close_reminder: true },
      },
      {
        id: "u-elena",
        full_name: "Elena Rostova",
        email: "elena@example.com",
        notification_prefs: { cycle_close_reminder: true },
      },
      {
        id: "u-marcus",
        full_name: "Marcus Vance",
        email: "marcus@example.com",
        notification_prefs: { cycle_close_reminder: false },
      },
    ],
    groups: [
      {
        id: GRP_AUTO,
        name: "Apartment 4B Shared",
        status: "ACTIVE",
        base_currency: "USD",
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        auto_settle_on_reset: true,
        send_cycle_close_reminders: true,
      },
      {
        id: GRP_MANUAL,
        name: "Weekend Cabin Crew",
        status: "ACTIVE",
        base_currency: "USD",
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        auto_settle_on_reset: false,
        send_cycle_close_reminders: false,
      },
      {
        id: GRP_ARCHIVED,
        name: "Old Trip Archive",
        status: "ARCHIVED",
        base_currency: "USD",
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        auto_settle_on_reset: true,
        send_cycle_close_reminders: true,
      },
    ],
    group_members: [
      { group_id: GRP_AUTO, user_id: "u-alex", role: "ADMIN", status: "ACTIVE" },
      { group_id: GRP_AUTO, user_id: "u-elena", role: "MEMBER", status: "ACTIVE" },
      { group_id: GRP_AUTO, user_id: "u-marcus", role: "MEMBER", status: "ACTIVE" },
      { group_id: GRP_MANUAL, user_id: "u-alex", role: "ADMIN", status: "ACTIVE" },
      { group_id: GRP_MANUAL, user_id: "u-elena", role: "MEMBER", status: "ACTIVE" },
      { group_id: GRP_ARCHIVED, user_id: "u-alex", role: "ADMIN", status: "ACTIVE" },
      { group_id: GRP_ARCHIVED, user_id: "u-elena", role: "MEMBER", status: "ACTIVE" },
    ],
    expenses: [
      {
        id: "exp-auto-1",
        group_id: GRP_AUTO,
        paid_by: "u-alex",
        amount_cents: 9000,
        expense_date: "2026-11-10T12:00:00.000Z",
        split_breakdown: [
          { user_id: "u-alex", share_cents: 3000 },
          { user_id: "u-elena", share_cents: 3000 },
          { user_id: "u-marcus", share_cents: 3000 },
        ],
        is_locked: false,
        deleted_at: null,
      },
      {
        id: "exp-auto-2",
        group_id: GRP_AUTO,
        paid_by: "u-elena",
        amount_cents: 6000,
        expense_date: "2026-11-20T15:30:00.000Z",
        split_breakdown: [
          { user_id: "u-elena", share_cents: 2000 },
          { user_id: "u-marcus", share_cents: 4000 },
        ],
        is_locked: false,
        deleted_at: null,
      },
      {
        id: "exp-auto-next-cycle",
        group_id: GRP_AUTO,
        paid_by: "u-marcus",
        amount_cents: 3000,
        expense_date: "2026-12-01T00:05:00.000Z",
        split_breakdown: [
          { user_id: "u-alex", share_cents: 1000 },
          { user_id: "u-elena", share_cents: 1000 },
          { user_id: "u-marcus", share_cents: 1000 },
        ],
        is_locked: false,
        deleted_at: null,
      },
      {
        id: "exp-manual-1",
        group_id: GRP_MANUAL,
        paid_by: "u-alex",
        amount_cents: 10000,
        expense_date: "2026-11-18T18:00:00.000Z",
        split_breakdown: [
          { user_id: "u-alex", share_cents: 5000 },
          { user_id: "u-elena", share_cents: 5000 },
        ],
        is_locked: false,
        deleted_at: null,
      },
    ],
    settlements: [
      {
        id: "set-manual-1",
        group_id: GRP_AUTO,
        payer_id: "u-marcus",
        recipient_id: "u-alex",
        amount_cents: 1000,
        currency: "USD",
        payment_rail: "VENMO",
        settlement_handle_id: null,
        status: "CONFIRMED",
        settled_at: "2026-11-25T10:00:00.000Z",
      },
    ],
    billing_cycles: [],
    notifications: [],
    group_audit_logs: [],
  };
}

describe("Issue #116 — Cycle Reset Auto-Settle Engine & 48h Pre-Close Reminder Trigger", () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    mockHasSupabaseEnv.mockReturnValue(true);
    mockHasSupabaseAdminEnv.mockReturnValue(true);
    process.env.CRON_SECRET = "test-cron-secret-116";
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  describe("48h pre-close reminder trigger (idempotent & policy-gated)", () => {
    it("emits CYCLE_CLOSE_REMINDER idempotently only for non-archived groups with send_cycle_close_reminders = true", async () => {
      const db = createSeedDb();
      mockCreateAdminClient.mockReturnValue(createMockSupabase(db));

      const firstRun = await runCycleResetCron({
        bearerToken: "test-cron-secret-116",
        runDate: "2026-11-29",
        nowIso: "2026-11-29T00:00:00.000Z",
      });

      expect(firstRun.evaluatedGroups).toBe(2);
      expect(firstRun.reminderGroupsNotified).toBe(1);
      expect(firstRun.reminderGroupsSkippedDisabled).toBe(1);
      expect(firstRun.remindersSent).toBe(3);
      expect(firstRun.cyclesClosed).toBe(0);
      expect(firstRun.autoSettlementsCreated).toBe(0);

      expect(db.notifications).toHaveLength(3);
      expect(db.notifications.map((n) => n.user_id).sort()).toEqual([
        "u-alex",
        "u-elena",
        "u-marcus",
      ]);

      const secondRun = await runCycleResetCron({
        bearerToken: "test-cron-secret-116",
        runDate: "2026-11-29",
        nowIso: "2026-11-29T06:00:00.000Z",
      });

      expect(secondRun.remindersSent).toBe(0);
      expect(secondRun.reminderGroupsSkippedAlreadySent).toBe(1);
      expect(db.notifications).toHaveLength(3);
    });
  });

  describe("Cycle reset auto-close & AUTO_SETTLED settlement generation", () => {
    it("closes BillingCycle, locks period expenses, generates AUTO_SETTLED settlements, is idempotent, and leaves manual-close groups open", async () => {
      const db = createSeedDb();
      mockCreateAdminClient.mockReturnValue(createMockSupabase(db));

      const firstRun = await runCycleResetCron({
        bearerToken: "test-cron-secret-116",
        runDate: "2026-12-01",
        nowIso: "2026-12-01T00:00:00.000Z",
      });

      expect(firstRun.evaluatedGroups).toBe(2);
      expect(firstRun.cyclesClosed).toBe(1);
      expect(firstRun.manualGroupsLeftOpen).toBe(1);
      expect(firstRun.lockedExpenses).toBe(2);
      expect(firstRun.autoSettlementsCreated).toBe(2);
      expect(firstRun.autoSettledTotalCents).toBe(6000);

      expect(db.expenses.find((e) => e.id === "exp-auto-1")?.is_locked).toBe(true);
      expect(db.expenses.find((e) => e.id === "exp-auto-2")?.is_locked).toBe(true);
      expect(
        db.expenses.find((e) => e.id === "exp-auto-next-cycle")?.is_locked,
      ).toBe(false);

      const postNet = computeGroupMemberNetBalances({
        groupId: GRP_AUTO,
        memberIds: ["u-alex", "u-elena", "u-marcus"],
        expenses: db.expenses.filter(
          (e) => e.group_id === GRP_AUTO && e.expense_date <= "2026-11-30T23:59:59.999Z",
        ),
        settlements: db.settlements.filter((s) => s.group_id === GRP_AUTO),
      });
      expect(postNet.get("u-alex")).toBe(0);
      expect(postNet.get("u-elena")).toBe(0);
      expect(postNet.get("u-marcus")).toBe(0);

      expect(db.billing_cycles.filter((bc) => bc.group_id === GRP_MANUAL)).toHaveLength(0);
      expect(db.expenses.find((e) => e.id === "exp-manual-1")?.is_locked).toBe(false);

      const secondRun = await runCycleResetCron({
        bearerToken: "test-cron-secret-116",
        runDate: "2026-12-01",
        nowIso: "2026-12-01T01:00:00.000Z",
      });

      expect(secondRun.cyclesClosed).toBe(0);
      expect(secondRun.cyclesAlreadyClosed).toBe(1);
      expect(secondRun.autoSettlementsCreated).toBe(0);
    });
  });

  describe("POST /api/cron/cycle-reset HTTP endpoint auth & routing", () => {
    it("rejects invalid CRON_SECRET bearer token with 401 and invalid runDate with 400", async () => {
      const badAuthRes = await app.request(
        "http://localhost:3000/api/cron/cycle-reset?runDate=2026-12-01",
        {
          method: "POST",
          headers: { authorization: "Bearer wrong-secret" },
        },
      );
      expect(badAuthRes.status).toBe(401);

      const badDateRes = await app.request(
        "http://localhost:3000/api/cron/cycle-reset?runDate=2026-02-30",
        {
          method: "POST",
          headers: { authorization: "Bearer test-cron-secret-116" },
        },
      );
      expect(badDateRes.status).toBe(400);
    });

    it("executes via POST with valid CRON_SECRET bearer token and enforces ADMIN role for user sessions", async () => {
      const db = createSeedDb();
      mockCreateAdminClient.mockReturnValue(createMockSupabase(db));

      const cronRes = await app.request(
        "http://localhost:3000/api/cron/cycle-reset?runDate=2026-11-29",
        {
          method: "POST",
          headers: { authorization: "Bearer test-cron-secret-116" },
        },
      );
      expect(cronRes.status).toBe(200);
      const cronBody = (await cronRes.json()) as {
        data: { remindersSent: number };
      };
      expect(cronBody.data.remindersSent).toBe(3);

      mockCreateClient.mockResolvedValue(
        createMockSupabase(db, { id: "u-elena" }),
      );
      const memberRes = await app.request(
        `http://localhost:3000/api/cron/cycle-reset?runDate=2026-12-01&groupId=${GRP_AUTO}`,
        { method: "POST" },
      );
      expect(memberRes.status).toBe(403);

      mockCreateClient.mockResolvedValue(
        createMockSupabase(db, { id: "u-alex" }),
      );
      const adminRes = await app.request(
        `http://localhost:3000/api/cron/cycle-reset?runDate=2026-12-01&groupId=${GRP_AUTO}`,
        { method: "POST" },
      );
      expect(adminRes.status).toBe(200);
      const adminBody = (await adminRes.json()) as {
        data: { cyclesClosed: number; autoSettlementsCreated: number };
      };
      expect(adminBody.data.cyclesClosed).toBe(1);
      expect(adminBody.data.autoSettlementsCreated).toBe(2);
    });
  });

  describe("SQL migration & Vercel Cron configuration", () => {
    it("adds CYCLE_CLOSE_REMINDER and dedupe_key unique index in migration and schedules /api/cron/cycle-reset", () => {
      const migrationSql = fs.readFileSync(
        path.resolve(
          __dirname,
          "../supabase/migrations/20261129000001_cycle_reset_notifications_idempotency.sql",
        ),
        "utf8",
      );
      expect(migrationSql).toContain("'CYCLE_CLOSE_REMINDER'");
      expect(migrationSql).toMatch(/ADD COLUMN IF NOT EXISTS dedupe_key TEXT/i);
      expect(migrationSql).toMatch(
        /CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe_key_uniq/i,
      );

      const vercelJson = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, "../vercel.json"), "utf8"),
      ) as { crons: Array<{ path: string; schedule: string }> };
      expect(vercelJson.crons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: "/api/cron/cycle-reset" }),
        ]),
      );
    });
  });
});
