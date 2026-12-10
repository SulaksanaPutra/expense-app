import { describe, expect, it } from "vitest";
import { AccountStatusResource } from "@/dto/account";
import { GroupAuditLogResource } from "@/dto/audit-logs";
import { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";
import {
  ExpenseReportResource,
  type ListExpenseReportsResponse,
} from "@/dto/expense-reports";
import { ExpenseRevisionResource } from "@/dto/expense-revisions";
import { ExpenseResource } from "@/dto/expenses";
import { GroupBalanceResource } from "@/dto/group-balances";
import { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import { GroupDebtResource } from "@/dto/group-debts";
import { GroupMemberResource } from "@/dto/group-members";
import { GroupSettingResource } from "@/dto/group-settings";
import { GroupResource } from "@/dto/groups";
import { ReportOutboxRunResource } from "@/dto/report-outbox";
import { SecuritySessionsResource } from "@/dto/security-sessions";
import { SettlementHandleResource } from "@/dto/settlement-handles";
import { SettlementResource } from "@/dto/settlements";
import { UserSettingResource } from "@/dto/user-settings";
import { UserResource } from "@/dto/users";
import { InternalServerError } from "@/lib/errors";
import type { User } from "@/types";

const sampleUser: User = {
  id: "usr-1",
  full_name: "Ada Lovelace",
  email: "ada@example.com",
  phone_number: "+15550100",
  phone_verified: true,
  timezone: "UTC",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: 50000,
  is_guest: false,
  guest_created_by: null,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const sampleUserResource = UserResource.from({
  ...sampleUser,
  avatarUrl: "https://example.com/ada.png",
});

const recipientUserResource = UserResource.from({
  ...sampleUser,
  id: "usr-2",
  full_name: "Grace Hopper",
  email: "grace@example.com",
  avatarUrl: null,
});

describe("DTO Transformers (Issue #210)", () => {
  it("projects flat UserResource and drops sensitive/extra fields", () => {
    expect(sampleUserResource).toEqual({
      id: "usr-1",
      fullName: "Ada Lovelace",
      email: "ada@example.com",
      avatarUrl: "https://example.com/ada.png",
    });
    expect("phone_number" in sampleUserResource).toBe(false);
    expect("personal_share_cap_cents" in sampleUserResource).toBe(false);
    expect(recipientUserResource.avatarUrl).toBeNull();
  });

  it("fails fast with InternalServerError when a required source key is missing", () => {
    const partialUser = {
      id: "usr-1",
      full_name: "Ada Lovelace",
    } as unknown as User;

    expect(() => UserResource.from(partialUser)).toThrowError(
      InternalServerError,
    );
  });

  it("maps UserSettingResource and GroupSettingResource cleanly", () => {
    const userSetting = UserSettingResource.from({
      user_id: "usr-1",
      auto_include_in_expenses: true,
      notification_prefs: {
        new_expense_added: true,
        settlement_recorded: false,
        cycle_close_reminder: true,
        monthly_summary_digest: false,
        sms_nudges_opt_in: true,
        auto_settlement_reminders: false,
        default_split_method: "PERCENTAGE",
      },
      updated_at: "2026-12-08T00:00:00.000Z",
    });

    expect(userSetting).toEqual({
      userId: "usr-1",
      autoIncludeInExpenses: true,
      notificationPrefs: {
        newExpenseAdded: true,
        settlementRecorded: false,
        cycleCloseReminder: true,
        monthlySummaryDigest: false,
        smsNudgesOptIn: true,
        autoSettlementReminders: false,
        defaultSplitMethod: "PERCENTAGE",
      },
      updatedAt: "2026-12-08T00:00:00.000Z",
    });

    const groupSetting = GroupSettingResource.from({
      group_id: "grp-1",
      auto_settle_on_reset: true,
      allow_any_member_add_expense: false,
      require_receipt_over_100: true,
      send_cycle_close_reminders: true,
      updated_at: "2026-12-08T00:00:00.000Z",
    });

    expect(groupSetting).toEqual({
      groupId: "grp-1",
      autoSettleOnReset: true,
      allowAnyMemberAddExpense: false,
      requireReceiptOver100: true,
      sendCycleCloseReminders: true,
      updatedAt: "2026-12-08T00:00:00.000Z",
    });
  });

  it("maps ExpenseResource with flat UserResource payer and zero legacy fields", () => {
    const expense = ExpenseResource.from({
      id: "exp-1",
      group_id: "grp-1",
      groupName: "Apartment",
      groupBaseCurrency: "USD",
      created_by: "usr-1",
      paid_by: "usr-1",
      payer: sampleUserResource,
      description: "Groceries",
      category: "Groceries",
      expense_date: "2026-12-08",
      amount_cents: 4200,
      currency: "USD",
      split_method: "EQUAL",
      split_breakdown: [
        { user_id: "usr-1", share_cents: 2100 },
        { user_id: "usr-2", share_cents: 2100 },
      ],
      receipt_url: null,
      is_locked: false,
      deleted_at: null,
      created_at: "2026-12-08T00:00:00.000Z",
      updated_at: "2026-12-08T00:00:00.000Z",
    });

    expect(expense.payer).toEqual(sampleUserResource);
    expect(expense.splitBreakdown).toHaveLength(2);
    expect("payerName" in expense).toBe(false);
    expect("adjustmentForExpenseId" in expense).toBe(false);
  });

  it("maps ExpenseRevisionResource and ExpenseAdjustmentResource with typed fields", () => {
    const revision = ExpenseRevisionResource.from({
      id: "rev-1",
      expense_id: "exp-1",
      updated_by: "usr-1",
      updatedByUser: sampleUserResource,
      old_snapshot: {
        description: "Old",
        category: "General",
        amountCents: 1000,
        currency: "USD",
        expenseDate: "2026-12-07",
        splitMethod: "EQUAL",
        paidBy: "usr-1",
      },
      new_snapshot: {
        description: "New",
        category: "Groceries",
        amountCents: 1200,
        currency: "USD",
        expenseDate: "2026-12-08",
        splitMethod: "EQUAL",
        paidBy: "usr-1",
      },
      is_latest: true,
      created_at: "2026-12-08T00:00:00.000Z",
    });

    expect(revision.isLatest).toBe(true);
    expect(revision.updatedByUser).toEqual(sampleUserResource);
    expect(revision.newSnapshot.amountCents).toBe(1200);

    const adjustment = ExpenseAdjustmentResource.from({
      id: "adj-1",
      group_id: "grp-1",
      expense_id: "exp-1",
      created_by: "usr-1",
      paid_by: "usr-1",
      payer: sampleUserResource,
      reason: "Tip correction",
      delta_cents: 300,
      currency: "USD",
      split_method: "EQUAL",
      split_breakdown: [{ user_id: "usr-1", share_cents: 150 }],
      adjusted_at: "2026-12-08T00:00:00.000Z",
    });

    expect(adjustment.deltaCents).toBe(300);
    expect(adjustment.payer).toEqual(sampleUserResource);
  });

  it("maps GroupResource and GroupMemberResource without god embeds or legacy fields", () => {
    const group = GroupResource.from({
      id: "grp-1",
      name: "Apartment",
      slug: "apartment",
      group_type: "RESIDENTIAL",
      category: "HOME",
      status: "ACTIVE",
      base_currency: "USD",
      split_mode: "EQUAL",
      operational_budget_cents: 100000,
      billing_cycle_anchor_day: 1,
      cycle_reset_day: 1,
      trip_auto_archive_enabled: false,
      trip_auto_archive_days: 7,
      residential_lease_prompt_enabled: true,
      zero_balance_since: null,
      lease_prompt_snoozed_until: null,
      archived_at: null,
      archived_by: null,
      invite_token: "tok-1",
      invite_token_version: 1,
      created_by: "usr-1",
      currentUserRole: "ADMIN",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-08T00:00:00.000Z",
    });

    expect(group.splitMode).toBe("EQUAL");
    expect("defaultSplitMode" in group).toBe(false);
    expect("members" in group).toBe(false);

    const member = GroupMemberResource.from({
      group_id: "grp-1",
      user_id: "usr-1",
      user: sampleUserResource,
      role: "ADMIN",
      status: "ACTIVE",
      share_percentage: 50,
      share_units: 1,
      joined_at: "2026-12-01T00:00:00.000Z",
      isCurrentUser: true,
      isGuest: false,
    });

    expect(member.user).toEqual(sampleUserResource);
    expect("netBalanceCents" in member).toBe(false);
  });

  it("maps GroupBalanceResource, GroupDebtResource, and GroupCycleSummaryResource", () => {
    const balance = GroupBalanceResource.from({
      group_id: "grp-1",
      user_id: "usr-1",
      user: sampleUserResource,
      currency: "USD",
      balance_cents: 2500,
      unsettled_expense_count: 2,
      updated_at: "2026-12-08T00:00:00.000Z",
    });
    expect(balance.balanceCents).toBe(2500);
    expect("netBalanceCents" in balance).toBe(false);

    const debt = GroupDebtResource.from({
      id: "dbt-1",
      group_id: "grp-1",
      payer_id: "usr-1",
      payer: sampleUserResource,
      recipient_id: "usr-2",
      recipient: recipientUserResource,
      amount_cents: 2500,
      currency: "USD",
      updated_at: "2026-12-08T00:00:00.000Z",
    });
    expect(debt.payer).toEqual(sampleUserResource);
    expect(debt.recipient).toEqual(recipientUserResource);

    const summary = GroupCycleSummaryResource.from({
      id: "gcs-1",
      group_id: "grp-1",
      billing_cycle_id: "bc-1",
      cycle_slug: "2026-12",
      currency: "USD",
      total_expenses_cents: 10000,
      total_settled_cents: 5000,
      transaction_count: 4,
      category_totals: [
        { category: "Groceries", amount_cents: 10000, transaction_count: 4 },
      ],
      member_totals: [
        { user_id: "usr-1", paid_cents: 10000, share_cents: 5000 },
      ],
      updated_at: "2026-12-08T00:00:00.000Z",
    });
    expect(summary.totalExpensesCents).toBe(10000);
    expect(summary.categoryTotals[0].transactionCount).toBe(4);
    expect(summary.memberTotals[0].paidCents).toBe(10000);
  });

  it("maps SettlementResource, GroupAuditLogResource, ExpenseReportResource with lastSyncedAt meta", () => {
    const settlement = SettlementResource.from({
      id: "stl-1",
      group_id: "grp-1",
      payer_id: "usr-1",
      payer: sampleUserResource,
      recipient_id: "usr-2",
      recipient: recipientUserResource,
      amount_cents: 1500,
      currency: "USD",
      payment_rail: "VENMO",
      settlement_handle_id: null,
      status: "CONFIRMED",
      confirmed_by: "usr-2",
      confirmed_at: "2026-12-08T00:00:00.000Z",
      settled_at: "2026-12-08T00:00:00.000Z",
    });
    expect(settlement.payer).toEqual(sampleUserResource);
    expect(settlement.recipient).toEqual(recipientUserResource);

    const auditLog = GroupAuditLogResource.from({
      id: "aud-1",
      group_id: "grp-1",
      actor_id: "usr-1",
      actor: sampleUserResource,
      event_type: "GROUP_CREATED",
      category: "GOVERNANCE",
      summary: "Group created",
      details: ["Split mode: EQUAL"],
      metadata: {},
      created_at: "2026-12-08T00:00:00.000Z",
    });
    expect(auditLog.actor).toEqual(sampleUserResource);
    expect("actorName" in auditLog).toBe(false);
    expect("metadata" in auditLog).toBe(false);

    const report = ExpenseReportResource.from({
      expense_id: "exp-1",
      group_id: "grp-1",
      groupName: "Apartment",
      cycle_slug: "2026-12",
      expense_date: "2026-12-08",
      description: "Groceries",
      category: "Groceries",
      paid_by: "usr-1",
      payer: sampleUserResource,
      amount_cents: 4200,
      currency: "USD",
      split_method: "EQUAL",
      is_locked: false,
      synced_at: "2026-12-08T01:00:00.000Z",
    });

    const response: ListExpenseReportsResponse = {
      data: [report],
      meta: {
        truncated: false,
        totalCount: 1,
        limit: 10000,
        groupId: "grp-1",
        cycleSlug: "2026-12",
        lastSyncedAt: "2026-12-08T01:00:00.000Z",
      },
    };
    expect(response.meta?.lastSyncedAt).toBe("2026-12-08T01:00:00.000Z");
    expect(response.data[0].payer).toEqual(sampleUserResource);
  });

  it("maps ReportOutboxRunResource, SettlementHandleResource, SecuritySessionsResource, and AccountStatusResource", () => {
    const outboxRun = ReportOutboxRunResource.from({
      claimedCount: 3,
      processedCount: 3,
      failedCount: 0,
      upsertedCount: 2,
      deletedCount: 1,
      lockedCount: 0,
      lastSyncedAt: "2026-12-08T01:00:00.000Z",
    });
    expect(outboxRun.processedCount).toBe(3);

    const handle = SettlementHandleResource.from({
      id: "sh-1",
      user_id: "usr-1",
      provider: "VENMO",
      handle: "@ada",
      display_note: null,
      is_default: true,
      created_at: "2026-12-08T00:00:00.000Z",
      updated_at: "2026-12-08T00:00:00.000Z",
    });
    expect(handle.isDefault).toBe(true);

    const security = SecuritySessionsResource.from({
      sso: {
        googleConnected: true,
        email: "ada@example.com",
        providerLabel: "Google",
        statusLabel: "Connected",
        twoFactorEnforced: true,
      },
      passkeys: [],
      sessions: [],
    });
    expect(security.sso.googleConnected).toBe(true);

    const account = AccountStatusResource.from({
      canDelete: false,
      balances: [
        {
          groupId: "grp-1",
          groupName: "Apartment",
          groupStatus: "ACTIVE",
          baseCurrency: "USD",
          memberStatus: "ACTIVE",
          role: "ADMIN",
          balanceCents: 1500,
        },
      ],
    });
    expect(account.unsettledGroups).toHaveLength(1);
    expect(account.unsettledGroups[0].balanceCents).toBe(1500);
    expect("netBalanceCents" in account.unsettledGroups[0]).toBe(false);
    expect("formattedBalance" in account.unsettledGroups[0]).toBe(false);
  });
});
