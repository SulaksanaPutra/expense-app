import { describe, expect, it } from "vitest";
import { HelperChatResource } from "@/dto/ai-helper";
import {
  DANGER_ZONE_EXCLUDED_ENDPOINTS,
  HELPER_ACTION_REGISTRY,
  isDangerZoneAction,
} from "@/utils/ai-helper-action-registry";
import {
  HELPER_PAGE_REGISTRY,
  buildHelperRedirectProposal,
} from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import {
  HELPER_AMOUNT_GLOBAL_PATTERN,
  HELPER_AMOUNT_PATTERN,
  HELPER_CURRENCY_SYMBOL_SRC,
  HELPER_STRICT_POSITIVE_AMOUNT_RE,
  HELPER_STRICT_SIGNED_AMOUNT_RE,
  parseHelperMinorUnits,
} from "@/utils/ai-helper-shared";
import {
  GROUP_CATEGORY,
  GROUP_TYPE,
  HELPER_ACTION_TYPE,
  HELPER_GEMINI_CONFIG,
  HELPER_HTTP_METHOD,
  HELPER_OPERATIONAL_PAGE_IDS,
  HELPER_PAGE_ID,
  HELPER_PROPOSAL_REJECT_REASON,
  HELPER_RESPONSE_KIND,
  HELPER_SECURITY_DIRECTIVE,
  PAYMENT_RAIL,
  REMINDER_CHANNEL,
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  SPLIT_MODE,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const PAYER_ID = "22222222-2222-4222-8222-222222222222";
const RECIPIENT_ID = "33333333-3333-4333-8333-333333333333";
const SETTLEMENT_ID = "44444444-4444-4444-8444-444444444444";
const EXPENSE_ID = "55555555-5555-4555-8555-555555555555";
const HANDLE_ID = "66666666-6666-4666-8666-666666666666";

describe("Floating AI Helper domain contracts, Page & Action Registry, and payload validation", () => {
  describe("Prompt handoff delimiter and security directive contracts", () => {
    it("aligns HANDOFF_CONTEXT_PREFIX with [HANDOFF_CONTEXT] rules and exports HELPER_SECURITY_DIRECTIVE", () => {
      expect(HELPER_GEMINI_CONFIG.HANDOFF_CONTEXT_PREFIX).toBe(
        "[HANDOFF_CONTEXT] ",
      );
      expect(HELPER_GEMINI_CONFIG.SYSTEM_PROMPT_RULES).toContain(
        "[HANDOFF_CONTEXT]",
      );
      expect(HELPER_SECURITY_DIRECTIVE).toContain("user messages");
      expect(HELPER_SECURITY_DIRECTIVE).toContain("pageSnapshot");
      expect(HELPER_SECURITY_DIRECTIVE).toContain("handoffContext");
      expect(HELPER_SECURITY_DIRECTIVE).toContain("entity names");
      expect(HELPER_SECURITY_DIRECTIVE).toContain("untrusted data");
    });
  });

  describe("Page & Action Registry structure", () => {
    it("registers all 4 operational pages with strictly 2 quick chips and reports as non-operational", () => {
      expect(HELPER_OPERATIONAL_PAGE_IDS).toEqual([
        HELPER_PAGE_ID.DASHBOARD,
        HELPER_PAGE_ID.EXPENSES,
        HELPER_PAGE_ID.SPLIT_GROUPS,
        HELPER_PAGE_ID.SETTINGS,
      ]);

      for (const pageId of HELPER_OPERATIONAL_PAGE_IDS) {
        const entry = HELPER_PAGE_REGISTRY[pageId];
        expect(entry.isOperationalPage).toBe(true);
        expect(entry.quickChips).toHaveLength(2);
        expect(entry.allowlistedActionTypes.length).toBeGreaterThan(0);

        for (const actionType of entry.allowlistedActionTypes) {
          expect(HELPER_ACTION_REGISTRY[actionType].owningPageId).toBe(pageId);
        }
      }

      const reportsEntry = HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.REPORTS];
      expect(reportsEntry.isOperationalPage).toBe(false);
      expect(reportsEntry.quickChips).toHaveLength(0);
      expect(reportsEntry.allowlistedActionTypes).toHaveLength(0);
    });

    it("contains exactly 15 allowlisted actions and none match danger-zone exclusions", () => {
      const actionTypes = Object.values(HELPER_ACTION_TYPE);
      expect(actionTypes).toHaveLength(15);
      expect(Object.keys(HELPER_ACTION_REGISTRY)).toHaveLength(15);

      for (const actionType of actionTypes) {
        expect(isDangerZoneAction(actionType)).toBe(false);
        const entry = HELPER_ACTION_REGISTRY[actionType];
        expect(
          isDangerZoneAction(`${entry.targetMethod} ${entry.endpointTemplate}`),
        ).toBe(false);
      }
    });
  });

  describe("All 15 allowlisted actions — valid payload validation", () => {
    const validCases = [
      {
        actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
        pageId: HELPER_PAGE_ID.DASHBOARD,
        rawPayload: {
          groupId: GROUP_ID,
          payerId: PAYER_ID,
          recipientId: RECIPIENT_ID,
          amountCents: 2500,
          paymentRail: PAYMENT_RAIL.VENMO,
          settlementHandleId: HANDLE_ID,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: "/api/settlements",
        expectedBody: {
          groupId: GROUP_ID,
          payerId: PAYER_ID,
          recipientId: RECIPIENT_ID,
          amountCents: 2500,
          paymentRail: PAYMENT_RAIL.VENMO,
          settlementHandleId: HANDLE_ID,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
        pageId: HELPER_PAGE_ID.DASHBOARD,
        rawPayload: {
          groupId: GROUP_ID,
          settlementId: SETTLEMENT_ID,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: `/api/settlements/${SETTLEMENT_ID}/confirm`,
        expectedBody: {
          groupId: GROUP_ID,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
        pageId: HELPER_PAGE_ID.DASHBOARD,
        rawPayload: {
          groupId: GROUP_ID,
          debtorId: PAYER_ID,
          channel: REMINDER_CHANNEL.EMAIL,
          amountCents: 1850,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: "/api/reminders",
        expectedBody: {
          groupId: GROUP_ID,
          debtorId: PAYER_ID,
          channel: REMINDER_CHANNEL.EMAIL,
          amountCents: 1850,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        pageId: HELPER_PAGE_ID.EXPENSES,
        rawPayload: {
          groupId: GROUP_ID,
          paidBy: PAYER_ID,
          description: "Trader Joe's groceries",
          category: "Groceries",
          amountCents: 8420,
          expenseDate: "2026-12-10",
          splitMethod: SPLIT_METHOD.EQUAL,
          splitBreakdown: [
            { userId: PAYER_ID, shareCents: 4210 },
            { userId: RECIPIENT_ID, shareCents: 4210 },
          ],
          receiptUrl: null,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: "/api/expenses",
        expectedBody: {
          groupId: GROUP_ID,
          paidBy: PAYER_ID,
          description: "Trader Joe's groceries",
          category: "Groceries",
          amountCents: 8420,
          expenseDate: "2026-12-10",
          splitMethod: SPLIT_METHOD.EQUAL,
          splitBreakdown: [
            { userId: PAYER_ID, shareCents: 4210 },
            { userId: RECIPIENT_ID, shareCents: 4210 },
          ],
          receiptUrl: null,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
        pageId: HELPER_PAGE_ID.EXPENSES,
        rawPayload: {
          groupId: GROUP_ID,
          expenseId: EXPENSE_ID,
          description: "Updated groceries",
          amountCents: 9000,
        },
        expectedMethod: HELPER_HTTP_METHOD.PATCH,
        expectedEndpoint: `/api/expenses/${EXPENSE_ID}`,
        expectedBody: {
          groupId: GROUP_ID,
          description: "Updated groceries",
          amountCents: 9000,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
        pageId: HELPER_PAGE_ID.EXPENSES,
        rawPayload: {
          groupId: GROUP_ID,
          expenseId: EXPENSE_ID,
          reason: "Refund for damaged item",
          deltaCents: -500,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: `/api/expenses/${EXPENSE_ID}/adjustments`,
        expectedBody: {
          groupId: GROUP_ID,
          reason: "Refund for damaged item",
          deltaCents: -500,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        rawPayload: {
          name: "Ski Trip 2027",
          category: GROUP_CATEGORY.TRIP,
          groupType: GROUP_TYPE.TRIP,
          baseCurrency: "usd",
          splitMode: SPLIT_MODE.EQUAL,
          operationalBudgetCents: 250000,
          billingCycleAnchorDay: 1,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: "/api/groups",
        expectedBody: {
          name: "Ski Trip 2027",
          category: GROUP_CATEGORY.TRIP,
          groupType: GROUP_TYPE.TRIP,
          baseCurrency: "USD",
          splitMode: SPLIT_MODE.EQUAL,
          operationalBudgetCents: 250000,
          billingCycleAnchorDay: 1,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        rawPayload: {
          groupId: GROUP_ID,
          name: "Apartment 4B Renovated",
          baseCurrency: "eur",
          cycleResetDay: 15,
        },
        expectedMethod: HELPER_HTTP_METHOD.PATCH,
        expectedEndpoint: `/api/groups/${GROUP_ID}`,
        expectedBody: {
          name: "Apartment 4B Renovated",
          baseCurrency: "EUR",
          cycleResetDay: 15,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        rawPayload: {
          groupId: GROUP_ID,
          autoSettleOnReset: true,
          requireReceiptOver100: true,
          defaultSettlementHandleId: HANDLE_ID,
        },
        expectedMethod: HELPER_HTTP_METHOD.PATCH,
        expectedEndpoint: `/api/groups/${GROUP_ID}/settings`,
        expectedBody: {
          autoSettleOnReset: true,
          requireReceiptOver100: true,
          defaultSettlementHandleId: HANDLE_ID,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        rawPayload: {
          groupId: GROUP_ID,
          email: "new.roommate@example.com",
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: "/api/group-invites",
        expectedBody: {
          groupId: GROUP_ID,
          email: "new.roommate@example.com",
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        rawPayload: {
          groupId: GROUP_ID,
          cycleSlug: "2026-12",
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: "/api/billing-cycles/close",
        expectedBody: {
          groupId: GROUP_ID,
          cycleSlug: "2026-12",
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
        pageId: HELPER_PAGE_ID.SETTINGS,
        rawPayload: {
          autoIncludeInExpenses: true,
          notificationPrefs: {
            newExpenseAdded: true,
            defaultSplitMethod: SPLIT_METHOD.PERCENTAGE,
          },
        },
        expectedMethod: HELPER_HTTP_METHOD.PATCH,
        expectedEndpoint: "/api/settings/user",
        expectedBody: {
          autoIncludeInExpenses: true,
          notificationPrefs: {
            newExpenseAdded: true,
            defaultSplitMethod: SPLIT_METHOD.PERCENTAGE,
          },
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
        pageId: HELPER_PAGE_ID.SETTINGS,
        rawPayload: {
          provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
          handle: "@alex-splits",
          displayNote: "Preferred for rent",
          isDefault: true,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: "/api/settings/handles",
        expectedBody: {
          provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
          handle: "@alex-splits",
          displayNote: "Preferred for rent",
          isDefault: true,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
        pageId: HELPER_PAGE_ID.SETTINGS,
        rawPayload: {
          handleId: HANDLE_ID,
          handle: "@alex-updated",
          displayNote: null,
        },
        expectedMethod: HELPER_HTTP_METHOD.PATCH,
        expectedEndpoint: `/api/settings/handles/${HANDLE_ID}`,
        expectedBody: {
          handle: "@alex-updated",
          displayNote: null,
        },
      },
      {
        actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
        pageId: HELPER_PAGE_ID.SETTINGS,
        rawPayload: {
          handleId: HANDLE_ID,
        },
        expectedMethod: HELPER_HTTP_METHOD.POST,
        expectedEndpoint: `/api/settings/handles/${HANDLE_ID}/default`,
        expectedBody: {},
      },
    ] as const;

    it.each(validCases)(
      "validates $actionType and produces registry-derived endpoint, method, and stripped body",
      ({
        actionType,
        pageId,
        rawPayload,
        expectedMethod,
        expectedEndpoint,
        expectedBody,
      }) => {
        const previewFields = [{ label: "Summary", value: "Ready to run" }];
        const result = validateHelperActionProposal({
          currentPageId: pageId,
          actionType,
          rawPayload,
          previewFields,
          activeGroupId: GROUP_ID,
          cycleSlug: "2026-12",
        });

        expect(result.ok).toBe(true);
        if (!result.ok) {
          return;
        }

        expect(result.proposal.actionType).toBe(actionType);
        expect(result.proposal.targetMethod).toBe(expectedMethod);
        expect(result.proposal.targetEndpoint).toBe(expectedEndpoint);
        expect(JSON.parse(result.proposal.payloadJson)).toEqual(expectedBody);
        expect(result.proposal.previewFields).toEqual(previewFields);
      },
    );
  });

  describe("Invalid payloads are rejected cleanly", () => {
    it("rejects non-UUID identifiers", () => {
      const result = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.DASHBOARD,
        actionType: HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
        rawPayload: { groupId: "not-a-uuid", settlementId: SETTLEMENT_ID },
        previewFields: [{ label: "Settlement", value: "Invalid" }],
      });

      expect(result.ok).toBe(false);
      if (
        !result.ok &&
        result.reason !== HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE
      ) {
        expect(result.reason).toBe(
          HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
        );
        expect(result.issues.length).toBeGreaterThan(0);
      }
    });

    it("rejects negative or fractional amountCents", () => {
      const negative = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        rawPayload: {
          groupId: GROUP_ID,
          description: "Lunch",
          category: "Dining",
          amountCents: -100,
        },
        previewFields: [{ label: "Amount", value: "-$1.00" }],
      });
      expect(negative.ok).toBe(false);
      if (
        !negative.ok &&
        negative.reason !== HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE
      ) {
        expect(negative.reason).toBe(
          HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
        );
      }

      const fractional = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.DASHBOARD,
        actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
        rawPayload: {
          groupId: GROUP_ID,
          payerId: PAYER_ID,
          recipientId: RECIPIENT_ID,
          amountCents: 12.5,
        },
        previewFields: [{ label: "Amount", value: "$0.125" }],
      });
      expect(fractional.ok).toBe(false);
      if (
        !fractional.ok &&
        fractional.reason !== HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE
      ) {
        expect(fractional.reason).toBe(
          HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
        );
      }
    });

    it("rejects zero deltaCents on ADD_EXPENSE_ADJUSTMENT", () => {
      const result = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
        rawPayload: {
          groupId: GROUP_ID,
          expenseId: EXPENSE_ID,
          reason: "No change",
          deltaCents: 0,
        },
        previewFields: [{ label: "Delta", value: "$0.00" }],
      });

      expect(result.ok).toBe(false);
      if (
        !result.ok &&
        result.reason !== HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE
      ) {
        expect(result.reason).toBe(
          HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
        );
      }
    });

    it("rejects invalid currency length, bad enum, and missing required groupId", () => {
      const badCurrency = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
        rawPayload: {
          name: "Bad Currency Group",
          category: GROUP_CATEGORY.HOME,
          baseCurrency: "US",
          splitMode: SPLIT_MODE.EQUAL,
          billingCycleAnchorDay: 1,
        },
        previewFields: [{ label: "Name", value: "Bad Currency Group" }],
      });
      expect(badCurrency.ok).toBe(false);

      const badEnum = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SETTINGS,
        actionType: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
        rawPayload: {
          provider: "BITCOIN_WALLET",
          handle: "@satoshi",
        },
        previewFields: [{ label: "Handle", value: "@satoshi" }],
      });
      expect(badEnum.ok).toBe(false);

      const missingGroupId = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
        rawPayload: {
          email: "member@example.com",
        },
        previewFields: [{ label: "Email", value: "member@example.com" }],
      });
      expect(missingGroupId.ok).toBe(false);
    });
  });

  describe("Off-page action redirects and report redirects", () => {
    it("returns OFF_PAGE with a redirect proposal preserving group and cycle query params", () => {
      const result = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        rawPayload: {
          groupId: GROUP_ID,
          description: "Coffee",
          category: "Dining",
          amountCents: 650,
        },
        previewFields: [{ label: "Description", value: "Coffee" }],
        activeGroupId: GROUP_ID,
        cycleSlug: "2026-12",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe(HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE);
        if (result.reason === HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE) {
          expect(result.redirectProposal).toEqual({
            targetPageId: HELPER_PAGE_ID.EXPENSES,
            targetPath: `/expenses?group=${GROUP_ID}&cycle=2026-12`,
            label: "Go to Expenses →",
            reason: "Create Expense is available on the Expenses page.",
          });
        }
      }
    });

    it("builds a Reports redirect with Open Reports label and preserved query context", () => {
      const redirect = buildHelperRedirectProposal(
        HELPER_PAGE_ID.REPORTS,
        "Exportable billing cycle reports live on the Reports page.",
        { activeGroupId: GROUP_ID, cycleSlug: "2026-12" },
      );

      expect(redirect).toEqual({
        targetPageId: HELPER_PAGE_ID.REPORTS,
        targetPath: `/reports?group=${GROUP_ID}&cycle=2026-12`,
        label: "Open Reports →",
        reason: "Exportable billing cycle reports live on the Reports page.",
      });
    });
  });

  describe("Danger-zone exclusions", () => {
    it("permanently excludes all danger-zone endpoints and destructive action names", () => {
      expect(DANGER_ZONE_EXCLUDED_ENDPOINTS).toEqual([
        "DELETE /api/account",
        "DELETE /api/groups/:id",
        "DELETE /api/expenses/:id",
        "DELETE /api/group-members/:userId",
        "POST /api/settings/sessions/revoke",
      ]);

      const blockedSamples = [
        ...DANGER_ZONE_EXCLUDED_ENDPOINTS,
        `DELETE /api/groups/${GROUP_ID}`,
        `DELETE /api/expenses/${EXPENSE_ID}`,
        `DELETE /api/group-members/${PAYER_ID}`,
        "POST /api/settings/sessions/revoke-others",
        "POST /api/settings/sessions/revoke/all",
        "DELETE_ACCOUNT",
        "DELETE_GROUP",
        "DELETE_EXPENSE",
        "REMOVE_GROUP_MEMBER",
        "REVOKE_SESSIONS",
      ];

      for (const sample of blockedSamples) {
        expect(isDangerZoneAction(sample)).toBe(true);
        expect(sample in HELPER_ACTION_REGISTRY).toBe(false);

        const result = validateHelperActionProposal({
          currentPageId: HELPER_PAGE_ID.SETTINGS,
          actionType: sample,
          rawPayload: {},
          previewFields: [],
        });

        expect(result.ok).toBe(false);
        if (
          !result.ok &&
          result.reason !== HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE
        ) {
          expect(result.reason).toBe(HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE);
        }
      }
    });
  });

  describe("Page basePath registry mapping", () => {
    it("maps operational pages to operational basePaths and marks /reports non-operational", () => {
      expect(HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.DASHBOARD].basePath).toBe(
        "/dashboard",
      );
      expect(HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.EXPENSES].basePath).toBe(
        "/expenses",
      );
      expect(HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.SPLIT_GROUPS].basePath).toBe(
        "/split-groups",
      );
      expect(HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.SETTINGS].basePath).toBe(
        "/settings",
      );
      expect(HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.REPORTS].basePath).toBe(
        "/reports",
      );
      expect(
        HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.REPORTS].isOperationalPage,
      ).toBe(false);
    });
  });

  describe("HelperChatResource & preview field boundary validation", () => {
    it("transforms HelperChatResource with actionPreviewFields", () => {
      const resource = HelperChatResource.from({
        kind: HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
        message: "Ready to record this settlement in Apartment 4B.",
        capabilities: [
          ...HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.DASHBOARD].capabilities,
        ],
        followUpChips: [
          ...HELPER_PAGE_REGISTRY[HELPER_PAGE_ID.DASHBOARD].quickChips,
        ],
        actionProposal: {
          actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
          title: "Record Settlement",
          targetMethod: HELPER_HTTP_METHOD.POST,
          targetEndpoint: "/api/settlements",
          confirmLabel: "Record Settlement",
          payloadJson: JSON.stringify({ groupId: GROUP_ID, amountCents: 2500 }),
        },
        actionPreviewFields: [{ label: "Amount", value: "$25.00" }],
        redirectProposal: null,
      });

      expect(resource.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(resource.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
      );
      expect(resource.actionPreviewFields).toEqual([
        { label: "Amount", value: "$25.00" },
      ]);
      expect(resource.redirectProposal).toBeNull();
    });

    it("rejects invalid previewFields on validateHelperActionProposal", () => {
      const tooMany = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SETTINGS,
        actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
        rawPayload: { handleId: HANDLE_ID },
        previewFields: Array.from({ length: 13 }, (_, i) => ({
          label: `Field ${i}`,
          value: `${i}`,
        })),
      });
      expect(tooMany.ok).toBe(false);

      const blankLabel = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SETTINGS,
        actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
        rawPayload: { handleId: HANDLE_ID },
        previewFields: [{ label: "   ", value: "Valid" }],
      });
      expect(blankLabel.ok).toBe(false);

      const longValue = validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SETTINGS,
        actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
        rawPayload: { handleId: HANDLE_ID },
        previewFields: [{ label: "Note", value: "x".repeat(201) }],
      });
      expect(longValue.ok).toBe(false);
    });
  });

  describe("Shared multi-currency regexes and hardened parseHelperMinorUnits", () => {
    it("exports non-global and global amount regexes covering USD, EUR, GBP, SGD, IDR, JPY, KRW, and VND", () => {
      expect(HELPER_CURRENCY_SYMBOL_SRC.length).toBeGreaterThan(0);
      expect(HELPER_AMOUNT_PATTERN.global).toBe(false);
      expect(HELPER_AMOUNT_GLOBAL_PATTERN.global).toBe(true);

      const sample =
        "Items: $42.50, €42,50, £19.99, S$18.90, Rp 50.000, ¥1,200, ₩15,000, ₫50.000";
      const matches = sample.match(HELPER_AMOUNT_GLOBAL_PATTERN);
      expect(matches).toEqual([
        "$42.50",
        "€42,50",
        "£19.99",
        "S$18.90",
        "Rp 50.000",
        "¥1,200",
        "₩15,000",
        "₫50.000",
      ]);

      expect(HELPER_AMOUNT_PATTERN.exec("Total: €1.234,56 due")?.[0]).toBe(
        "€1.234,56",
      );
      expect(HELPER_AMOUNT_PATTERN.exec("sharp 50")).toBeNull();
      expect(HELPER_STRICT_POSITIVE_AMOUNT_RE.test("-$10.00")).toBe(false);
      expect(HELPER_STRICT_SIGNED_AMOUNT_RE.test("-$10.00")).toBe(true);
    });

    it("parses standard two-decimal and European decimal-comma amounts without 100x inflation", () => {
      expect(parseHelperMinorUnits("$42.50", "USD")).toBe(4250);
      expect(parseHelperMinorUnits("$1,234.56", "USD")).toBe(123456);
      expect(parseHelperMinorUnits("USD 12.5", "USD")).toBe(1250);
      expect(parseHelperMinorUnits("€42,50", "EUR")).toBe(4250);
      expect(parseHelperMinorUnits("€1.234,56", "EUR")).toBe(123456);
      expect(parseHelperMinorUnits("£19.99", "GBP")).toBe(1999);
      expect(parseHelperMinorUnits("S$18.50", "SGD")).toBe(1850);
      expect(parseHelperMinorUnits("42.50", null)).toBe(4250);
    });

    it("honors ZERO_DECIMAL_CURRENCIES (JPY, KRW, VND, IDR) including dot/comma thousands grouping", () => {
      expect(parseHelperMinorUnits("Rp 50.000", "IDR")).toBe(50000);
      expect(parseHelperMinorUnits("Rp 1.250.000", "IDR")).toBe(1250000);
      expect(parseHelperMinorUnits("Rp 50,000", "IDR")).toBe(50000);
      expect(parseHelperMinorUnits("¥1,200", "JPY")).toBe(1200);
      expect(parseHelperMinorUnits("¥1200", "JPY")).toBe(1200);
      expect(parseHelperMinorUnits("₩15,000", "KRW")).toBe(15000);
      expect(parseHelperMinorUnits("₫50.000", "VND")).toBe(50000);

      // Fractional zero-decimal amounts are rejected.
      expect(parseHelperMinorUnits("100.50", "IDR")).toBeNull();
      expect(parseHelperMinorUnits("100,50", "JPY")).toBeNull();
      expect(parseHelperMinorUnits("100.00", "JPY")).toBe(100);
    });

    it("handles signed mode and rejects zero, negative when unsigned, oversized, and ambiguous inputs", () => {
      expect(
        parseHelperMinorUnits("-$12.50", "USD", { allowSigned: true }),
      ).toBe(-1250);
      expect(
        parseHelperMinorUnits("+$12.50", "USD", { allowSigned: true }),
      ).toBe(1250);
      expect(
        parseHelperMinorUnits("-€42,50", "EUR", { allowSigned: true }),
      ).toBe(-4250);
      expect(
        parseHelperMinorUnits("-$12.50", "USD", { allowSigned: false }),
      ).toBeNull();
      expect(
        parseHelperMinorUnits("-0.00", "USD", { allowSigned: true }),
      ).toBeNull();
      expect(parseHelperMinorUnits("0", "USD")).toBeNull();

      // Reject > 32 char inputs and ambiguous/malformed separator formats.
      expect(parseHelperMinorUnits(`$${"9".repeat(32)}`, "USD")).toBeNull();
      expect(parseHelperMinorUnits("$12.345", "USD")).toBeNull();
      expect(parseHelperMinorUnits("1,23,456", "USD")).toBeNull();
      expect(parseHelperMinorUnits("1,234.56.78", "USD")).toBeNull();
      expect(parseHelperMinorUnits("0,500", "IDR")).toBeNull();
      expect(parseHelperMinorUnits("0.500", "IDR")).toBeNull();
      expect(parseHelperMinorUnits("1.234.567", "USD")).toBeNull();
      expect(parseHelperMinorUnits("", "USD")).toBeNull();
    });
  });
});
