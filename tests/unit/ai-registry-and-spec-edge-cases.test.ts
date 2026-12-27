import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DANGER_ZONE_EXCLUDED_ENDPOINTS,
  HELPER_ACTION_REGISTRY,
  isAllowlistedHelperActionType,
  isDangerZoneAction,
} from "@/utils/ai-helper-action-registry";
import {
  HELPER_PAGE_REGISTRY,
  buildHelperRedirectProposal,
} from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import { AiServiceUnavailableError } from "@/lib/errors";
import {
  deriveReportColumns,
  deriveReportFilters,
  getDatasetDefinition,
  REPORT_DATASET_REGISTRY,
  type ReportSpec,
} from "@/lib/transform/report-dataset-registry";
import { aiReportsService } from "@/services/ai-reports.service";
import {
  AI_CHAT_ROLE,
  AI_CHAT_STATUS,
  AI_REPORT_LIMITS,
  AI_SERVICE_ERROR_REASON,
  AI_TOOL_NAME,
  GROUP_CATEGORY,
  GROUP_TYPE,
  HELPER_ACTION_TYPE,
  HELPER_HTTP_METHOD,
  HELPER_PAGE_ID,
  HELPER_PAGE_PATH,
  HELPER_PROPOSAL_REJECT_REASON,
  PAYMENT_RAIL,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  SPLIT_MODE,
  type HelperActionType,
  type ReportDataset,
  type ReportGroupBy,
  type ReportMetric,
} from "@/types";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const UUID_C = "33333333-3333-4333-8333-333333333333";

function makeBaseReportSpec(overrides?: Partial<ReportSpec>): ReportSpec {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [REPORT_METRIC.SUM_AMOUNT],
    filters: {},
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
  };
}

function stubGeminiResponses(responses: Array<Record<string, unknown>>): void {
  let index = 0;
  globalThis.fetch = (async () => {
    const body = responses[Math.min(index, responses.length - 1)];
    index += 1;
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

function geminiTextBody(text: string | undefined): Record<string, unknown> {
  return {
    candidates: [
      {
        content: {
          role: "model",
          parts: text === undefined ? [] : [{ text }],
        },
      },
    ],
  };
}

function geminiToolCallBody(
  entityType: string,
  query: string,
): Record<string, unknown> {
  return {
    candidates: [
      {
        content: {
          role: "model",
          parts: [
            {
              functionCall: {
                name: AI_TOOL_NAME.RESOLVE_ENTITIES,
                args: { entityType, query },
              },
            },
          ],
        },
      },
    ],
  };
}

describe("AI Helper Registry — Integrity & Danger-Zone Matching", () => {
  it("keeps HELPER_ACTION_REGISTRY and HELPER_PAGE_REGISTRY in strict 1:1 sync", () => {
    const allActionTypes = Object.values(HELPER_ACTION_TYPE);

    expect(Object.keys(HELPER_ACTION_REGISTRY).sort()).toEqual(
      [...allActionTypes].sort(),
    );

    const pageAllowlisted = new Set<HelperActionType>();
    for (const page of Object.values(HELPER_PAGE_REGISTRY)) {
      if (!page.isOperationalPage) {
        expect(page.allowlistedActionTypes).toEqual([]);
        expect(page.quickChips).toEqual([]);
        continue;
      }
      for (const actionType of page.allowlistedActionTypes) {
        expect(pageAllowlisted.has(actionType)).toBe(false);
        pageAllowlisted.add(actionType);
        expect(HELPER_ACTION_REGISTRY[actionType].owningPageId).toBe(
          page.pageId,
        );
      }
    }

    expect(pageAllowlisted.size).toBe(allActionTypes.length);

    for (const entry of Object.values(HELPER_ACTION_REGISTRY)) {
      expect([HELPER_HTTP_METHOD.POST, HELPER_HTTP_METHOD.PATCH]).toContain(
        entry.targetMethod,
      );
      expect(isDangerZoneAction(entry.actionType)).toBe(false);
      expect(
        isDangerZoneAction(`${entry.targetMethod} ${entry.endpointTemplate}`),
      ).toBe(false);
    }
  });

  it("rejects unknown, whitespace-padded, and Object.prototype keys in isAllowlistedHelperActionType", () => {
    expect(
      isAllowlistedHelperActionType(HELPER_ACTION_TYPE.CREATE_EXPENSE),
    ).toBe(true);
    expect(isAllowlistedHelperActionType(" CREATE_EXPENSE ")).toBe(false);
    expect(isAllowlistedHelperActionType("create_expense")).toBe(false);
    expect(isAllowlistedHelperActionType("DELETE_EXPENSE")).toBe(false);
    expect(isAllowlistedHelperActionType("toString")).toBe(false);
    expect(isAllowlistedHelperActionType("constructor")).toBe(false);
    expect(isAllowlistedHelperActionType("__proto__")).toBe(false);
  });

  it("matches all danger-zone endpoints and action variants including query strings and REVOKE_ALL_SESSIONS", () => {
    for (const template of DANGER_ZONE_EXCLUDED_ENDPOINTS) {
      const concrete = template
        .replace(":id", UUID_A)
        .replace(":userId", UUID_B);
      expect(isDangerZoneAction(concrete)).toBe(true);
      expect(isDangerZoneAction(`  ${concrete.toLowerCase()}  `)).toBe(true);
    }

    const mustBlock = [
      "DELETE /api/account/",
      "DELETE /api/account?confirm=true",
      "DELETE /api/account/?confirm=true",
      `DELETE /api/groups/${UUID_A}?force=1`,
      `DELETE /api/groups/${UUID_A}/?force=1`,
      `DELETE /api/expenses/${UUID_A}?hard=true`,
      `DELETE /api/expenses/${UUID_A}/?hard=true`,
      `DELETE /api/group-members/${UUID_B}?groupId=${UUID_A}`,
      `DELETE /api/group-members/${UUID_B}/?groupId=${UUID_A}`,
      "POST   /api/settings/sessions/revoke?all=true",
      "DELETE_ACCOUNT",
      "REMOVE_ACCOUNT",
      "DELETE_GROUP",
      "REMOVE_GROUP",
      "DELETE_EXPENSE",
      "REMOVE_EXPENSE",
      "DELETE_GROUP_MEMBER",
      "REMOVE_GROUP_MEMBER",
      "REVOKE_SESSION",
      "REVOKE_SESSIONS",
      "REVOKE_OTHER_SESSIONS",
      "REVOKE_ALL_SESSIONS",
      "revoke_all_session",
    ];
    for (const candidate of mustBlock) {
      expect(isDangerZoneAction(candidate)).toBe(true);
    }

    const mustNotMatch = [
      "",
      "   ",
      "DELETE /api/groups/",
      "DELETE /api/groups/?force=1",
      "POST /api/expenses",
      "PATCH /api/groups/123",
      "CREATE_EXPENSE",
    ];
    for (const candidate of mustNotMatch) {
      expect(isDangerZoneAction(candidate)).toBe(false);
    }
  });

  it("builds redirect proposals with clean query params and page-specific labels", () => {
    const reportsRedirect = buildHelperRedirectProposal(
      HELPER_PAGE_ID.REPORTS,
      "View analytics on Reports.",
      { activeGroupId: `  ${UUID_A}  `, cycleSlug: " 2026-12 " },
    );
    expect(reportsRedirect).toEqual({
      targetPageId: HELPER_PAGE_ID.REPORTS,
      targetPath: `${HELPER_PAGE_PATH.REPORTS}?group=${UUID_A}&cycle=2026-12`,
      label: "Open Reports →",
      reason: "View analytics on Reports.",
    });

    const expensesRedirect = buildHelperRedirectProposal(
      HELPER_PAGE_ID.EXPENSES,
      "Manage expenses here.",
      { activeGroupId: "   ", cycleSlug: null },
    );
    expect(expensesRedirect).toEqual({
      targetPageId: HELPER_PAGE_ID.EXPENSES,
      targetPath: HELPER_PAGE_PATH.EXPENSES,
      label: "Go to Expenses →",
      reason: "Manage expenses here.",
    });
  });
});

describe("AI Helper Registry — Payload Boundary Validation", () => {
  const samplePreview = [{ label: "Check", value: "ok" }];

  it("rejects self-settlements and non-positive amounts in RECORD_SETTLEMENT", () => {
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.DASHBOARD,
        actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
        rawPayload: {
          groupId: UUID_A,
          payerId: UUID_B,
          recipientId: UUID_C,
          amountCents: 2500,
          paymentRail: PAYMENT_RAIL.VENMO,
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(true);

    const selfSettlement = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
      rawPayload: {
        groupId: UUID_A,
        payerId: UUID_B,
        recipientId: UUID_B,
        amountCents: 2500,
      },
      previewFields: samplePreview,
    });
    expect(selfSettlement.ok).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.DASHBOARD,
        actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
        rawPayload: {
          groupId: UUID_A,
          payerId: UUID_B,
          recipientId: UUID_C,
          amountCents: 0,
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.DASHBOARD,
        actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
        rawPayload: {
          groupId: UUID_A,
          payerId: UUID_B,
          recipientId: UUID_C,
          amountCents: 12.5,
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);
  });

  it("validates calendar dates and splitBreakdown bounds on expense and adjustment actions", () => {
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        rawPayload: {
          groupId: UUID_A,
          description: "Utilities",
          category: "Home",
          amountCents: 10000,
          expenseDate: "2024-02-29",
          splitMethod: SPLIT_METHOD.PERCENTAGE,
          splitBreakdown: [
            { userId: UUID_B, shareCents: 5000, percentage: 50, shares: 1 },
            { userId: UUID_C, shareCents: 5000, percentage: 50, shares: 1 },
          ],
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(true);

    for (const invalidDate of [
      "2026-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
    ]) {
      expect(
        validateHelperActionProposal({
          currentPageId: HELPER_PAGE_ID.EXPENSES,
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          rawPayload: {
            groupId: UUID_A,
            description: "Utilities",
            category: "Home",
            amountCents: 1000,
            expenseDate: invalidDate,
          },
          previewFields: samplePreview,
        }).ok,
      ).toBe(false);

      expect(
        validateHelperActionProposal({
          currentPageId: HELPER_PAGE_ID.EXPENSES,
          actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
          rawPayload: {
            groupId: UUID_A,
            expenseId: UUID_B,
            expenseDate: invalidDate,
          },
          previewFields: samplePreview,
        }).ok,
      ).toBe(false);
    }

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        rawPayload: {
          groupId: UUID_A,
          description: "Dinner",
          category: "Dining",
          amountCents: 5000,
          splitBreakdown: [
            { userId: UUID_B, shareCents: 5000, percentage: 101 },
          ],
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        rawPayload: {
          groupId: UUID_A,
          description: "Dinner",
          category: "Dining",
          amountCents: 5000,
          splitBreakdown: [
            { userId: UUID_B, shareCents: 5000, percentage: -1 },
          ],
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
        rawPayload: {
          groupId: UUID_A,
          description: "Dinner",
          category: "Dining",
          amountCents: 5000,
          splitBreakdown: [{ userId: UUID_B, shareCents: 5000, shares: -0.5 }],
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
        rawPayload: {
          groupId: UUID_A,
          expenseId: UUID_B,
          reason: "Refund credit",
          deltaCents: -500,
          splitBreakdown: [
            { userId: UUID_C, shareCents: -500, percentage: 100, shares: 0 },
          ],
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(true);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.EXPENSES,
        actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
        rawPayload: {
          groupId: UUID_A,
          expenseId: UUID_B,
          reason: "No-op",
          deltaCents: 0,
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);
  });

  it("enforces ISO currency codes, cycleResetDay bounds, and valid cycleSlug months", () => {
    const parsedGroup = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
      rawPayload: {
        name: "  Bali Villa  ",
        category: GROUP_CATEGORY.HOME,
        groupType: GROUP_TYPE.RESIDENTIAL,
        baseCurrency: " idr ",
        splitMode: SPLIT_MODE.EQUAL,
        operationalBudgetCents: 0,
        billingCycleAnchorDay: 28,
      },
      previewFields: samplePreview,
    });
    expect(parsedGroup.ok).toBe(true);
    if (parsedGroup.ok) {
      const body = JSON.parse(parsedGroup.proposal.payloadJson) as Record<
        string,
        unknown
      >;
      expect(body.name).toBe("Bali Villa");
      expect(body.baseCurrency).toBe("IDR");
    }

    for (const badCurrency of ["123", "U$D", "$$$", "US", "USDX"]) {
      expect(
        validateHelperActionProposal({
          currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
          rawPayload: {
            name: "Villa",
            category: GROUP_CATEGORY.HOME,
            baseCurrency: badCurrency,
            splitMode: SPLIT_MODE.EQUAL,
            billingCycleAnchorDay: 1,
          },
          previewFields: samplePreview,
        }).ok,
      ).toBe(false);
    }

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
        rawPayload: { groupId: UUID_A, cycleResetDay: 0 },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
        rawPayload: { groupId: UUID_A, cycleResetDay: 29 },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
        rawPayload: { groupId: UUID_A, cycleSlug: "2026-01" },
        previewFields: samplePreview,
      }).ok,
    ).toBe(true);
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
        rawPayload: { groupId: UUID_A, cycleSlug: "2026-12" },
        previewFields: samplePreview,
      }).ok,
    ).toBe(true);
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
        rawPayload: { groupId: UUID_A, cycleSlug: "2026-00" },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
        rawPayload: { groupId: UUID_A, cycleSlug: "2026-13" },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
        rawPayload: { groupId: UUID_A, email: "  user@example.com " },
        previewFields: samplePreview,
      }).ok,
    ).toBe(true);
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
        rawPayload: { groupId: UUID_A, email: "not-an-email" },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);

    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SETTINGS,
        actionType: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
        rawPayload: {
          provider: SETTLEMENT_HANDLE_PROVIDER.WISE,
          handle: "@alice",
          displayNote: "a".repeat(121),
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);
    expect(
      validateHelperActionProposal({
        currentPageId: HELPER_PAGE_ID.SETTINGS,
        actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
        rawPayload: {
          handleId: UUID_A,
          handle: "   ",
        },
        previewFields: samplePreview,
      }).ok,
    ).toBe(false);
  });

  it("validates proposals end-to-end across danger-zone, unknown, off-page, invalid payload, and valid extraction", () => {
    const danger = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: "REVOKE_ALL_SESSIONS",
      rawPayload: {},
      previewFields: [],
    });
    expect(danger.ok).toBe(false);
    if (!danger.ok) {
      expect(danger.reason).toBe(HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE);
    }

    const unknown = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: "NON_EXISTENT_ACTION",
      rawPayload: {},
      previewFields: [],
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.reason).toBe(HELPER_PROPOSAL_REJECT_REASON.UNKNOWN_ACTION);
    }

    const offPage = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.DASHBOARD,
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      rawPayload: {},
      previewFields: [],
      activeGroupId: UUID_A,
      cycleSlug: "2026-12",
    });
    expect(offPage.ok).toBe(false);
    if (
      !offPage.ok &&
      offPage.reason === HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE
    ) {
      expect(offPage.redirectProposal.targetPageId).toBe(
        HELPER_PAGE_ID.EXPENSES,
      );
      expect(offPage.redirectProposal.targetPath).toBe(
        `${HELPER_PAGE_PATH.EXPENSES}?group=${UUID_A}&cycle=2026-12`,
      );
    }

    const badPreview = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.SETTINGS,
      actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
      rawPayload: { handleId: UUID_A },
      previewFields: Array.from({ length: 13 }, (_, idx) => ({
        label: `Field ${idx}`,
        value: "Value",
      })),
    });
    expect(badPreview.ok).toBe(false);
    if (!badPreview.ok) {
      expect(badPreview.reason).toBe(
        HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
      );
    }

    const validUpdate = validateHelperActionProposal({
      currentPageId: HELPER_PAGE_ID.EXPENSES,
      actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      rawPayload: {
        groupId: UUID_A,
        expenseId: UUID_B,
        description: "  Updated Lunch  ",
        untrustedExtra: "should-be-stripped",
      },
      previewFields: [{ label: "Description", value: "Updated Lunch" }],
    });
    expect(validUpdate.ok).toBe(true);
    if (validUpdate.ok) {
      expect(validUpdate.proposal.targetMethod).toBe(HELPER_HTTP_METHOD.PATCH);
      expect(validUpdate.proposal.targetEndpoint).toBe(
        `/api/expenses/${UUID_B}`,
      );
      expect(JSON.parse(validUpdate.proposal.payloadJson)).toEqual({
        groupId: UUID_A,
        description: "Updated Lunch",
      });
    }
  });
});

describe("Reports Dataset Registry — Columns, Filters, and Runtime Guards", () => {
  it("throws explicitly for unknown or prototype dataset keys in getDatasetDefinition", () => {
    expect(
      getDatasetDefinition(REPORT_DATASET.EXPENSE_REPORTS).executionRpc,
    ).toBe("run_expense_report_query");
    expect(() =>
      getDatasetDefinition("UNKNOWN_DATASET" as ReportDataset),
    ).toThrow(/Unknown report dataset/);
    expect(() => getDatasetDefinition("toString" as ReportDataset)).toThrow(
      /Unknown report dataset/,
    );
  });

  it("derives itemized, grouped, default-metric, and IS_LOCKED-grouped columns accurately", () => {
    const itemized = deriveReportColumns(
      makeBaseReportSpec({ groupBy: [], metrics: [] }),
    );
    expect(itemized.map((c) => c.key)).toEqual(
      REPORT_DATASET_REGISTRY[REPORT_DATASET.EXPENSE_REPORTS].columns.map(
        (c) => c.key,
      ),
    );

    const groupedWithDefaultMetrics = deriveReportColumns(
      makeBaseReportSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        metrics: [],
      }),
    );
    expect(groupedWithDefaultMetrics.map((c) => c.key)).toEqual([
      "category",
      "currency",
      "sumAmountCents",
      "count",
      "lockState",
    ]);

    const groupedByIsLocked = deriveReportColumns(
      makeBaseReportSpec({
        groupBy: [REPORT_GROUP_BY.IS_LOCKED],
        metrics: [REPORT_METRIC.COUNT],
      }),
    );
    expect(groupedByIsLocked.map((c) => c.key)).toEqual([
      "isLocked",
      "currency",
      "count",
    ]);
  });

  it("deduplicates and ignores invalid or prototype groupBy/metric keys in deriveReportColumns", () => {
    const deduped = deriveReportColumns(
      makeBaseReportSpec({
        groupBy: [
          REPORT_GROUP_BY.CATEGORY,
          REPORT_GROUP_BY.CATEGORY,
          "bogus_dim" as ReportGroupBy,
          "constructor" as ReportGroupBy,
        ],
        metrics: [
          REPORT_METRIC.AVG_AMOUNT,
          REPORT_METRIC.AVG_AMOUNT,
          "bogus_metric" as ReportMetric,
          "toString" as ReportMetric,
        ],
      }),
    );
    expect(deduped.map((c) => c.key)).toEqual([
      "category",
      "currency",
      "avgAmountCents",
      "lockState",
    ]);

    const allInvalidGroupBy = deriveReportColumns(
      makeBaseReportSpec({
        groupBy: ["bogus_dim" as ReportGroupBy],
        metrics: ["bogus_metric" as ReportMetric],
      }),
    );
    expect(allInvalidGroupBy.map((c) => c.key)).toEqual(
      REPORT_DATASET_REGISTRY[REPORT_DATASET.EXPENSE_REPORTS].columns.map(
        (c) => c.key,
      ),
    );

    const allInvalidMetrics = deriveReportColumns(
      makeBaseReportSpec({
        groupBy: [REPORT_GROUP_BY.PAID_BY],
        metrics: ["bogus_metric" as ReportMetric],
      }),
    );
    expect(allInvalidMetrics.map((c) => c.key)).toEqual([
      "paidById",
      "currency",
      "sumAmountCents",
      "count",
      "lockState",
    ]);
  });

  it("normalizes empty/whitespace search and filter arrays to null in deriveReportFilters", () => {
    const blankFilters = deriveReportFilters(
      makeBaseReportSpec({
        filters: {
          categories: ["  ", ""],
          paidByIds: [],
          splitMethods: [],
          isLocked: false,
          search: "   ",
        },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: "CATEGORY_MULTI_SELECT",
          },
          {
            key: "paidByIds",
            label: "Paid By",
            control: "MEMBER_SELECT",
          },
          {
            key: "splitMethods",
            label: "Split Method",
            control: "SPLIT_METHOD_SELECT",
          },
          {
            key: "isLocked",
            label: "Locked Only",
            control: "BOOLEAN",
          },
          {
            key: "search",
            label: "Search",
            control: "SEARCH",
          },
        ],
      }),
    );
    expect(
      blankFilters.find((f) => f.key === "categories")?.activeValue,
    ).toBeNull();
    expect(
      blankFilters.find((f) => f.key === "paidByIds")?.activeValue,
    ).toBeNull();
    expect(
      blankFilters.find((f) => f.key === "splitMethods")?.activeValue,
    ).toBeNull();
    expect(blankFilters.find((f) => f.key === "isLocked")?.activeBoolean).toBe(
      false,
    );
    expect(
      blankFilters.find((f) => f.key === "search")?.activeValue,
    ).toBeNull();

    const populated = deriveReportFilters(
      makeBaseReportSpec({
        filters: {
          categories: [" Groceries ", "Dining"],
          paidByIds: [UUID_A],
          splitMethods: [SPLIT_METHOD.EQUAL],
          isLocked: true,
          search: "  coffee  ",
        },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: "CATEGORY_MULTI_SELECT",
          },
          { key: "paidByIds", label: "Paid By", control: "MEMBER_SELECT" },
          {
            key: "splitMethods",
            label: "Split Method",
            control: "SPLIT_METHOD_SELECT",
          },
          { key: "isLocked", label: "Locked Only", control: "BOOLEAN" },
          { key: "search", label: "Search", control: "SEARCH" },
        ],
      }),
    );
    expect(populated.find((f) => f.key === "categories")?.activeValue).toBe(
      "Groceries, Dining",
    );
    expect(populated.find((f) => f.key === "paidByIds")?.activeValue).toBe(
      UUID_A,
    );
    expect(populated.find((f) => f.key === "splitMethods")?.activeValue).toBe(
      SPLIT_METHOD.EQUAL,
    );
    expect(populated.find((f) => f.key === "isLocked")?.activeBoolean).toBe(
      true,
    );
    expect(populated.find((f) => f.key === "search")?.activeValue).toBe(
      "coffee",
    );
  });
});

describe("Reports AI Interpreter — Prompt & Spec Normalization", () => {
  const originalFetch = globalThis.fetch;
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  it("rejects malformed JSON, non-object arrays, array specs, invalid status, and blank assistantMessage", async () => {
    const invalidPayloads = [
      undefined,
      "   ",
      "{not-json",
      "[]",
      JSON.stringify({ status: "INVALID", assistantMessage: "hi" }),
      JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "   ",
        spec: {},
      }),
      JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "ok",
        spec: [],
      }),
      JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "ok",
        spec: null,
      }),
    ];

    for (const rawText of invalidPayloads) {
      stubGeminiResponses([geminiTextBody(rawText)]);
      let caught: unknown;
      try {
        await aiReportsService.interpretBuilderPrompt({
          messages: [{ role: AI_CHAT_ROLE.USER, content: "Show expenses" }],
          resolveEntities: async () => [],
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AiServiceUnavailableError);
      expect((caught as AiServiceUnavailableError).details?.reason).toBe(
        AI_SERVICE_ERROR_REASON.INVALID_RESPONSE,
      );
    }
  });

  it("unwraps fenced JSON and enforces grouped sort fields strictly against active groupBy and metrics", async () => {
    const rawText = [
      "```json",
      JSON.stringify({
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "  Count by category  ",
        suggestedName: "  Category Count  ",
        suggestedDescription: "   ",
        spec: {
          timeWindow: "UNKNOWN_WINDOW",
          groupBy: [
            REPORT_GROUP_BY.CATEGORY,
            REPORT_GROUP_BY.CATEGORY,
            REPORT_GROUP_BY.CYCLE_SLUG,
            REPORT_GROUP_BY.SPLIT_METHOD,
            REPORT_GROUP_BY.IS_LOCKED,
            "invalid_dim",
          ],
          metrics: [REPORT_METRIC.COUNT, "INVALID_METRIC"],
          filters: {
            categories: [
              `${"a".repeat(AI_REPORT_LIMITS.MAX_CATEGORY_LENGTH)}1`,
              `${"a".repeat(AI_REPORT_LIMITS.MAX_CATEGORY_LENGTH)}2`,
              "Dining",
            ],
            paidByIds: [UUID_A],
            splitMethods: [SPLIT_METHOD.EXACT, "BOGUS_SPLIT"],
            isLocked: "yes",
            search: "x".repeat(AI_REPORT_LIMITS.MAX_SEARCH_LENGTH + 25),
          },
          sort: {
            field: REPORT_SORT_FIELD.AVG_AMOUNT,
            direction: "SIDEWAYS",
          },
        },
      }),
      "```",
    ].join("\n");

    stubGeminiResponses([
      geminiToolCallBody(REPORT_ENTITY_TYPE.USER, "Alice"),
      geminiTextBody(rawText),
    ]);

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [
        {
          role: AI_CHAT_ROLE.USER,
          content: "Count expenses paid by Alice by category",
        },
      ],
      resolveEntities: async () => [{ id: UUID_A, name: "Alice" }],
    });

    expect(result.status).toBe(AI_CHAT_STATUS.READY);
    expect(result.assistantMessage).toBe("Count by category");
    expect(result.suggestedName).toBe("Category Count");
    expect(result.suggestedDescription).toBeNull();
    expect(result.resolvedEntities).toEqual([
      { entityType: REPORT_ENTITY_TYPE.USER, id: UUID_A, label: "Alice" },
    ]);
    expect(result.spec).not.toBeNull();
    expect(result.spec?.timeWindow).toBe(REPORT_TIME_WINDOW.SINGLE_CYCLE);
    expect(result.spec?.groupBy).toHaveLength(
      REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS,
    );
    expect(result.spec?.metrics).toEqual([REPORT_METRIC.COUNT]);
    expect(result.spec?.sort).toEqual({
      field: REPORT_SORT_FIELD.COUNT,
      direction: REPORT_SORT_DIRECTION.DESC,
    });
    expect(result.spec?.filters.categories).toEqual([
      "a".repeat(AI_REPORT_LIMITS.MAX_CATEGORY_LENGTH),
      "Dining",
    ]);
    expect(result.spec?.filters.splitMethods).toEqual([SPLIT_METHOD.EXACT]);
    expect(result.spec?.filters.isLocked).toBeNull();
    expect(result.spec?.filters.search).toHaveLength(
      AI_REPORT_LIMITS.MAX_SEARCH_LENGTH,
    );
  });

  it("rejects non-grouped dimensions as grouped sort fields while allowing active grouped dimensions and currency", async () => {
    stubGeminiResponses([
      geminiTextBody(
        JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Grouped by category",
          spec: {
            groupBy: [REPORT_GROUP_BY.CATEGORY],
            metrics: [REPORT_METRIC.COUNT],
            sort: {
              field: REPORT_SORT_FIELD.SPLIT_METHOD,
              direction: REPORT_SORT_DIRECTION.ASC,
            },
          },
        }),
      ),
    ]);
    const disallowedDimSort = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Group by category" }],
      resolveEntities: async () => [],
    });
    expect(disallowedDimSort.spec?.sort).toEqual({
      field: REPORT_SORT_FIELD.COUNT,
      direction: REPORT_SORT_DIRECTION.ASC,
    });

    stubGeminiResponses([
      geminiTextBody(
        JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Grouped by category",
          spec: {
            groupBy: [REPORT_GROUP_BY.CATEGORY],
            metrics: [REPORT_METRIC.COUNT],
            sort: {
              field: REPORT_SORT_FIELD.CATEGORY,
              direction: REPORT_SORT_DIRECTION.ASC,
            },
          },
        }),
      ),
    ]);
    const allowedDimSort = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Group by category" }],
      resolveEntities: async () => [],
    });
    expect(allowedDimSort.spec?.sort).toEqual({
      field: REPORT_SORT_FIELD.CATEGORY,
      direction: REPORT_SORT_DIRECTION.ASC,
    });
  });

  it("downgrades READY to CLARIFY on unverified paidByIds or unresolved entities, and validates QUICK_CHAT scopeOverride", async () => {
    stubGeminiResponses([
      geminiTextBody(
        JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Showing expenses",
          spec: {
            filters: { paidByIds: [UUID_B] },
          },
        }),
      ),
    ]);
    const unverifiedUser = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Show Bob's expenses" }],
      currentSpec: makeBaseReportSpec({ filters: { paidByIds: [UUID_A] } }),
      activeGroupId: UUID_C,
      resolveEntities: async () => [],
    });
    expect(unverifiedUser.status).toBe(AI_CHAT_STATUS.CLARIFY);
    expect(unverifiedUser.spec).toBeNull();
    expect(unverifiedUser.scopeOverride).toBeNull();

    stubGeminiResponses([
      geminiToolCallBody(REPORT_ENTITY_TYPE.USER, "Bob"),
      geminiTextBody(
        JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Showing expenses",
          spec: {},
        }),
      ),
    ]);
    const ambiguousUser = await aiReportsService.interpretQuickChatPrompt({
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Show Bob's expenses" }],
      activeGroupId: UUID_C,
      resolveEntities: async () => [
        { id: UUID_A, name: "Bob A" },
        { id: UUID_B, name: "Bob B" },
      ],
    });
    expect(ambiguousUser.status).toBe(AI_CHAT_STATUS.CLARIFY);
    expect(ambiguousUser.spec).toBeNull();
    expect(ambiguousUser.clarificationCandidates).toHaveLength(2);

    stubGeminiResponses([
      geminiTextBody(
        JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Quick chat answer",
          spec: {},
          scopeOverride: { groupId: UUID_C, cycleSlug: "2026-12" },
        }),
      ),
    ]);
    const validQuickChatOverride =
      await aiReportsService.interpretQuickChatPrompt({
        messages: [
          { role: AI_CHAT_ROLE.USER, content: "Show December expenses" },
        ],
        activeGroupId: UUID_C,
        resolveEntities: async () => [],
      });
    expect(validQuickChatOverride.scopeOverride).toEqual({
      groupId: UUID_C,
      cycleSlug: "2026-12",
    });

    stubGeminiResponses([
      geminiTextBody(
        JSON.stringify({
          status: AI_CHAT_STATUS.READY,
          assistantMessage: "Quick chat answer",
          spec: {},
          scopeOverride: { groupId: UUID_A, cycleSlug: "2026-13" },
        }),
      ),
    ]);
    const invalidQuickChatOverride =
      await aiReportsService.interpretQuickChatPrompt({
        messages: [{ role: AI_CHAT_ROLE.USER, content: "Show invalid scope" }],
        activeGroupId: UUID_C,
        resolveEntities: async () => [],
      });
    expect(invalidQuickChatOverride.scopeOverride).toBeNull();
  });
});
