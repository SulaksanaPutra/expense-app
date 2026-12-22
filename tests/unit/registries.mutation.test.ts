import { describe, expect, it } from "vitest";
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
import {
  REPORT_DATASET_REGISTRY,
  deriveReportColumns,
  deriveReportFilters,
  getDatasetDefinition,
} from "@/lib/transform/report-dataset-registry";
import {
  EXPENSE_REPORT_TABLE,
  HELPER_ACTION_TYPE,
  HELPER_HTTP_METHOD,
  HELPER_PAGE_ID,
  HELPER_PAGE_PATH,
  REPORT_COLUMN_ALIGN,
  REPORT_COLUMN_TYPE,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
  REPORT_FILTER_CONTROL,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
  type ReportDataset,
  type ReportTemplate,
} from "@/types";

describe("Registry mutation coverage", () => {
  describe("HELPER_PAGE_REGISTRY", () => {
    it("locks metadata, quick chips, and capabilities for every page", () => {
      expect(HELPER_PAGE_REGISTRY).toEqual({
        [HELPER_PAGE_ID.DASHBOARD]: {
          pageId: HELPER_PAGE_ID.DASHBOARD,
          displayName: "Dashboard",
          basePath: HELPER_PAGE_PATH.DASHBOARD,
          isOperationalPage: true,
          purpose:
            "Track net balances, record or confirm settlements, and send payment reminders.",
          capabilities: [
            "Explain current net balances and pending settlements",
            "Record a settlement payment",
            "Confirm a pending settlement",
            "Send a payment reminder to a debtor",
          ],
          quickChips: ["Record a settlement", "Send a payment reminder"],
          allowlistedActionTypes: [
            HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
            HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
            HELPER_ACTION_TYPE.SEND_REMINDER,
          ],
        },
        [HELPER_PAGE_ID.EXPENSES]: {
          pageId: HELPER_PAGE_ID.EXPENSES,
          displayName: "Expenses",
          basePath: HELPER_PAGE_PATH.EXPENSES,
          isOperationalPage: true,
          purpose:
            "Log shared expenses, update unlocked entries, and add adjustments.",
          capabilities: [
            "Explain cycle totals, filters, and split breakdowns",
            "Add a new shared expense",
            "Update an unlocked expense",
            "Add an adjustment to an expense",
          ],
          quickChips: ["Add a shared expense", "Add an expense adjustment"],
          allowlistedActionTypes: [
            HELPER_ACTION_TYPE.CREATE_EXPENSE,
            HELPER_ACTION_TYPE.UPDATE_EXPENSE,
            HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
          ],
        },
        [HELPER_PAGE_ID.SPLIT_GROUPS]: {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          displayName: "Split Groups",
          basePath: HELPER_PAGE_PATH.SPLIT_GROUPS,
          isOperationalPage: true,
          purpose:
            "Create groups, manage split rules and group settings, invite members, and close billing cycles.",
          capabilities: [
            "Explain group split modes, roles, and billing cycle rules",
            "Create a new split group",
            "Update group details or group settings",
            "Invite a member or close the billing cycle",
          ],
          quickChips: ["Create a new group", "Invite a group member"],
          allowlistedActionTypes: [
            HELPER_ACTION_TYPE.CREATE_GROUP,
            HELPER_ACTION_TYPE.UPDATE_GROUP,
            HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
            HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
            HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
          ],
        },
        [HELPER_PAGE_ID.SETTINGS]: {
          pageId: HELPER_PAGE_ID.SETTINGS,
          displayName: "Settings",
          basePath: HELPER_PAGE_PATH.SETTINGS,
          isOperationalPage: true,
          purpose:
            "Configure user notification preferences, default split method, and payout settlement handles.",
          capabilities: [
            "Explain notification preferences and default split behavior",
            "Update user settings and notification preferences",
            "Add or update a payout settlement handle",
            "Set a default settlement handle",
          ],
          quickChips: [
            "Add a settlement handle",
            "Update notification settings",
          ],
          allowlistedActionTypes: [
            HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
            HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
            HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
            HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
          ],
        },
        [HELPER_PAGE_ID.REPORTS]: {
          pageId: HELPER_PAGE_ID.REPORTS,
          displayName: "Reports",
          basePath: HELPER_PAGE_PATH.REPORTS,
          isOperationalPage: false,
          purpose:
            "Review and export printable billing cycle reports and summaries.",
          capabilities: ["View and export group billing cycle reports"],
          quickChips: [],
          allowlistedActionTypes: [],
        },
      });
    });

    it("builds redirect proposals with and without query parameters", () => {
      expect(
        buildHelperRedirectProposal(HELPER_PAGE_ID.REPORTS, "View summaries"),
      ).toEqual({
        targetPageId: HELPER_PAGE_ID.REPORTS,
        targetPath: HELPER_PAGE_PATH.REPORTS,
        label: "Open Reports →",
        reason: "View summaries",
      });

      expect(
        buildHelperRedirectProposal(HELPER_PAGE_ID.EXPENSES, "Add expense", {
          activeGroupId: " grp-1 ",
          cycleSlug: " 2026-12 ",
        }),
      ).toEqual({
        targetPageId: HELPER_PAGE_ID.EXPENSES,
        targetPath: `${HELPER_PAGE_PATH.EXPENSES}?group=grp-1&cycle=2026-12`,
        label: "Go to Expenses →",
        reason: "Add expense",
      });
    });
  });

  describe("HELPER_ACTION_REGISTRY", () => {
    it("locks metadata flags, titles, labels, methods, and endpoint templates for all 15 actions", () => {
      const summary = Object.values(HELPER_ACTION_REGISTRY).map((entry) => ({
        actionType: entry.actionType,
        owningPageId: entry.owningPageId,
        title: entry.title,
        confirmLabel: entry.confirmLabel,
        targetMethod: entry.targetMethod,
        endpointTemplate: entry.endpointTemplate,
        requiresAdmin: entry.requiresAdmin,
        blockedWhenArchived: entry.blockedWhenArchived,
        blockedWhenLocked: entry.blockedWhenLocked,
      }));

      expect(summary).toEqual([
        {
          actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
          owningPageId: HELPER_PAGE_ID.DASHBOARD,
          title: "Record Settlement",
          confirmLabel: "Record Settlement",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/settlements",
          requiresAdmin: false,
          blockedWhenArchived: true,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
          owningPageId: HELPER_PAGE_ID.DASHBOARD,
          title: "Confirm Settlement",
          confirmLabel: "Confirm Settlement",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/settlements/:settlementId/confirm",
          requiresAdmin: false,
          blockedWhenArchived: true,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
          owningPageId: HELPER_PAGE_ID.DASHBOARD,
          title: "Send Payment Reminder",
          confirmLabel: "Send Reminder",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/reminders",
          requiresAdmin: false,
          blockedWhenArchived: true,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
          owningPageId: HELPER_PAGE_ID.EXPENSES,
          title: "Create Expense",
          confirmLabel: "Create Expense",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/expenses",
          requiresAdmin: false,
          blockedWhenArchived: true,
          blockedWhenLocked: true,
        },
        {
          actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
          owningPageId: HELPER_PAGE_ID.EXPENSES,
          title: "Update Expense",
          confirmLabel: "Save Expense",
          targetMethod: HELPER_HTTP_METHOD.PATCH,
          endpointTemplate: "/api/expenses/:expenseId",
          requiresAdmin: false,
          blockedWhenArchived: true,
          blockedWhenLocked: true,
        },
        {
          actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
          owningPageId: HELPER_PAGE_ID.EXPENSES,
          title: "Add Expense Adjustment",
          confirmLabel: "Add Adjustment",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/expenses/:expenseId/adjustments",
          requiresAdmin: false,
          blockedWhenArchived: true,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
          owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          title: "Create Split Group",
          confirmLabel: "Create Group",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/groups",
          requiresAdmin: false,
          blockedWhenArchived: false,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
          owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          title: "Update Split Group",
          confirmLabel: "Save Group",
          targetMethod: HELPER_HTTP_METHOD.PATCH,
          endpointTemplate: "/api/groups/:groupId",
          requiresAdmin: true,
          blockedWhenArchived: true,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
          owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          title: "Update Group Settings",
          confirmLabel: "Save Group Settings",
          targetMethod: HELPER_HTTP_METHOD.PATCH,
          endpointTemplate: "/api/groups/:groupId/settings",
          requiresAdmin: true,
          blockedWhenArchived: true,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
          owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          title: "Invite Group Member",
          confirmLabel: "Send Invite",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/group-invites",
          requiresAdmin: true,
          blockedWhenArchived: true,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
          owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          title: "Close Billing Cycle",
          confirmLabel: "Close Cycle",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/billing-cycles/close",
          requiresAdmin: true,
          blockedWhenArchived: true,
          blockedWhenLocked: true,
        },
        {
          actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
          owningPageId: HELPER_PAGE_ID.SETTINGS,
          title: "Update User Settings",
          confirmLabel: "Save Settings",
          targetMethod: HELPER_HTTP_METHOD.PATCH,
          endpointTemplate: "/api/settings/user",
          requiresAdmin: false,
          blockedWhenArchived: false,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
          owningPageId: HELPER_PAGE_ID.SETTINGS,
          title: "Add Settlement Handle",
          confirmLabel: "Add Handle",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/settings/handles",
          requiresAdmin: false,
          blockedWhenArchived: false,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
          owningPageId: HELPER_PAGE_ID.SETTINGS,
          title: "Update Settlement Handle",
          confirmLabel: "Save Handle",
          targetMethod: HELPER_HTTP_METHOD.PATCH,
          endpointTemplate: "/api/settings/handles/:handleId",
          requiresAdmin: false,
          blockedWhenArchived: false,
          blockedWhenLocked: false,
        },
        {
          actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
          owningPageId: HELPER_PAGE_ID.SETTINGS,
          title: "Set Default Settlement Handle",
          confirmLabel: "Set as Default",
          targetMethod: HELPER_HTTP_METHOD.POST,
          endpointTemplate: "/api/settings/handles/:handleId/default",
          requiresAdmin: false,
          blockedWhenArchived: false,
          blockedWhenLocked: false,
        },
      ]);
    });

    it("enforces danger-zone exclusions and allowlist helper strictly", () => {
      expect(DANGER_ZONE_EXCLUDED_ENDPOINTS).toEqual([
        "DELETE /api/account",
        "DELETE /api/groups/:id",
        "DELETE /api/expenses/:id",
        "DELETE /api/group-members/:userId",
        "POST /api/settings/sessions/revoke",
      ]);

      expect(isDangerZoneAction("   ")).toBe(false);
      expect(isDangerZoneAction("delete /api/account?force=true")).toBe(true);
      expect(isDangerZoneAction("prefix DELETE /api/account")).toBe(false);
      expect(isDangerZoneAction("DELETE /api/account/extra")).toBe(false);
      expect(isDangerZoneAction("DELETE /api/groups/g-1/")).toBe(true);
      expect(isDangerZoneAction("DELETE /api/groups/g-1/extra")).toBe(false);
      expect(isDangerZoneAction("DELETE /api/expenses/e-1?x=1")).toBe(true);
      expect(isDangerZoneAction("DELETE /api/expenses/e-1/extra")).toBe(false);
      expect(isDangerZoneAction("DELETE /api/group-members/u-1")).toBe(true);
      expect(isDangerZoneAction("DELETE /api/group-members/u-1/extra")).toBe(
        false,
      );
      expect(isDangerZoneAction("POST /api/settings/sessions/revoke-all")).toBe(
        true,
      );
      expect(isDangerZoneAction("DELETE_ACCOUNT")).toBe(true);
      expect(isDangerZoneAction("REMOVE_GROUP")).toBe(true);
      expect(isDangerZoneAction("DELETE_EXPENSE")).toBe(true);
      expect(isDangerZoneAction("REMOVE_GROUP_MEMBER")).toBe(true);
      expect(isDangerZoneAction("REVOKE_OTHER_SESSIONS")).toBe(true);
      expect(isDangerZoneAction("REVOKE_SESSION")).toBe(true);
      expect(isDangerZoneAction("MY_DELETE_ACCOUNT")).toBe(false);
      expect(isDangerZoneAction("DELETE_ACCOUNT_NOW")).toBe(false);

      expect(isAllowlistedHelperActionType("CREATE_EXPENSE")).toBe(true);
      expect(isAllowlistedHelperActionType("toString")).toBe(false);
      expect(isAllowlistedHelperActionType("UNKNOWN_ACTION")).toBe(false);
    });
  });

  describe("REPORT_DATASET_REGISTRY", () => {
    it("locks expense_reports dataset metadata and throws for unknown datasets", () => {
      const def = REPORT_DATASET_REGISTRY[REPORT_DATASET.EXPENSE_REPORTS];
      expect(def.label).toBe("Expense Reports");
      expect(def.sourceTable).toBe(EXPENSE_REPORT_TABLE.EXPENSE_REPORTS);
      expect(def.executionRpc).toBe("run_expense_report_query");
      expect(def.columns).toEqual([
        {
          key: "expenseDate",
          label: "Expense Date",
          type: REPORT_COLUMN_TYPE.DATE,
          align: REPORT_COLUMN_ALIGN.LEFT,
          sortable: true,
        },
        {
          key: "description",
          label: "Description",
          type: REPORT_COLUMN_TYPE.STRING,
          align: REPORT_COLUMN_ALIGN.LEFT,
          sortable: true,
        },
        {
          key: "groupId",
          label: "Group",
          type: REPORT_COLUMN_TYPE.STRING,
          align: REPORT_COLUMN_ALIGN.LEFT,
          sortable: false,
          entityType: REPORT_ENTITY_TYPE.GROUP,
        },
        {
          key: "category",
          label: "Category",
          type: REPORT_COLUMN_TYPE.STRING,
          align: REPORT_COLUMN_ALIGN.LEFT,
          sortable: true,
        },
        {
          key: "paidById",
          label: "Paid By",
          type: REPORT_COLUMN_TYPE.STRING,
          align: REPORT_COLUMN_ALIGN.LEFT,
          sortable: false,
          entityType: REPORT_ENTITY_TYPE.USER,
        },
        {
          key: "splitMethod",
          label: "Split Method",
          type: REPORT_COLUMN_TYPE.BADGE,
          align: REPORT_COLUMN_ALIGN.CENTER,
          sortable: true,
        },
        {
          key: "amountCents",
          label: "Amount",
          type: REPORT_COLUMN_TYPE.MONEY,
          currencyKey: "currency",
          align: REPORT_COLUMN_ALIGN.RIGHT,
          sortable: true,
        },
        {
          key: "isLocked",
          label: "Is Locked",
          type: REPORT_COLUMN_TYPE.BOOLEAN,
          align: REPORT_COLUMN_ALIGN.CENTER,
          sortable: true,
        },
      ]);
      expect(def.hydrationKeys).toEqual([
        { columnKey: "groupId", entityType: REPORT_ENTITY_TYPE.GROUP },
        { columnKey: "paidById", entityType: REPORT_ENTITY_TYPE.USER },
      ]);
      expect(def.filters).toEqual([
        {
          key: "expenseDate",
          label: "Expense Date",
          control: REPORT_FILTER_CONTROL.DATE_RANGE,
        },
        {
          key: "categories",
          label: "Categories",
          control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
        },
        {
          key: "paidByIds",
          label: "Paid By",
          control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
        },
        {
          key: "splitMethods",
          label: "Split Method",
          control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
        },
        {
          key: "isLocked",
          label: "Locked Only",
          control: REPORT_FILTER_CONTROL.BOOLEAN,
        },
        {
          key: "search",
          label: "Search",
          control: REPORT_FILTER_CONTROL.SEARCH,
        },
      ]);

      expect(() =>
        getDatasetDefinition("unknown_dataset" as ReportDataset),
      ).toThrow("Unknown report dataset");
    });

    it("derives itemized, grouped, default-metric, and isLocked columns accurately", () => {
      const baseSpec: ReportTemplate["spec_json"] = {
        schemaVersion: 1,
        dataset: REPORT_DATASET.EXPENSE_REPORTS,
        timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
        groupBy: [],
        metrics: [],
        sort: {
          field: REPORT_SORT_FIELD.EXPENSE_DATE,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
        filters: {},
        filterControls: [],
      };

      const itemized = deriveReportColumns(baseSpec);
      expect(itemized).toHaveLength(8);
      expect(itemized[0]?.key).toBe("expenseDate");
      expect(itemized[6]?.currencyKey).toBe("currency");
      expect(itemized[2]?.entityType).toBe(REPORT_ENTITY_TYPE.GROUP);

      const groupedDefault = deriveReportColumns({
        ...baseSpec,
        groupBy: [
          REPORT_GROUP_BY.GROUP_ID,
          REPORT_GROUP_BY.GROUP_ID,
          REPORT_GROUP_BY.PAID_BY,
          REPORT_GROUP_BY.CATEGORY,
          REPORT_GROUP_BY.CYCLE_SLUG,
          REPORT_GROUP_BY.SPLIT_METHOD,
        ],
        metrics: [],
      });
      expect(groupedDefault.map((c) => c.key)).toEqual([
        "groupId",
        "paidById",
        "category",
        "cycleSlug",
        "splitMethod",
        "currency",
        "sumAmountCents",
        "count",
        "lockState",
      ]);

      const groupedLocked = deriveReportColumns({
        ...baseSpec,
        groupBy: [REPORT_GROUP_BY.IS_LOCKED],
        metrics: [
          REPORT_METRIC.AVG_AMOUNT,
          REPORT_METRIC.AVG_AMOUNT,
          REPORT_METRIC.MAX_EXPENSE_DATE,
        ],
      });
      expect(groupedLocked).toEqual([
        {
          key: "isLocked",
          label: "Is Locked",
          type: REPORT_COLUMN_TYPE.BOOLEAN,
          align: REPORT_COLUMN_ALIGN.CENTER,
          sortable: true,
        },
        {
          key: "currency",
          label: "Currency",
          type: REPORT_COLUMN_TYPE.STRING,
          align: REPORT_COLUMN_ALIGN.CENTER,
          sortable: true,
        },
        {
          key: "avgAmountCents",
          label: "Avg Amount",
          type: REPORT_COLUMN_TYPE.MONEY,
          currencyKey: "currency",
          align: REPORT_COLUMN_ALIGN.RIGHT,
          sortable: true,
        },
        {
          key: "maxExpenseDate",
          label: "Max Expense Date",
          type: REPORT_COLUMN_TYPE.DATE,
          align: REPORT_COLUMN_ALIGN.LEFT,
          sortable: true,
        },
      ]);
    });

    it("derives active filter values and nulls for empty or whitespace inputs", () => {
      const empty = deriveReportFilters({
        schemaVersion: 1,
        dataset: REPORT_DATASET.EXPENSE_REPORTS,
        timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
        groupBy: [],
        metrics: [],
        sort: {
          field: REPORT_SORT_FIELD.EXPENSE_DATE,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
        filters: {
          categories: ["  ", ""],
          paidByIds: [],
          search: "   ",
        },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          },
          {
            key: "paidByIds",
            label: "Paid By",
            control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
          },
          {
            key: "splitMethods",
            label: "Split Method",
            control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          },
          {
            key: "isLocked",
            label: "Locked Only",
            control: REPORT_FILTER_CONTROL.BOOLEAN,
          },
          {
            key: "search",
            label: "Description",
            control: REPORT_FILTER_CONTROL.SEARCH,
          },
        ],
      });
      expect(empty).toEqual([
        {
          key: "categories",
          label: "Categories",
          control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          activeValue: null,
        },
        {
          key: "paidByIds",
          label: "Paid By",
          control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
          activeValue: null,
        },
        {
          key: "splitMethods",
          label: "Split Method",
          control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          activeValue: null,
        },
        {
          key: "isLocked",
          label: "Locked Only",
          control: REPORT_FILTER_CONTROL.BOOLEAN,
          activeBoolean: null,
        },
        {
          key: "search",
          label: "Description",
          control: REPORT_FILTER_CONTROL.SEARCH,
          activeValue: null,
        },
      ]);

      const populated = deriveReportFilters({
        schemaVersion: 1,
        dataset: REPORT_DATASET.EXPENSE_REPORTS,
        timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
        groupBy: [],
        metrics: [],
        sort: {
          field: REPORT_SORT_FIELD.EXPENSE_DATE,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
        filters: {
          categories: ["Food", " Travel "],
          paidByIds: ["u-1", "u-2"],
          splitMethods: ["EQUAL"],
          isLocked: true,
          search: " coffee ",
        },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          },
          {
            key: "paidByIds",
            label: "Paid By",
            control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
          },
          {
            key: "splitMethods",
            label: "Split Method",
            control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          },
          {
            key: "isLocked",
            label: "Locked Only",
            control: REPORT_FILTER_CONTROL.BOOLEAN,
          },
          {
            key: "search",
            label: "Description",
            control: REPORT_FILTER_CONTROL.SEARCH,
          },
        ],
      });
      expect(populated.map((f) => f.activeValue ?? f.activeBoolean)).toEqual([
        "Food, Travel",
        "u-1, u-2",
        "EQUAL",
        true,
        "coffee",
      ]);
    });
  });
});
