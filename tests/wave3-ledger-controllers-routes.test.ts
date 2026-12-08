// @vitest-environment jsdom
import { OpenAPIHono } from "@hono/zod-openapi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadExpensesReport,
  escapeCsvCell,
  neutralizeCsvFormula,
  serializeCsv,
  serializeExpensesReportCsv,
  serializeJson,
  triggerBlobDownload,
} from "@/utils/export";

const {
  listExpensesMock,
  getExpensesReportMock,
  createExpenseMock,
  updateExpenseMock,
  deleteExpenseMock,
  listSettlementsMock,
  createSettlementMock,
  confirmSettlementMock,
  deleteSettlementMock,
  listBillingCyclesMock,
  closeBillingCycleMock,
  getDashboardSummaryMock,
  listGroupsMock,
  listGroupMembersMock,
  getAuthenticatedUserIdMock,
  getAuthenticatedProfileMock,
  getAuthenticatedMembershipsMock,
  appendGroupAuditLogMock,
} = vi.hoisted(() => ({
  listExpensesMock: vi.fn(),
  getExpensesReportMock: vi.fn(),
  createExpenseMock: vi.fn(),
  updateExpenseMock: vi.fn(),
  deleteExpenseMock: vi.fn(),
  listSettlementsMock: vi.fn(),
  createSettlementMock: vi.fn(),
  confirmSettlementMock: vi.fn(),
  deleteSettlementMock: vi.fn(),
  listBillingCyclesMock: vi.fn(),
  closeBillingCycleMock: vi.fn(),
  getDashboardSummaryMock: vi.fn(),
  listGroupsMock: vi.fn(),
  listGroupMembersMock: vi.fn(),
  getAuthenticatedUserIdMock: vi.fn(),
  getAuthenticatedProfileMock: vi.fn(),
  getAuthenticatedMembershipsMock: vi.fn(),
  appendGroupAuditLogMock: vi.fn(),
}));

vi.mock("@/services/expenses.service", () => ({
  listExpenses: listExpensesMock,
  getExpensesReport: getExpensesReportMock,
  createExpense: createExpenseMock,
  updateExpense: updateExpenseMock,
  deleteExpense: deleteExpenseMock,
}));

vi.mock("@/services/settlements.service", () => ({
  listSettlements: listSettlementsMock,
  createSettlement: createSettlementMock,
  confirmSettlement: confirmSettlementMock,
  deleteSettlement: deleteSettlementMock,
}));

vi.mock("@/services/billing-cycles.service", () => ({
  listBillingCycles: listBillingCyclesMock,
  closeBillingCycle: closeBillingCycleMock,
}));

vi.mock("@/services/dashboard.service", () => ({
  getDashboardSummary: getDashboardSummaryMock,
}));

vi.mock("@/services/groups.service", () => ({
  listGroups: listGroupsMock,
}));

vi.mock("@/services/group-members.service", () => ({
  listGroupMembers: listGroupMembersMock,
}));

vi.mock("@/services/session.service", () => ({
  getAuthenticatedUserId: getAuthenticatedUserIdMock,
  getAuthenticatedProfile: getAuthenticatedProfileMock,
  getAuthenticatedMemberships: getAuthenticatedMembershipsMock,
  resolveRateLimitActorKey: vi.fn().mockResolvedValue("u-alex"),
}));

vi.mock("@/services/audit-logs.service", () => ({
  appendGroupAuditLog: appendGroupAuditLogMock,
}));

import { closeBillingCycleController } from "@/controllers/billing-cycles.controller";
import { getDashboardController } from "@/controllers/dashboard.controller";
import {
  createExpenseController,
  deleteExpenseController,
  getExpensesReportController,
  listExpensesController,
  updateExpenseController,
} from "@/controllers/expenses.controller";
import {
  confirmSettlementController,
  createSettlementController,
  deleteSettlementController,
  listSettlementsController,
} from "@/controllers/settlements.controller";
import { billingCyclesRoutes } from "@/routes/billing-cycles.routes";
import { dashboardRoutes } from "@/routes/dashboard.routes";
import { expensesRoutes } from "@/routes/expenses.routes";
import {
  formatApiErrorResponse,
  zodValidationDefaultHook,
} from "@/routes/middleware";
import { settlementsRoutes } from "@/routes/settlements.routes";

function createTestApiApp(): OpenAPIHono {
  const app = new OpenAPIHono({
    defaultHook: zodValidationDefaultHook,
  }).basePath("/api");
  app.onError((err, c) => formatApiErrorResponse(c, err));
  app.route("/", expensesRoutes);
  app.route("/", settlementsRoutes);
  app.route("/", billingCyclesRoutes);
  app.route("/", dashboardRoutes);
  return app;
}

const SAMPLE_GROUP = {
  id: "grp-1",
  name: "Apt 4B",
  slug: "apt-4b",
  group_type: "RESIDENTIAL" as const,
  category: "HOME" as const,
  status: "ACTIVE" as const,
  base_currency: "USD",
  default_split_mode: "EQUAL" as const,
  operational_budget_cents: 200_000,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  auto_settle_on_reset: true,
  allow_any_member_add_expense: true,
  require_receipt_over_100: false,
  send_cycle_close_reminders: true,
  trip_auto_archive_enabled: false,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "tok-1",
  invite_token_version: 1,
  created_by: "u-alex",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const SAMPLE_EXPENSE = {
  id: "exp-1",
  group_id: "grp-1",
  created_by: "u-alex",
  paid_by: "u-alex",
  description: "Trader Joe's",
  category: "Groceries",
  expense_date: "2026-12-05T12:00:00.000Z",
  amount_cents: 10_000,
  currency: "USD",
  split_method: "EQUAL" as const,
  split_breakdown: [
    { user_id: "u-alex", share_cents: 5_000, percentage: 50 },
    { user_id: "u-elena", share_cents: 5_000, percentage: 50 },
  ],
  receipt_url: null,
  adjustment_for_expense_id: null,
  is_locked: false,
  deleted_at: null,
  created_at: "2026-12-05T12:00:00.000Z",
  updated_at: "2026-12-05T12:00:00.000Z",
};

const SAMPLE_SETTLEMENT = {
  id: "set-1",
  group_id: "grp-1",
  payer_id: "u-elena",
  recipient_id: "u-alex",
  amount_cents: 5_000,
  currency: "USD",
  payment_rail: "VENMO" as const,
  settlement_handle_id: null,
  status: "PENDING_CONFIRMATION" as const,
  confirmed_by: null,
  confirmed_at: null,
  settled_at: "2026-12-06T12:00:00.000Z",
};

const SAMPLE_CYCLE = {
  id: "cyc-1",
  group_id: "grp-1",
  period_start: "2026-12-01",
  period_end: "2026-12-31",
  status: "CLOSED" as const,
  closed_by: "u-alex",
  closed_at: "2026-12-08T00:00:00.000Z",
  created_at: "2026-12-01T00:00:00.000Z",
};

describe("Wave 3 — Shared Controllers, Hono Routes & Client-Side Export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthenticatedUserIdMock.mockResolvedValue("u-alex");
    getAuthenticatedProfileMock.mockResolvedValue({
      id: "u-alex",
      full_name: "Alex Rivera",
      email: "alex@example.com",
      phone_number: null,
      phone_verified: false,
      timezone: "America/Los_Angeles",
      base_currency: "USD",
      display_currency: "USD",
      personal_share_cap_cents: null,
      auto_include_in_expenses: true,
      notification_prefs: {},
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    });
    getAuthenticatedMembershipsMock.mockResolvedValue([
      {
        group_id: "grp-1",
        user_id: "u-alex",
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 50,
        share_units: 1,
        joined_at: "2026-01-01T00:00:00.000Z",
      },
    ]);
    listGroupsMock.mockResolvedValue({
      ok: true,
      data: { groups: [SAMPLE_GROUP], cycleSlug: "2026-12" },
    });
    listGroupMembersMock.mockResolvedValue({
      ok: true,
      data: {
        members: [
          {
            group_id: "grp-1",
            user_id: "u-alex",
            role: "ADMIN",
            status: "ACTIVE",
            share_percentage: 50,
            share_units: 1,
            joined_at: "2026-01-01T00:00:00.000Z",
          },
          {
            group_id: "grp-1",
            user_id: "u-elena",
            role: "MEMBER",
            status: "ACTIVE",
            share_percentage: 50,
            share_units: 1,
            joined_at: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });
    listSettlementsMock.mockResolvedValue({
      ok: true,
      data: { settlements: [SAMPLE_SETTLEMENT], totalCount: 1 },
    });
    listBillingCyclesMock.mockResolvedValue({
      ok: true,
      data: { billingCycles: [] },
    });
    listExpensesMock.mockResolvedValue({
      ok: true,
      data: { expenses: [SAMPLE_EXPENSE], totalCount: 1 },
    });
    getExpensesReportMock.mockResolvedValue({
      ok: true,
      data: {
        scopeLabel: "group:grp-1",
        cycleSlug: "2026-12",
        expenses: [SAMPLE_EXPENSE],
        totalCount: 1,
        truncated: false,
      },
    });
    createExpenseMock.mockResolvedValue({
      ok: true,
      data: { expense: SAMPLE_EXPENSE },
    });
    updateExpenseMock.mockResolvedValue({
      ok: true,
      data: { expense: { ...SAMPLE_EXPENSE, description: "Updated Groceries" } },
    });
    deleteExpenseMock.mockResolvedValue({
      ok: true,
      data: { expenseId: "exp-1", deletedAt: "2026-12-08T00:00:00.000Z" },
    });
    createSettlementMock.mockResolvedValue({
      ok: true,
      data: { settlement: SAMPLE_SETTLEMENT },
    });
    confirmSettlementMock.mockResolvedValue({
      ok: true,
      data: {
        settlement: {
          ...SAMPLE_SETTLEMENT,
          status: "CONFIRMED",
          confirmed_by: "u-alex",
          confirmed_at: "2026-12-08T00:00:00.000Z",
        },
      },
    });
    deleteSettlementMock.mockResolvedValue({
      ok: true,
      data: { settlementId: "set-1", deletedAt: "2026-12-08T00:00:00.000Z" },
    });
    closeBillingCycleMock.mockResolvedValue({
      ok: true,
      data: { billingCycle: SAMPLE_CYCLE, lockedExpenseCount: 1 },
    });
    getDashboardSummaryMock.mockResolvedValue({
      ok: true,
      data: { groupId: "grp-1", cycleSlug: "2026-12", totalExpenseCount: 1 },
    });
    appendGroupAuditLogMock.mockResolvedValue({ ok: true, data: {} });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("matches GET /api/expenses HTTP response with listExpensesController in-process parity", async () => {
    const app = createTestApiApp();
    const res = await app.request(
      "/api/expenses?groupId=grp-1&cycleSlug=2026-12&page=1&pageSize=10",
    );
    expect(res.status).toBe(200);
    const httpBody = await res.json();

    const controllerResult = await listExpensesController({
      groupId: "grp-1",
      cycleSlug: "2026-12",
      page: 1,
      pageSize: 10,
    });
    expect(controllerResult.ok).toBe(true);
    if (controllerResult.ok) {
      expect(httpBody).toEqual(controllerResult.data);
      expect(httpBody.data).toHaveLength(1);
      expect(httpBody.data[0].groupName).toBe("Apt 4B");
      expect(httpBody.meta.pagination.totalItems).toBe(1);
    }
  });

  it("handles POST, PATCH, DELETE /api/expenses and GET /api/expenses/report", async () => {
    const app = createTestApiApp();

    const createRes = await app.request("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: "grp-1",
        description: "Trader Joe's",
        category: "Groceries",
        amountCents: 10_000,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    const directCreated = await createExpenseController({
      groupId: "grp-1",
      description: "Trader Joe's",
      category: "Groceries",
      amountCents: 10_000,
    });
    expect(directCreated.ok).toBe(true);
    if (directCreated.ok) {
      expect(createdBody).toEqual(directCreated.data);
    }

    const patchRes = await app.request("/api/expenses/exp-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: "grp-1",
        description: "Updated Groceries",
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    const directUpdated = await updateExpenseController({
      groupId: "grp-1",
      expenseId: "exp-1",
      description: "Updated Groceries",
    });
    expect(directUpdated.ok).toBe(true);
    if (directUpdated.ok) {
      expect(patchBody).toEqual(directUpdated.data);
    }

    const deleteRes = await app.request("/api/expenses/exp-1?groupId=grp-1", {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
    const deleteBody = await deleteRes.json();
    const directDeleted = await deleteExpenseController({
      groupId: "grp-1",
      expenseId: "exp-1",
    });
    expect(directDeleted.ok).toBe(true);
    if (directDeleted.ok) {
      expect(deleteBody).toEqual(directDeleted.data);
    }

    const reportRes = await app.request(
      "/api/expenses/report?groupId=grp-1&cycleSlug=2026-12",
    );
    expect(reportRes.status).toBe(200);
    const reportBody = await reportRes.json();
    const directReport = await getExpensesReportController({
      groupId: "grp-1",
      cycleSlug: "2026-12",
    });
    expect(directReport.ok).toBe(true);
    if (directReport.ok) {
      expect(reportBody).toEqual(directReport.data);
      expect(reportBody.meta.limit).toBe(10_000);
      expect(reportBody.meta.truncated).toBe(false);
    }
  });

  it("handles GET/POST/PATCH/DELETE /api/settlements and POST /api/billing-cycles/close", async () => {
    const app = createTestApiApp();

    const listRes = await app.request("/api/settlements?groupId=grp-1");
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    const directList = await listSettlementsController({ groupId: "grp-1" });
    expect(directList.ok).toBe(true);
    if (directList.ok) {
      expect(listBody).toEqual(directList.data);
    }

    const createRes = await app.request("/api/settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: "grp-1",
        payerId: "u-elena",
        recipientId: "u-alex",
        amountCents: 5_000,
        paymentRail: "VENMO",
      }),
    });
    expect(createRes.status).toBe(201);
    const createBody = await createRes.json();
    const directCreate = await createSettlementController({
      groupId: "grp-1",
      payerId: "u-elena",
      recipientId: "u-alex",
      amountCents: 5_000,
      paymentRail: "VENMO",
    });
    expect(directCreate.ok).toBe(true);
    if (directCreate.ok) {
      expect(createBody).toEqual(directCreate.data);
    }

    const confirmRes = await app.request("/api/settlements/set-1?groupId=grp-1", {
      method: "PATCH",
    });
    expect(confirmRes.status).toBe(200);
    const confirmBody = await confirmRes.json();
    const directConfirm = await confirmSettlementController({
      groupId: "grp-1",
      settlementId: "set-1",
    });
    expect(directConfirm.ok).toBe(true);
    if (directConfirm.ok) {
      expect(confirmBody).toEqual(directConfirm.data);
    }

    const deleteRes = await app.request("/api/settlements/set-1?groupId=grp-1", {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
    const deleteBody = await deleteRes.json();
    const directDelete = await deleteSettlementController({
      groupId: "grp-1",
      settlementId: "set-1",
    });
    expect(directDelete.ok).toBe(true);
    if (directDelete.ok) {
      expect(deleteBody).toEqual(directDelete.data);
    }

    const closeRes = await app.request("/api/billing-cycles/close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: "grp-1", cycleSlug: "2026-12" }),
    });
    expect(closeRes.status).toBe(200);
    const closeBody = await closeRes.json();
    const directClose = await closeBillingCycleController({
      groupId: "grp-1",
      cycleSlug: "2026-12",
    });
    expect(directClose.ok).toBe(true);
    if (directClose.ok) {
      expect(closeBody).toEqual(directClose.data);
    }
  });

  it("matches GET /api/dashboard parity and propagates 401 unauthorized", async () => {
    const app = createTestApiApp();

    const okRes = await app.request("/api/dashboard?groupId=grp-1&cycleSlug=2026-12");
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    const directDash = await getDashboardController({
      groupId: "grp-1",
      cycleSlug: "2026-12",
    });
    expect(directDash.ok).toBe(true);
    if (directDash.ok) {
      expect(okBody).toEqual(directDash.data);
    }

    getDashboardSummaryMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    });
    const unauthRes = await app.request("/api/dashboard");
    expect(unauthRes.status).toBe(401);
    const unauthBody = await unauthRes.json();
    expect(unauthBody).toEqual({
      error: "Authentication required.",
      code: "UNAUTHORIZED",
    });
  });

  it("neutralizes CSV formula injection and triggers browser Blob downloads", () => {
    expect(neutralizeCsvFormula("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(neutralizeCsvFormula("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(neutralizeCsvFormula("-2+3")).toBe("'-2+3");
    expect(neutralizeCsvFormula("@SUM(1,2)")).toBe("'@SUM(1,2)");
    expect(neutralizeCsvFormula("\t=1")).toBe("'\t=1");
    expect(neutralizeCsvFormula("\r=1")).toBe("'\r=1");
    expect(escapeCsvCell('=HYPERLINK("a","b")')).toBe(
      '"\'=HYPERLINK(""a"",""b"")"',
    );

    const csv = serializeCsv(
      ["Description", "Amount"],
      [["=1+1", "10.00"]],
    );
    expect(csv).toBe("Description,Amount\n'=1+1,10.00\n");

    const reportCsv = serializeExpensesReportCsv([
      {
        id: "exp-1",
        groupName: "=EvilGroup",
        expenseDate: "2026-12-08T00:00:00.000Z",
        description: "+Malicious",
        category: "Groceries",
        payerName: "@Alex",
        amountCents: 1250,
        currency: "USD",
        splitMethod: "EQUAL",
        isLocked: false,
      },
    ]);
    expect(reportCsv).toContain("'=EvilGroup");
    expect(reportCsv).toContain("'+Malicious");
    expect(reportCsv).toContain("'@Alex");
    expect(reportCsv).toContain("12.50");

    const json = serializeJson({ ok: true }, false);
    expect(json).toBe('{"ok":true}');

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const clicked: Array<{ href: string | null; download: string | null }> = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push({
          href: this.getAttribute("href"),
          download: this.getAttribute("download"),
        });
      });

    URL.createObjectURL = vi.fn().mockReturnValue("blob:https://test/123");
    URL.revokeObjectURL = vi.fn();

    triggerBlobDownload("a,b\n1,2\n", "test.csv", "text/csv");
    downloadExpensesReport({
      scopeLabel: "Apt 4B",
      cycleSlug: "2026-12",
      expenses: [],
      format: "csv",
    });

    expect(clicked).toEqual([
      { href: "blob:https://test/123", download: "test.csv" },
      { href: "blob:https://test/123", download: "ledgersplit-apt-4b-2026-12.csv" },
    ]);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);

    clickSpy.mockRestore();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });
});
