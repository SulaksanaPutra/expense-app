import { describe, expect, it } from "vitest";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import {
  GROUP_CATEGORY,
  GROUP_TYPE,
  HELPER_ACTION_TYPE,
  HELPER_PAGE_ID,
  HELPER_PROPOSAL_REJECT_REASON,
  PAYMENT_RAIL,
  REMINDER_CHANNEL,
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  SPLIT_MODE,
} from "@/types";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

describe("validateHelperActionProposal (mutation)", () => {
  it("rejects danger-zone actions, unknown actions, off-page actions, and non-object payloads", () => {
    const danger = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: "DELETE_ACCOUNT",
      rawPayload: {},
      previewFields: [],
    });
    expect(danger).toEqual({
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE,
      issues: ["Action is excluded as a danger-zone operation."],
    });

    const unknown = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: "NOT_A_REAL_ACTION",
      rawPayload: {},
      previewFields: [],
    });
    expect(unknown).toEqual({
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.UNKNOWN_ACTION,
      issues: ["Action type is not in the allowlisted helper registry."],
    });

    const offPage = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {},
      previewFields: [],
      activeGroupId: UUID_1,
      cycleSlug: "2026-04",
    });
    expect(offPage.ok).toBe(false);
    if (!offPage.ok) {
      expect(offPage.reason).toBe(HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE);
    }
    if (
      !offPage.ok &&
      offPage.reason === HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE
    ) {
      expect(offPage.redirectProposal.targetPageId).toBe(
        HELPER_PAGE_ID.EXPENSES,
      );
      expect(offPage.redirectProposal.reason).toContain("Create Expense");
      expect(offPage.redirectProposal.targetPath).toContain(UUID_1);
      expect(offPage.redirectProposal.targetPath).toContain("2026-04");
    }

    for (const badPayload of [null, "str", 123, []]) {
      const res = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.DASHBOARD,
        actionType: HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
        rawPayload: badPayload,
        previewFields: [],
      });
      expect(res).toEqual({
        ok: false,
        reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
        issues: ["Payload must be a JSON object."],
      });
    }
  });

  it("rejects empty payloads with exact Required issues for every action type", () => {
    const cases: Array<{
      page: Parameters<typeof validateHelperActionProposal>[0]["currentPageId"];
      action: (typeof HELPER_ACTION_TYPE)[keyof typeof HELPER_ACTION_TYPE];
      expectedIssues: string[];
    }> = [
      {
        page: HELPER_PAGE_ID.DASHBOARD,
        action: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
        expectedIssues: [
          "groupId: Required",
          "payerId: Required",
          "recipientId: Required",
          "amountCents: Required",
        ],
      },
      {
        page: HELPER_PAGE_ID.DASHBOARD,
        action: HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
        expectedIssues: ["groupId: Required", "settlementId: Required"],
      },
      {
        page: HELPER_PAGE_ID.DASHBOARD,
        action: HELPER_ACTION_TYPE.SEND_REMINDER,
        expectedIssues: ["groupId: Required", "debtorId: Required"],
      },
      {
        page: HELPER_PAGE_ID.EXPENSES,
        action: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        expectedIssues: [
          "groupId: Required",
          "description: Required",
          "category: Required",
          "amountCents: Required",
        ],
      },
      {
        page: HELPER_PAGE_ID.EXPENSES,
        action: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
        expectedIssues: ["groupId: Required", "expenseId: Required"],
      },
      {
        page: HELPER_PAGE_ID.EXPENSES,
        action: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
        expectedIssues: [
          "groupId: Required",
          "expenseId: Required",
          "reason: Required",
          "deltaCents: Required",
        ],
      },
      {
        page: HELPER_PAGE_ID.SPLIT_GROUPS,
        action: HELPER_ACTION_TYPE.CREATE_GROUP,
        expectedIssues: [
          "name: Required",
          "category: Required",
          "baseCurrency: Required",
          "splitMode: Required",
          "billingCycleAnchorDay: Required",
        ],
      },
      {
        page: HELPER_PAGE_ID.SPLIT_GROUPS,
        action: HELPER_ACTION_TYPE.UPDATE_GROUP,
        expectedIssues: ["groupId: Required"],
      },
      {
        page: HELPER_PAGE_ID.SPLIT_GROUPS,
        action: HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
        expectedIssues: ["groupId: Required"],
      },
      {
        page: HELPER_PAGE_ID.SPLIT_GROUPS,
        action: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
        expectedIssues: ["groupId: Required", "email: Required"],
      },
      {
        page: HELPER_PAGE_ID.SPLIT_GROUPS,
        action: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
        expectedIssues: ["groupId: Required"],
      },
      {
        page: HELPER_PAGE_ID.SETTINGS,
        action: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
        expectedIssues: ["provider: Required", "handle: Required"],
      },
      {
        page: HELPER_PAGE_ID.SETTINGS,
        action: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
        expectedIssues: ["handleId: Required"],
      },
      {
        page: HELPER_PAGE_ID.SETTINGS,
        action: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
        expectedIssues: ["handleId: Required"],
      },
    ];

    for (const c of cases) {
      const res = validateHelperActionProposal({
        currentPageId: c.page,
        actionType: c.action,
        rawPayload: {},
        previewFields: [],
      });
      expect(res.ok).toBe(false);
      if (
        !res.ok &&
        res.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
      ) {
        expect(res.issues).toEqual(c.expectedIssues);
      }
    }

    const emptyUserSettings = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      rawPayload: {},
      previewFields: [],
    });
    expect(emptyUserSettings.ok).toBe(true);
  });

  it("validates RECORD_SETTLEMENT, CONFIRM_SETTLEMENT, and SEND_REMINDER on dashboard", () => {
    const sameParty = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
      rawPayload: {
        groupId: UUID_1,
        payerId: UUID_2,
        recipientId: UUID_2,
        amountCents: 500,
      },
      previewFields: [{ label: "Amount", value: "$5.00" }],
    });
    expect(sameParty.ok).toBe(false);
    if (
      !sameParty.ok &&
      sameParty.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(sameParty.issues).toContain(
        "recipientId: payerId and recipientId must be different",
      );
    }

    const minimalSettlement = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
      rawPayload: {
        groupId: UUID_1,
        payerId: UUID_2,
        recipientId: UUID_3,
        amountCents: 100,
      },
      previewFields: [],
    });
    expect(minimalSettlement.ok).toBe(true);

    const validSettlement = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
      rawPayload: {
        groupId: UUID_1,
        payerId: UUID_2,
        recipientId: UUID_3,
        amountCents: 1,
        paymentRail: PAYMENT_RAIL.VENMO,
        settlementHandleId: null,
      },
      previewFields: [{ label: "  Amount ", value: " $0.01 " }],
    });
    expect(validSettlement.ok).toBe(true);
    if (validSettlement.ok) {
      expect(validSettlement.proposal.previewFields).toEqual([
        { label: "Amount", value: "$0.01" },
      ]);
      expect(JSON.parse(validSettlement.proposal.payloadJson)).toEqual({
        groupId: UUID_1,
        payerId: UUID_2,
        recipientId: UUID_3,
        amountCents: 1,
        paymentRail: PAYMENT_RAIL.VENMO,
        settlementHandleId: null,
      });
    }

    const confirm = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
      rawPayload: { groupId: UUID_1, settlementId: UUID_2 },
      previewFields: [],
    });
    expect(confirm.ok).toBe(true);
    if (confirm.ok) {
      expect(confirm.proposal.targetEndpoint).toBe(
        `/api/settlements/${UUID_2}/confirm`,
      );
    }

    const minimalReminder = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
      rawPayload: { groupId: UUID_1, debtorId: UUID_2 },
      previewFields: [],
    });
    expect(minimalReminder.ok).toBe(true);

    const reminder = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
      rawPayload: {
        groupId: UUID_1,
        debtorId: UUID_2,
        channel: REMINDER_CHANNEL.EMAIL,
        amountCents: null,
      },
      previewFields: [],
    });
    expect(reminder.ok).toBe(true);

    const badReminder = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
      rawPayload: {
        groupId: "not-uuid",
        debtorId: 42,
        channel: "CARRIER_PIGEON",
        amountCents: 0,
      },
      previewFields: [],
    });
    expect(badReminder.ok).toBe(false);
    if (
      !badReminder.ok &&
      badReminder.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badReminder.issues).toEqual([
        "groupId: Invalid UUID",
        "debtorId: Invalid UUID",
        "channel: Invalid enum value",
        "amountCents: Must be at least 1",
      ]);
    }
  });

  it("validates CREATE_EXPENSE, UPDATE_EXPENSE, ADD_EXPENSE_ADJUSTMENT including dates, optional fields, and splitBreakdown", () => {
    const minimalCreate = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        description: "A",
        category: "Food",
        amountCents: 100,
        expenseDate: "2026-01-01",
      },
      previewFields: [],
    });
    expect(minimalCreate.ok).toBe(true);

    const dec31Create = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        description: "NYE",
        category: "Food",
        amountCents: 100,
        expenseDate: "2026-12-31",
      },
      previewFields: [],
    });
    expect(dec31Create.ok).toBe(true);

    for (const badDate of [
      "2026-00-15",
      "2026-13-15",
      "2026-01-00",
      "2026-01-32",
    ]) {
      const res = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        rawPayload: {
          groupId: UUID_1,
          description: "Bad date",
          category: "Food",
          amountCents: 100,
          expenseDate: badDate,
        },
        previewFields: [],
      });
      expect(res.ok).toBe(false);
      if (
        !res.ok &&
        res.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
      ) {
        expect(res.issues).toContain("expenseDate: Invalid calendar date");
      }
    }

    const validCreate = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        paidBy: UUID_2,
        description: "  Groceries  ",
        category: "  Food ",
        amountCents: 1000,
        expenseDate: "2024-02-29",
        splitMethod: SPLIT_METHOD.PERCENTAGE,
        splitBreakdown: [
          { userId: UUID_2, shareCents: 600, percentage: 0, shares: 0 },
          { userId: UUID_3, shareCents: 400, percentage: 100, shares: 2 },
        ],
        receiptUrl: null,
      },
      previewFields: [],
    });
    expect(validCreate.ok).toBe(true);
    if (validCreate.ok) {
      const body = JSON.parse(validCreate.proposal.payloadJson);
      expect(body.description).toBe("Groceries");
      expect(body.category).toBe("Food");
      expect(body.expenseDate).toBe("2024-02-29");
      expect(body.receiptUrl).toBeNull();
      expect(body.splitBreakdown).toEqual([
        { userId: UUID_2, shareCents: 600, percentage: 0, shares: 0 },
        { userId: UUID_3, shareCents: 400, percentage: 100, shares: 2 },
      ]);
    }

    const invalidCreate = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        description: "   ",
        category: 123,
        amountCents: 12.5,
        expenseDate: "2026-02-30",
        splitBreakdown: [
          "bad-entry",
          {
            userId: "bad-uuid",
            shareCents: 1.5,
            percentage: 101,
            shares: -1,
          },
          {
            userId: UUID_2,
            shareCents: 100,
            percentage: -0.1,
            shares: Number.POSITIVE_INFINITY,
          },
        ],
      },
      previewFields: [],
    });
    expect(invalidCreate.ok).toBe(false);
    if (
      !invalidCreate.ok &&
      invalidCreate.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(invalidCreate.issues).toContain(
        "description: Must be at least 1 characters",
      );
      expect(invalidCreate.issues).toContain("category: Expected string");
      expect(invalidCreate.issues).toContain("amountCents: Expected integer");
      expect(invalidCreate.issues).toContain(
        "expenseDate: Invalid calendar date",
      );
      expect(invalidCreate.issues).toContain(
        "splitBreakdown.0: Expected object",
      );
      expect(invalidCreate.issues).toContain(
        "splitBreakdown.1.userId: Invalid UUID",
      );
      expect(invalidCreate.issues).toContain(
        "splitBreakdown.1.shareCents: Expected integer",
      );
      expect(invalidCreate.issues).toContain(
        "splitBreakdown.1.percentage: Must be between 0 and 100",
      );
      expect(invalidCreate.issues).toContain(
        "splitBreakdown.1.shares: Must be non-negative",
      );
      expect(invalidCreate.issues).toContain(
        "splitBreakdown.2.percentage: Must be between 0 and 100",
      );
      expect(invalidCreate.issues).toContain(
        "splitBreakdown.2.shares: Must be non-negative",
      );
    }

    const badUpdateFields = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        expenseId: UUID_2,
        paidBy: "bad-uuid",
        description: "",
        category: 123,
        amountCents: 0,
        expenseDate: "not-iso",
        splitMethod: "BAD",
        splitBreakdown: "not-array",
        receiptUrl: 123,
      },
      previewFields: [],
    });
    expect(badUpdateFields.ok).toBe(false);
    if (
      !badUpdateFields.ok &&
      badUpdateFields.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badUpdateFields.issues).toEqual([
        "paidBy: Invalid UUID",
        "description: Must be at least 1 characters",
        "category: Expected string",
        "amountCents: Must be at least 1",
        "expenseDate: Invalid calendar date",
        "splitMethod: Invalid enum value",
        "splitBreakdown: Expected array",
        "receiptUrl: Expected string",
      ]);
    }

    const validUpdate = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        expenseId: UUID_2,
        description: "Updated",
        amountCents: 250,
      },
      previewFields: [],
    });
    expect(validUpdate.ok).toBe(true);

    const zeroDelta = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
      rawPayload: {
        groupId: UUID_1,
        expenseId: UUID_2,
        reason: "",
        deltaCents: 0,
      },
      previewFields: [],
    });
    expect(zeroDelta.ok).toBe(false);
    if (
      !zeroDelta.ok &&
      zeroDelta.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(zeroDelta.issues).toEqual([
        "reason: Must be at least 1 characters",
        "deltaCents: Must be non-zero",
      ]);
    }

    const validAdj = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
      rawPayload: {
        groupId: UUID_1,
        expenseId: UUID_2,
        reason: "Tax refund",
        deltaCents: -50,
      },
      previewFields: [],
    });
    expect(validAdj.ok).toBe(true);
  });

  it("validates split-groups actions: CREATE_GROUP, UPDATE_GROUP, UPDATE_GROUP_SETTINGS, INVITE_GROUP_MEMBER, CLOSE_BILLING_CYCLE", () => {
    const boundaryMinGroup = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
      rawPayload: {
        name: "a",
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "USD",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      },
      previewFields: [],
    });
    expect(boundaryMinGroup.ok).toBe(true);

    const boundaryMaxGroup = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
      rawPayload: {
        name: "a".repeat(120),
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "USD",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      },
      previewFields: [],
    });
    expect(boundaryMaxGroup.ok).toBe(true);

    const validGroup = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
      rawPayload: {
        name: "  Home  ",
        category: GROUP_CATEGORY.HOME,
        groupType: GROUP_TYPE.RESIDENTIAL,
        baseCurrency: " usd ",
        splitMode: SPLIT_MODE.EQUAL,
        operationalBudgetCents: 0,
        billingCycleAnchorDay: 28,
      },
      previewFields: [],
    });
    expect(validGroup.ok).toBe(true);
    if (validGroup.ok) {
      const body = JSON.parse(validGroup.proposal.payloadJson);
      expect(body.baseCurrency).toBe("USD");
      expect(body.operationalBudgetCents).toBe(0);
    }

    const invalidGroup = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
      rawPayload: {
        name: "x".repeat(121),
        baseCurrency: "US",
        billingCycleAnchorDay: 29,
      },
      previewFields: [],
    });
    expect(invalidGroup.ok).toBe(false);
    if (
      !invalidGroup.ok &&
      invalidGroup.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(invalidGroup.issues).toContain(
        "name: Must be at most 120 characters",
      );
      expect(invalidGroup.issues).toContain("category: Required");
      expect(invalidGroup.issues).toContain(
        "baseCurrency: Currency must be a 3-letter ISO code",
      );
      expect(invalidGroup.issues).toContain("splitMode: Required");
      expect(invalidGroup.issues).toContain(
        "billingCycleAnchorDay: Must be at most 28",
      );
    }

    const updateGroup = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
      rawPayload: {
        groupId: UUID_1,
        name: "Renamed",
        baseCurrency: "eur",
        cycleResetDay: 1,
      },
      previewFields: [],
    });
    expect(updateGroup.ok).toBe(true);

    const badUpdateGroup = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
      rawPayload: {
        groupId: UUID_1,
        name: "",
        category: "BAD",
        groupType: "BAD",
        baseCurrency: "X",
        splitMode: "BAD",
        operationalBudgetCents: -1,
        cycleResetDay: 29,
      },
      previewFields: [],
    });
    expect(badUpdateGroup.ok).toBe(false);
    if (
      !badUpdateGroup.ok &&
      badUpdateGroup.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badUpdateGroup.issues).toEqual([
        "name: Must be at least 1 characters",
        "category: Invalid enum value",
        "baseCurrency: Currency must be a 3-letter ISO code",
        "splitMode: Invalid enum value",
        "cycleResetDay: Must be at most 28",
      ]);
    }

    const groupSettings = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
      rawPayload: {
        groupId: UUID_1,
        autoSettleOnReset: true,
        allowAnyMemberAddExpense: false,
        requireReceiptOver100: true,
        sendCycleCloseReminders: false,
        defaultSettlementHandleId: UUID_2,
      },
      previewFields: [],
    });
    expect(groupSettings.ok).toBe(true);

    const badGroupSettings = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
      rawPayload: {
        groupId: UUID_1,
        autoSettleOnReset: "yes",
        allowAnyMemberAddExpense: "no",
        requireReceiptOver100: 1,
        sendCycleCloseReminders: "no",
        defaultSettlementHandleId: "bad-uuid",
      },
      previewFields: [],
    });
    expect(badGroupSettings.ok).toBe(false);
    if (
      !badGroupSettings.ok &&
      badGroupSettings.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badGroupSettings.issues).toEqual([
        "autoSettleOnReset: Expected boolean",
        "allowAnyMemberAddExpense: Expected boolean",
        "requireReceiptOver100: Expected boolean",
        "sendCycleCloseReminders: Expected boolean",
        "defaultSettlementHandleId: Invalid UUID",
      ]);
    }

    const validInvite = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
      rawPayload: { groupId: UUID_1, email: "alice@example.com" },
      previewFields: [],
    });
    expect(validInvite.ok).toBe(true);

    const badInvite = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
      rawPayload: { groupId: UUID_1, email: "not-an-email" },
      previewFields: [],
    });
    expect(badInvite.ok).toBe(false);
    if (
      !badInvite.ok &&
      badInvite.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badInvite.issues).toContain("email: Invalid email");
    }

    const validClose = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
      rawPayload: { groupId: UUID_1, cycleSlug: "2026-12" },
      previewFields: [],
    });
    expect(validClose.ok).toBe(true);

    const badClose = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
      rawPayload: { groupId: UUID_1, cycleSlug: "2026-13" },
      previewFields: [],
    });
    expect(badClose.ok).toBe(false);
    if (
      !badClose.ok &&
      badClose.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badClose.issues).toContain("cycleSlug: Invalid format");
    }
  });

  it("validates settings actions and previewFields constraints", () => {
    const emptyNotif = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      rawPayload: { notificationPrefs: {} },
      previewFields: [],
    });
    expect(emptyNotif.ok).toBe(true);

    const validUserSettings = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      rawPayload: {
        autoIncludeInExpenses: true,
        notificationPrefs: {
          newExpenseAdded: true,
          settlementRecorded: false,
          cycleCloseReminder: true,
          monthlySummaryDigest: false,
          smsNudgesOptIn: true,
          autoSettlementReminders: false,
          defaultSplitMethod: SPLIT_METHOD.EQUAL,
        },
      },
      previewFields: [],
    });
    expect(validUserSettings.ok).toBe(true);

    const badNotifObj = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      rawPayload: { notificationPrefs: "invalid" },
      previewFields: [],
    });
    expect(badNotifObj.ok).toBe(false);
    if (
      !badNotifObj.ok &&
      badNotifObj.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badNotifObj.issues).toEqual([
        "notificationPrefs: Expected object",
      ]);
    }

    const badNotifField = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      rawPayload: {
        notificationPrefs: {
          newExpenseAdded: "nope",
          defaultSplitMethod: "BAD",
        },
      },
      previewFields: [],
    });
    expect(badNotifField.ok).toBe(false);
    if (
      !badNotifField.ok &&
      badNotifField.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badNotifField.issues).toEqual([
        "notificationPrefs.newExpenseAdded: Expected boolean",
        "notificationPrefs.defaultSplitMethod: Invalid enum value",
      ]);
    }

    const addHandle = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
      rawPayload: {
        provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
        handle: "@alice",
        displayNote: null,
        isDefault: true,
      },
      previewFields: [],
    });
    expect(addHandle.ok).toBe(true);

    const updateHandle = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
      rawPayload: {
        handleId: UUID_1,
        provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
        handle: "alice@bank.com",
        displayNote: "Primary",
        isDefault: false,
      },
      previewFields: [],
    });
    expect(updateHandle.ok).toBe(true);

    const badUpdateHandle = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
      rawPayload: {
        handleId: UUID_1,
        provider: "BAD",
        handle: "",
        displayNote: 123,
        isDefault: "yes",
      },
      previewFields: [],
    });
    expect(badUpdateHandle.ok).toBe(false);
    if (
      !badUpdateHandle.ok &&
      badUpdateHandle.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badUpdateHandle.issues).toEqual([
        "provider: Invalid enum value",
        "handle: Must be at least 1 characters",
        "displayNote: Expected string",
        "isDefault: Expected boolean",
      ]);
    }

    const setDefault = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
      rawPayload: { handleId: UUID_1 },
      previewFields: [
        { label: "A", value: "B" },
        { label: "a".repeat(80), value: "b".repeat(200) },
        ...Array.from({ length: 10 }, (_, i) => ({
          label: `L${i}`,
          value: `V${i}`,
        })),
      ],
    });
    expect(setDefault.ok).toBe(true);

    const tooManyFields = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
      rawPayload: { handleId: UUID_1 },
      previewFields: Array.from({ length: 13 }, (_, i) => ({
        label: `L${i}`,
        value: `V${i}`,
      })),
    });
    expect(tooManyFields).toEqual({
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
      issues: ["previewFields: Must be an array of at most 12 items"],
    });

    const badPreviewFields = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
      rawPayload: { handleId: UUID_1 },
      previewFields: [
        "not-obj" as unknown as { label: string; value: string },
        { label: "A", value: "B", extra: "C" } as unknown as {
          label: string;
          value: string;
        },
        { label: "", value: "x".repeat(201) },
        { label: "x".repeat(81), value: "" },
        { label: 123, value: 456 } as unknown as {
          label: string;
          value: string;
        },
      ],
    });
    expect(badPreviewFields.ok).toBe(false);
    if (
      !badPreviewFields.ok &&
      badPreviewFields.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badPreviewFields.issues).toEqual([
        "0: Expected object",
        "1: Unrecognized keys in preview field",
        "2.label: Must be 1-80 characters",
        "2.value: Must be 1-200 characters",
        "3.label: Must be 1-80 characters",
        "3.value: Must be 1-200 characters",
        "4.label: Must be 1-80 characters",
        "4.value: Must be 1-200 characters",
      ]);
    }
  });

  it("normalizes trimmed/uppercased/nullable optional fields and preserves splitBreakdown optional properties", () => {
    const withHandleId = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
      rawPayload: {
        groupId: UUID_1,
        payerId: UUID_2,
        recipientId: UUID_3,
        amountCents: 250,
        settlementHandleId: UUID_3,
      },
      previewFields: [],
    });
    expect(withHandleId.ok).toBe(true);
    if (withHandleId.ok) {
      expect(
        JSON.parse(withHandleId.proposal.payloadJson).settlementHandleId,
      ).toBe(UUID_3);
    }

    const nullNonNullableUuid = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        paidBy: null,
        description: "Test",
        category: "Food",
        amountCents: 100,
      },
      previewFields: [],
    });
    expect(nullNonNullableUuid.ok).toBe(false);
    if (
      !nullNonNullableUuid.ok &&
      nullNonNullableUuid.reason ===
        HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(nullNonNullableUuid.issues).toContain("paidBy: Invalid UUID");
    }

    const createWithMinimalBreakdown = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        paidBy: UUID_2,
        description: "Lunch",
        category: "Food",
        amountCents: 1000,
        splitMethod: SPLIT_METHOD.EQUAL,
        splitBreakdown: [{ userId: UUID_2, shareCents: 1000 }],
      },
      previewFields: [],
    });
    expect(createWithMinimalBreakdown.ok).toBe(true);
    if (createWithMinimalBreakdown.ok) {
      const body = JSON.parse(createWithMinimalBreakdown.proposal.payloadJson);
      expect(body.paidBy).toBe(UUID_2);
      expect(body.splitMethod).toBe(SPLIT_METHOD.EQUAL);
      expect(body.splitBreakdown).toEqual([
        { userId: UUID_2, shareCents: 1000 },
      ]);
    }

    const updateNormalized = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        expenseId: UUID_2,
        description: "  Updated  ",
        category: "  Travel  ",
        receiptUrl: null,
      },
      previewFields: [],
    });
    expect(updateNormalized.ok).toBe(true);
    if (updateNormalized.ok) {
      const body = JSON.parse(updateNormalized.proposal.payloadJson);
      expect(body.description).toBe("Updated");
      expect(body.category).toBe("Travel");
      expect(body.receiptUrl).toBeNull();
    }

    const adjFull = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
      rawPayload: {
        groupId: UUID_1,
        expenseId: UUID_2,
        paidBy: UUID_3,
        reason: "  Refund  ",
        deltaCents: -100,
        splitMethod: SPLIT_METHOD.EXACT,
        splitBreakdown: [{ userId: UUID_2, shareCents: -100 }],
      },
      previewFields: [],
    });
    expect(adjFull.ok).toBe(true);
    if (adjFull.ok) {
      const body = JSON.parse(adjFull.proposal.payloadJson);
      expect(body.paidBy).toBe(UUID_3);
      expect(body.reason).toBe("Refund");
      expect(body.splitMethod).toBe(SPLIT_METHOD.EXACT);
      expect(body.splitBreakdown).toEqual([
        { userId: UUID_2, shareCents: -100 },
      ]);
    }

    const createGroupNormalized = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
      rawPayload: {
        name: "  Home  ",
        category: GROUP_CATEGORY.HOME,
        groupType: GROUP_TYPE.RESIDENTIAL,
        baseCurrency: " usd ",
        splitMode: SPLIT_MODE.EQUAL,
        operationalBudgetCents: null,
        billingCycleAnchorDay: 1,
      },
      previewFields: [],
    });
    expect(createGroupNormalized.ok).toBe(true);
    if (createGroupNormalized.ok) {
      const body = JSON.parse(createGroupNormalized.proposal.payloadJson);
      expect(body.name).toBe("Home");
      expect(body.groupType).toBe(GROUP_TYPE.RESIDENTIAL);
      expect(body.operationalBudgetCents).toBeNull();
    }

    const updateGroupNormalized = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
      rawPayload: {
        groupId: UUID_1,
        name: "  Renamed  ",
        baseCurrency: " eur ",
      },
      previewFields: [],
    });
    expect(updateGroupNormalized.ok).toBe(true);
    if (updateGroupNormalized.ok) {
      const body = JSON.parse(updateGroupNormalized.proposal.payloadJson);
      expect(body.name).toBe("Renamed");
      expect(body.baseCurrency).toBe("EUR");
    }

    const inviteTrimmed = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
      rawPayload: { groupId: UUID_1, email: "  alice@example.com  " },
      previewFields: [],
    });
    expect(inviteTrimmed.ok).toBe(true);
    if (inviteTrimmed.ok) {
      expect(JSON.parse(inviteTrimmed.proposal.payloadJson).email).toBe(
        "alice@example.com",
      );
    }

    const badAutoInclude = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      rawPayload: { autoIncludeInExpenses: "yes" },
      previewFields: [],
    });
    expect(badAutoInclude.ok).toBe(false);
    if (
      !badAutoInclude.ok &&
      badAutoInclude.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(badAutoInclude.issues).toEqual([
        "autoIncludeInExpenses: Expected boolean",
      ]);
    }

    const addHandleNormalized = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
      rawPayload: {
        provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
        handle: "  @alice  ",
        displayNote: "  Main  ",
        isDefault: true,
      },
      previewFields: [],
    });
    expect(addHandleNormalized.ok).toBe(true);
    if (addHandleNormalized.ok) {
      const body = JSON.parse(addHandleNormalized.proposal.payloadJson);
      expect(body.handle).toBe("@alice");
      expect(body.displayNote).toBe("Main");
      expect(body.isDefault).toBe(true);
    }

    const updateHandleNormalized = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
      rawPayload: {
        handleId: UUID_1,
        handle: "  alice@bank.com  ",
        displayNote: "  Primary  ",
      },
      previewFields: [],
    });
    expect(updateHandleNormalized.ok).toBe(true);
    if (updateHandleNormalized.ok) {
      const body = JSON.parse(updateHandleNormalized.proposal.payloadJson);
      expect(body.handle).toBe("alice@bank.com");
      expect(body.displayNote).toBe("Primary");
    }

    const updateHandleNullNote = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
      rawPayload: {
        handleId: UUID_1,
        displayNote: null,
      },
      previewFields: [],
    });
    expect(updateHandleNullNote.ok).toBe(true);
    if (updateHandleNullNote.ok) {
      expect(
        JSON.parse(updateHandleNullNote.proposal.payloadJson).displayNote,
      ).toBeNull();
    }
  });

  it("hydrates UPDATE_EXPENSE IDs from inspected row context and rejects UPDATE_EXPENSE with no editable fields", () => {
    const hydratedUpdate = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      rawPayload: {
        amountCents: 2500,
      },
      previewFields: [{ label: "Amount", value: "$25.00" }],
      inspectedExpenseId: UUID_2,
      inspectedGroupId: UUID_1,
    });
    expect(hydratedUpdate.ok).toBe(true);
    if (hydratedUpdate.ok) {
      expect(hydratedUpdate.proposal.targetEndpoint).toBe(
        `/api/expenses/${UUID_2}`,
      );
      expect(JSON.parse(hydratedUpdate.proposal.payloadJson)).toEqual({
        groupId: UUID_1,
        amountCents: 2500,
      });
    }

    const noEditableFields = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      rawPayload: {
        groupId: UUID_1,
        expenseId: UUID_2,
      },
      previewFields: [],
    });
    expect(noEditableFields.ok).toBe(false);
    if (
      !noEditableFields.ok &&
      noEditableFields.reason === HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD
    ) {
      expect(noEditableFields.issues).toEqual([
        "At least one expense field to update is required",
      ]);
    }
  });
});
