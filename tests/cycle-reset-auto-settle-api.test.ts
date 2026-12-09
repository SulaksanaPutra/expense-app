import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "@/app/api/[[...route]]/route";
import { billingCyclesController } from "@/controllers/billing-cycles.controller";
import { reportOutboxController } from "@/controllers/report-outbox.controller";
import { groupDebtsController } from "@/controllers/group-debts.controller";
import { billingCyclesService } from "@/services/billing-cycles.service";
import { expenseReportsService } from "@/services/expense-reports.service";
import { groupDebtsService } from "@/services/group-debts.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { reportOutboxService } from "@/services/report-outbox.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  BILLING_CYCLE_STATUS,
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  REPORT_OUTBOX_EVENT_TYPE,
  REPORT_OUTBOX_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
  type BillingCycle,
  type Group,
  type GroupDebt,
  type GroupMember,
  type User,
} from "@/types";

const GRP_AUTO = "11111111-1111-4111-8111-111111111101";
const U_ALEX = "22222222-2222-4222-8222-222222222201";
const U_ELENA = "22222222-2222-4222-8222-222222222202";
const BC_ID = "33333333-3333-4333-8333-333333333301";
const DEBT_ID = "44444444-4444-4444-8444-444444444401";
const TS = "2026-12-01T00:00:00.000Z";

const SAMPLE_GROUP: Group = {
  id: GRP_AUTO,
  name: "Apartment 4B Shared",
  slug: "apt-4b",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  operational_budget_cents: null,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: false,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "tok",
  invite_token_version: 1,
  created_by: U_ALEX,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_CYCLE: BillingCycle = {
  id: BC_ID,
  group_id: GRP_AUTO,
  period_start: "2026-11-01",
  period_end: "2026-11-30",
  status: BILLING_CYCLE_STATUS.CLOSED,
  closed_by: U_ALEX,
  closed_at: TS,
  created_at: TS,
};

const SAMPLE_USERS: User[] = [
  {
    id: U_ALEX,
    full_name: "Alex Rivera",
    email: "alex@example.com",
    phone_number: null,
    phone_verified: false,
    timezone: "UTC",
    base_currency: "USD",
    display_currency: "USD",
    personal_share_cap_cents: null,
    created_at: TS,
    updated_at: TS,
  },
  {
    id: U_ELENA,
    full_name: "Elena Rostova",
    email: "elena@example.com",
    phone_number: null,
    phone_verified: false,
    timezone: "UTC",
    base_currency: "USD",
    display_currency: "USD",
    personal_share_cap_cents: null,
    created_at: TS,
    updated_at: TS,
  },
];

describe("Issue #116 — Billing Cycle Close, Group Debts & Report Cron Controllers", () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.CRON_SECRET = "test-cron-secret-116";
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  it("closes a billing cycle atomically via billingCyclesController.close", async () => {
    const adminMember: GroupMember = {
      group_id: GRP_AUTO,
      user_id: U_ALEX,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: TS,
    };
    vi.spyOn(sessionService, "getUserId").mockResolvedValue(U_ALEX);
    vi.spyOn(groupMembersService, "getByGroupAndUser").mockResolvedValue(adminMember);
    vi.spyOn(groupsService, "getById").mockResolvedValue(SAMPLE_GROUP);
    const closeSpy = vi
      .spyOn(transactionsService, "closeBillingCycleAtomic")
      .mockResolvedValue({
        billingCycleId: BC_ID,
        autoSettlementsCreated: 0,
        lockedExpenseCount: 2,
      });
    vi.spyOn(billingCyclesService, "getById").mockResolvedValue(SAMPLE_CYCLE);

    const res = await billingCyclesController.close({
      groupId: GRP_AUTO,
      cycleSlug: "2026-11",
    });

    expect(closeSpy).toHaveBeenCalledWith({
      groupId: GRP_AUTO,
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
    });
    expect(res.data).toMatchObject({
      billingCycle: {
        id: BC_ID,
        groupId: GRP_AUTO,
        status: BILLING_CYCLE_STATUS.CLOSED,
      },
      lockedExpenseCount: 2,
    });
  });

  it("returns hydrated GroupDebtResource[] via groupDebtsController.list", async () => {
    const debts: GroupDebt[] = [
      {
        id: DEBT_ID,
        group_id: GRP_AUTO,
        payer_id: U_ELENA,
        recipient_id: U_ALEX,
        amount_cents: 4500,
        currency: "USD",
        updated_at: TS,
      },
    ];
    vi.spyOn(sessionService, "getUserId").mockResolvedValue(U_ALEX);
    vi.spyOn(groupMembersService, "getByGroupAndUser").mockResolvedValue({
      group_id: GRP_AUTO,
      user_id: U_ALEX,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: TS,
    });
    vi.spyOn(groupDebtsService, "listByGroup").mockResolvedValue(debts);
    vi.spyOn(usersService, "listByIds").mockResolvedValue(SAMPLE_USERS);

    const res = await groupDebtsController.list({ groupId: GRP_AUTO });

    expect(res.data).toHaveLength(1);
    expect(res.data[0]).toMatchObject({
      id: DEBT_ID,
      groupId: GRP_AUTO,
      payerId: U_ELENA,
      recipientId: U_ALEX,
      amountCents: 4500,
      payer: { id: U_ELENA, fullName: "Elena Rostova" },
      recipient: { id: U_ALEX, fullName: "Alex Rivera" },
    });
    expect(res.meta?.totalCount).toBe(1);
  });

  it("rejects legacy /api/cron/cycle-reset with 404 and executes POST /api/cron/reports with valid CRON_SECRET", async () => {
    const legacyRes = await app.request(
      "http://localhost:3000/api/cron/cycle-reset?runDate=2026-12-01",
      {
        method: "POST",
        headers: { authorization: "Bearer test-cron-secret-116" },
      },
    );
    expect(legacyRes.status).toBe(404);

    const badAuthRes = await app.request(
      "http://localhost:3000/api/cron/reports",
      {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      },
    );
    expect(badAuthRes.status).toBe(403);

    vi.spyOn(transactionsService, "claimReportOutboxBatch").mockResolvedValueOnce([
      {
        id: 1,
        event_type: REPORT_OUTBOX_EVENT_TYPE.EXPENSE_CREATED,
        payload: {
          expense_id: "55555555-5555-4555-8555-555555555501",
          group_id: GRP_AUTO,
          cycle_slug: "2026-11",
          expense_date: "2026-11-10T12:00:00.000Z",
          description: "Groceries",
          category: "Food",
          paid_by: U_ALEX,
          amount_cents: 9000,
          currency: "USD",
          split_method: SPLIT_METHOD.EQUAL,
          is_locked: false,
        },
        status: REPORT_OUTBOX_STATUS.PROCESSING,
        claimed_at: TS,
        created_at: TS,
        processed_at: null,
        last_error: null,
      },
    ]);
    vi.spyOn(expenseReportsService, "upsertProjection").mockResolvedValueOnce(undefined);
    vi.spyOn(reportOutboxService, "markProcessed").mockResolvedValueOnce(undefined);

    const okRes = await reportOutboxController.runCron({
      bearerToken: "test-cron-secret-116",
      batchSize: 25,
    });
    expect(okRes.data.claimedCount).toBe(1);
    expect(okRes.data.processedCount).toBe(1);
    expect(okRes.data.failedCount).toBe(0);
  });

  it("verifies migration SQL for cycle reset notifications idempotency", () => {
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
  });
});
