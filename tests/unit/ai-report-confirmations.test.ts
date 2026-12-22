import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportSpecRequest } from "@/dto/report-templates";
import {
  REPORT_DATASET,
  REPORT_FILTER_CONTROL,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
} from "@/types";
import {
  AI_REPORT_INTERNAL_OUTCOME,
  AI_REPORT_PENDING_ACTION,
  type AiReportCooldownState,
  type AiReportPendingAction,
} from "@/utils/ai-report-ui-types";
import { evaluateInternalReportTurn } from "@/app/(app)/reports/utils/ai-report-internal";
import {
  REPORT_FALLBACK_REASON,
  REPORT_RESPONSE_SOURCE,
  isReportLiveCooldownActive,
  probeReportLiveAi,
  sendReportBuilderMessage,
} from "@/app/(app)/reports/utils/ai-report-client";

const ANCHOR_CYCLE = "2026-12";
const BASE_NOW_MS = 1_700_000_000_000;
const PAYERS = [{ id: "payer-alex-1", label: "Alex Rivera" }];

function makeBaseSpec(
  overrides: Partial<ReportSpecRequest> = {},
): ReportSpecRequest {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [],
    filters: {},
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
  };
}

function makeCooldown(
  nowMs: number = BASE_NOW_MS,
  offsetMs: number = 60_000,
): AiReportCooldownState {
  return {
    untilMs: nowMs + offsetMs,
    reason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
  };
}

function createJsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type ConfirmationCaseCategory =
  | "MULTI_TURN_DATE_FILTER"
  | "MULTI_TURN_ADD_COLUMN"
  | "MULTI_TURN_REMOVE_COLUMN"
  | "MULTI_TURN_REMOVE_FILTER"
  | "MULTI_TURN_ADD_FILTER"
  | "DESTRUCTIVE_RESET"
  | "DATE_VALIDATION_GUARD"
  | "OFFLINE_RECOVERY";

interface ConfirmationCase {
  id: string;
  category: ConfirmationCaseCategory;
  sequenceKey: string;
  description: string;
  run: () => Promise<void> | void;
}

const CONFIRMATION_CASES: readonly ConfirmationCase[] = [
  {
    id: "CONF-R01",
    category: "MULTI_TURN_DATE_FILTER",
    sequenceKey: "add filter expense date -> Date range",
    description:
      "Clarifies expense date filter type and confirms DATE_RANGE control on follow-up",
    run: () => {
      const base = makeBaseSpec();
      const first = evaluateInternalReportTurn({
        message: "add filter expense date",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.spec).toBeNull();
      expect(first.quickChips).toEqual(["Single date", "Date range"]);

      const second = evaluateInternalReportTurn({
        message: "Date range",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls).toEqual([
        {
          key: "expenseDate",
          label: "Expense Date",
          control: REPORT_FILTER_CONTROL.DATE_RANGE,
        },
      ]);
      expect(second.assistantMessage).toContain("Date Range");
    },
  },
  {
    id: "CONF-R02",
    category: "MULTI_TURN_DATE_FILTER",
    sequenceKey: "add filter expense date -> Single date",
    description:
      "Clarifies expense date filter type and confirms DATE control on follow-up",
    run: () => {
      const base = makeBaseSpec();
      const first = evaluateInternalReportTurn({
        message: "add filter expense date",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.quickChips).toContain("Single date");

      const second = evaluateInternalReportTurn({
        message: "Single date",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls).toEqual([
        {
          key: "expenseDate",
          label: "Expense Date",
          control: REPORT_FILTER_CONTROL.DATE,
        },
      ]);
      expect(second.assistantMessage).toContain("Single Date");
    },
  },
  {
    id: "CONF-R03",
    category: "MULTI_TURN_ADD_COLUMN",
    sequenceKey: "add column -> Paid By",
    description:
      "Prompts for column choice and confirms Paid By adds paidById column",
    run: () => {
      const base = makeBaseSpec({ columns: ["expenseDate", "amountCents"] });
      const first = evaluateInternalReportTurn({
        message: "add column",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.ADD_COLUMN);
      expect(first.quickChips).toContain("Paid By");

      const second = evaluateInternalReportTurn({
        message: "Paid By",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.columns).toContain("paidById");
      expect(second.changeSummary).toContain("Paid By");
    },
  },
  {
    id: "CONF-R04",
    category: "MULTI_TURN_ADD_COLUMN",
    sequenceKey: "add column -> Split Method",
    description:
      "Prompts for column choice and confirms Split Method adds splitMethod column",
    run: () => {
      const base = makeBaseSpec({ columns: ["expenseDate", "amountCents"] });
      const first = evaluateInternalReportTurn({
        message: "add column",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.ADD_COLUMN);
      expect(first.quickChips).toContain("Split Method");

      const second = evaluateInternalReportTurn({
        message: "Split Method",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.columns).toContain("splitMethod");
      expect(second.changeSummary).toContain("Split Method");
    },
  },
  {
    id: "CONF-R05",
    category: "MULTI_TURN_ADD_COLUMN",
    sequenceKey: "add column -> Category",
    description:
      "Prompts for column choice and confirms Category adds category column",
    run: () => {
      const base = makeBaseSpec({ columns: ["expenseDate", "amountCents"] });
      const first = evaluateInternalReportTurn({
        message: "add column",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.ADD_COLUMN);
      expect(first.quickChips).toContain("Category");

      const second = evaluateInternalReportTurn({
        message: "Category",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.columns).toContain("category");
      expect(second.changeSummary).toContain("Category");
    },
  },
  {
    id: "CONF-R06",
    category: "MULTI_TURN_REMOVE_COLUMN",
    sequenceKey: "remove column -> Description",
    description:
      "Prompts for column to remove and confirms Description is removed",
    run: () => {
      const base = makeBaseSpec({
        columns: ["expenseDate", "description", "amountCents"],
      });
      const first = evaluateInternalReportTurn({
        message: "remove column",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.REMOVE_COLUMN);
      expect(first.quickChips).toContain("Description");

      const second = evaluateInternalReportTurn({
        message: "Description",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.columns).not.toContain("description");
      expect(second.spec?.columns).toEqual(["expenseDate", "amountCents"]);
    },
  },
  {
    id: "CONF-R07",
    category: "MULTI_TURN_REMOVE_COLUMN",
    sequenceKey: "remove column -> Split Method",
    description:
      "Prompts for column to remove and confirms Split Method is removed",
    run: () => {
      const base = makeBaseSpec({
        columns: ["expenseDate", "splitMethod", "amountCents"],
      });
      const first = evaluateInternalReportTurn({
        message: "remove column",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.REMOVE_COLUMN);
      expect(first.quickChips).toContain("Split Method");

      const second = evaluateInternalReportTurn({
        message: "Split Method",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.columns).not.toContain("splitMethod");
      expect(second.spec?.columns).toEqual(["expenseDate", "amountCents"]);
    },
  },
  {
    id: "CONF-R08",
    category: "MULTI_TURN_REMOVE_FILTER",
    sequenceKey: "remove filter -> Remove Expense Date",
    description:
      "Prompts for filter to remove and clears expenseDate control and date values",
    run: () => {
      const base = makeBaseSpec({
        filters: { dateFrom: "2026-12-01", dateTo: "2026-12-10" },
        filterControls: [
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
        ],
      });
      const first = evaluateInternalReportTurn({
        message: "remove filter",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.REMOVE_FILTER);
      expect(first.quickChips).toContain("Remove Expense Date");

      const second = evaluateInternalReportTurn({
        message: "Remove Expense Date",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls.map((c) => c.key)).toEqual([
        "categories",
      ]);
      expect(second.spec?.filters.dateFrom).toBeUndefined();
      expect(second.spec?.filters.dateTo).toBeUndefined();
    },
  },
  {
    id: "CONF-R09",
    category: "MULTI_TURN_REMOVE_FILTER",
    sequenceKey: "remove filter -> Remove Categories",
    description:
      "Prompts for filter to remove and clears categories control and filter array",
    run: () => {
      const base = makeBaseSpec({
        filters: { categories: ["Dining & Social"] },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          },
          {
            key: "isLocked",
            label: "Locked Only",
            control: REPORT_FILTER_CONTROL.BOOLEAN,
          },
        ],
      });
      const first = evaluateInternalReportTurn({
        message: "remove filter",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.REMOVE_FILTER);
      expect(first.quickChips).toContain("Remove Categories");

      const second = evaluateInternalReportTurn({
        message: "Remove Categories",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls.map((c) => c.key)).toEqual([
        "isLocked",
      ]);
      expect(second.spec?.filters.categories).toBeUndefined();
    },
  },
  {
    id: "CONF-R10",
    category: "MULTI_TURN_REMOVE_FILTER",
    sequenceKey: "remove filter -> Remove Split Method",
    description:
      "Prompts for filter to remove and clears splitMethods control and filter array",
    run: () => {
      const base = makeBaseSpec({
        filters: { splitMethods: ["EQUAL"] },
        filterControls: [
          {
            key: "splitMethods",
            label: "Split Method",
            control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          },
        ],
      });
      const first = evaluateInternalReportTurn({
        message: "remove filter",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.REMOVE_FILTER);
      expect(first.quickChips).toContain("Remove Split Method");

      const second = evaluateInternalReportTurn({
        message: "Remove Split Method",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls).toEqual([]);
      expect(second.spec?.filters.splitMethods).toBeUndefined();
    },
  },
  {
    id: "CONF-R11",
    category: "MULTI_TURN_ADD_FILTER",
    sequenceKey: "add filter -> Category",
    description:
      "Prompts for filter field and confirms Category adds CATEGORY_MULTI_SELECT control",
    run: () => {
      const base = makeBaseSpec();
      const first = evaluateInternalReportTurn({
        message: "add filter",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.ADD_FILTER);
      expect(first.quickChips).toContain("Categories");

      const second = evaluateInternalReportTurn({
        message: "Category",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls).toEqual([
        {
          key: "categories",
          label: "Categories",
          control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
        },
      ]);
    },
  },
  {
    id: "CONF-R12",
    category: "MULTI_TURN_ADD_FILTER",
    sequenceKey: "add filter -> Paid By",
    description:
      "Prompts for filter field and confirms Paid By adds MEMBER_SELECT control",
    run: () => {
      const base = makeBaseSpec();
      const first = evaluateInternalReportTurn({
        message: "add filter",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.ADD_FILTER);
      expect(first.quickChips).toContain("Paid By");

      const second = evaluateInternalReportTurn({
        message: "Paid By",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls).toEqual([
        {
          key: "paidByIds",
          label: "Paid By",
          control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
        },
      ]);
    },
  },
  {
    id: "CONF-R13",
    category: "MULTI_TURN_ADD_FILTER",
    sequenceKey: "add filter -> Lock Status",
    description:
      "Prompts for filter field and confirms Lock Status adds BOOLEAN control",
    run: () => {
      const base = makeBaseSpec();
      const first = evaluateInternalReportTurn({
        message: "add filter",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(first.pendingAction).toBe(AI_REPORT_PENDING_ACTION.ADD_FILTER);
      expect(first.quickChips).toContain("Lock Status");

      const second = evaluateInternalReportTurn({
        message: "Lock Status",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: first.pendingAction as AiReportPendingAction,
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls).toEqual([
        {
          key: "isLocked",
          label: "Locked Only",
          control: REPORT_FILTER_CONTROL.BOOLEAN,
        },
      ]);
    },
  },
  {
    id: "CONF-R14",
    category: "DESTRUCTIVE_RESET",
    sequenceKey: "reset report",
    description:
      "Resets time window, grouping, metrics, filters, filterControls, and sort to defaults",
    run: () => {
      const modified = makeBaseSpec({
        timeWindow: REPORT_TIME_WINDOW.TRAILING_6_CYCLES,
        groupBy: ["category"],
        metrics: ["SUM_AMOUNT", "COUNT"],
        filters: { categories: ["Groceries"], isLocked: true },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          },
        ],
        sort: {
          field: REPORT_SORT_FIELD.SUM_AMOUNT,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      });
      const result = evaluateInternalReportTurn({
        message: "reset report",
        currentSpec: modified,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.timeWindow).toBe(REPORT_TIME_WINDOW.SINGLE_CYCLE);
      expect(result.spec?.groupBy).toEqual([]);
      expect(result.spec?.metrics).toEqual([]);
      expect(result.spec?.filters).toEqual({});
      expect(result.spec?.filterControls).toEqual([]);
      expect(result.spec?.sort).toEqual({
        field: REPORT_SORT_FIELD.EXPENSE_DATE,
        direction: REPORT_SORT_DIRECTION.DESC,
      });
      expect(result.assistantMessage).toContain("default settings");
    },
  },
  {
    id: "CONF-R15",
    category: "DESTRUCTIVE_RESET",
    sequenceKey: "start over",
    description: "Treats 'start over' as a full spec reset to defaults",
    run: () => {
      const modified = makeBaseSpec({
        timeWindow: REPORT_TIME_WINDOW.YEAR_TO_DATE,
        groupBy: ["paid_by"],
        metrics: ["SUM_AMOUNT"],
        filters: { splitMethods: ["EXACT"] },
        filterControls: [
          {
            key: "splitMethods",
            label: "Split Method",
            control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          },
        ],
      });
      const result = evaluateInternalReportTurn({
        message: "start over",
        currentSpec: modified,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.timeWindow).toBe(REPORT_TIME_WINDOW.SINGLE_CYCLE);
      expect(result.spec?.groupBy).toEqual([]);
      expect(result.spec?.filters).toEqual({});
      expect(result.spec?.filterControls).toEqual([]);
      expect(result.changeSummary).toContain("Reset report to defaults");
    },
  },
  {
    id: "CONF-R16",
    category: "DESTRUCTIVE_RESET",
    sequenceKey: "remove all filters",
    description:
      "Clears all filters and filterControls while preserving timeWindow and groupBy",
    run: () => {
      const modified = makeBaseSpec({
        timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
        groupBy: ["category"],
        metrics: ["SUM_AMOUNT"],
        filters: {
          categories: ["Dining & Social"],
          splitMethods: ["SHARES"],
          isLocked: false,
        },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          },
          {
            key: "splitMethods",
            label: "Split Method",
            control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          },
        ],
      });
      const result = evaluateInternalReportTurn({
        message: "remove all filters",
        currentSpec: modified,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filterControls).toEqual([]);
      expect(result.spec?.filters).toEqual({});
      expect(result.spec?.timeWindow).toBe(
        REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
      );
      expect(result.spec?.groupBy).toEqual(["category"]);
    },
  },
  {
    id: "CONF-R17",
    category: "DESTRUCTIVE_RESET",
    sequenceKey: "remove column description (last visible column)",
    description:
      "Blocks removing the last visible column and returns explanation message",
    run: () => {
      const singleCol = makeBaseSpec({ columns: ["description"] });
      const result = evaluateInternalReportTurn({
        message: "remove column description",
        currentSpec: singleCol,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.columns).toEqual(["description"]);
      expect(result.assistantMessage).toBe(
        "At least one column must remain visible on the report.",
      );
      expect(result.changeSummary).toBeNull();
    },
  },
  {
    id: "CONF-R18",
    category: "DATE_VALIDATION_GUARD",
    sequenceKey: "expenses on 2026-02-30",
    description:
      "Guards against impossible calendar date 2026-02-30 by returning CLARIFY",
    run: () => {
      const base = makeBaseSpec();
      const result = evaluateInternalReportTurn({
        message: "expenses on 2026-02-30",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(result.spec).toBeNull();
      expect(result.assistantMessage).toContain("2026-02-30");
      expect(result.assistantMessage).toContain("not a valid calendar date");
    },
  },
  {
    id: "CONF-R19",
    category: "DATE_VALIDATION_GUARD",
    sequenceKey: "expenses between 2026-12-20 and 2026-12-01",
    description:
      "Guards against reversed date range 2026-12-20 to 2026-12-01 with CLARIFY",
    run: () => {
      const base = makeBaseSpec();
      const result = evaluateInternalReportTurn({
        message: "expenses between 2026-12-20 and 2026-12-01",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(result.spec).toBeNull();
      expect(result.assistantMessage).toContain("after end date");
      expect(result.assistantMessage).toContain("2026-12-20");
      expect(result.assistantMessage).toContain("2026-12-01");
    },
  },
  {
    id: "CONF-R20",
    category: "DATE_VALIDATION_GUARD",
    sequenceKey: "expenses between 2026-12-01 and 2026-02-30",
    description:
      "Guards against invalid end date in range 2026-12-01 to 2026-02-30 with CLARIFY",
    run: () => {
      const base = makeBaseSpec();
      const result = evaluateInternalReportTurn({
        message: "expenses between 2026-12-01 and 2026-02-30",
        currentSpec: base,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(result.spec).toBeNull();
      expect(result.assistantMessage).toContain("2026-02-30");
      expect(result.assistantMessage).toContain("not a valid calendar date");
    },
  },
  {
    id: "CONF-R21",
    category: "OFFLINE_RECOVERY",
    sequenceKey: "offline-cooldown: add filter category",
    description:
      "Handles local filter confirmation during 503 cooldown and preserves fallbackReason",
    run: async () => {
      const cooldownState = makeCooldown();
      const result = await sendReportBuilderMessage({
        messages: [{ role: "user", content: "add filter category" }],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        now: () => BASE_NOW_MS,
        cooldownState,
      });

      expect(result).toMatchObject({
        ok: true,
        responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
        fallbackReason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        data: {
          status: "READY",
          spec: {
            filterControlTypes: {
              categories: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
            },
          },
        },
      });
      expect(isReportLiveCooldownActive(BASE_NOW_MS, cooldownState)).toBe(true);
    },
  },
  {
    id: "CONF-R22",
    category: "OFFLINE_RECOVERY",
    sequenceKey: "offline-cooldown: add column paidBy",
    description:
      "Handles local column confirmation during 503 cooldown and preserves fallbackReason",
    run: async () => {
      const cooldownState = makeCooldown();
      const result = await sendReportBuilderMessage({
        messages: [{ role: "user", content: "add column paidBy" }],
        currentSpec: makeBaseSpec({ columns: ["expenseDate", "amountCents"] }),
        anchorCycleSlug: ANCHOR_CYCLE,
        now: () => BASE_NOW_MS,
        cooldownState,
      });

      expect(result).toMatchObject({
        ok: true,
        responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
        fallbackReason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        data: {
          status: "READY",
          spec: {
            columns: expect.arrayContaining(["paidById"]),
          },
        },
      });
    },
  },
  {
    id: "CONF-R23",
    category: "OFFLINE_RECOVERY",
    sequenceKey: "offline-cooldown: reset report",
    description:
      "Handles local reset confirmation during 503 cooldown and preserves fallbackReason",
    run: async () => {
      const cooldownState = makeCooldown();
      const result = await sendReportBuilderMessage({
        messages: [{ role: "user", content: "reset report" }],
        currentSpec: makeBaseSpec({
          groupBy: ["category"],
          filters: { categories: ["Groceries"] },
        }),
        anchorCycleSlug: ANCHOR_CYCLE,
        now: () => BASE_NOW_MS,
        cooldownState,
      });

      expect(result).toMatchObject({
        ok: true,
        responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
        fallbackReason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        data: {
          status: "READY",
          spec: {
            groupBy: [],
            filterCategories: [],
          },
        },
      });
    },
  },
  {
    id: "CONF-R24",
    category: "OFFLINE_RECOVERY",
    sequenceKey: "probeReportLiveAi reconnect confirmation",
    description:
      "Clears cooldown only when status endpoint reports liveAvailable: true",
    run: async () => {
      const cooldownState = makeCooldown();
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          createJsonResponse(
            {
              data: {
                liveAvailable: false,
                reason: "ALL_MODELS_COOLING_DOWN",
              },
            },
            200,
          ),
        )
        .mockResolvedValueOnce(
          createJsonResponse({ data: { liveAvailable: true } }, 200),
        );
      vi.stubGlobal("fetch", mockFetch);

      const failedProbe = await probeReportLiveAi({
        now: () => BASE_NOW_MS,
        cooldownState,
        isOnline: () => true,
      });
      expect(failedProbe).toEqual({
        ok: false,
        reason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      });
      expect(isReportLiveCooldownActive(BASE_NOW_MS, cooldownState)).toBe(true);

      const okProbe = await probeReportLiveAi({
        now: () => BASE_NOW_MS + 1_000,
        cooldownState,
        isOnline: () => true,
      });
      expect(okProbe).toEqual({ ok: true });
      expect(
        isReportLiveCooldownActive(BASE_NOW_MS + 1_000, cooldownState),
      ).toBe(false);
    },
  },
  {
    id: "CONF-R25",
    category: "OFFLINE_RECOVERY",
    sequenceKey: "forceLive recovery confirmation",
    description:
      "Bypasses active cooldown with forceLive: true and clears cooldown on live Gemini response",
    run: async () => {
      const cooldownState = makeCooldown();
      const liveSpec = makeBaseSpec({
        groupBy: ["category"],
        metrics: ["SUM_AMOUNT"],
      });
      const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        createJsonResponse(
          {
            data: {
              status: "READY",
              assistantMessage: "Live AI recovered and updated the report.",
              suggestedName: "Live Spend",
              suggestedDescription: null,
              spec: {
                schemaVersion: 1,
                dataset: liveSpec.dataset,
                timeWindow: liveSpec.timeWindow,
                groupBy: ["category"],
                metrics: ["SUM_AMOUNT"],
                columns: [],
                filterDate: null,
                filterDateFrom: null,
                filterDateTo: null,
                filterCategories: [],
                filterPaidByIds: [],
                filterSplitMethods: [],
                filterIsLocked: null,
                filterSearch: null,
                filterControlTypes: {},
                filterSearchFields: [],
                sortField: liveSpec.sort.field,
                sortDirection: liveSpec.sort.direction,
              },
              resolvedEntities: [],
              clarificationCandidates: [],
              previewColumns: [],
              previewRows: [],
              previewFilters: [],
              previewEntities: [],
            },
          },
          200,
        ),
      );
      vi.stubGlobal("fetch", mockFetch);

      const result = await sendReportBuilderMessage({
        messages: [
          { role: "user", content: "give me spending insights by category" },
        ],
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        now: () => BASE_NOW_MS,
        cooldownState,
        isOnline: () => true,
        forceLive: true,
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({
        ok: true,
        responseSource: REPORT_RESPONSE_SOURCE.GEMINI,
        fallbackReason: null,
        data: {
          status: "READY",
          assistantMessage: "Live AI recovered and updated the report.",
        },
      });
      expect(isReportLiveCooldownActive(BASE_NOW_MS, cooldownState)).toBe(false);
    },
  },
];

describe("ai-report confirmation suite (CONF-R01 to CONF-R25)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("enforces exact count of 25 unique case IDs and unique prompt/sequence keys", () => {
    expect(CONFIRMATION_CASES).toHaveLength(25);
    expect(new Set(CONFIRMATION_CASES.map((c) => c.id)).size).toBe(25);
    expect(new Set(CONFIRMATION_CASES.map((c) => c.sequenceKey)).size).toBe(25);
  });

  it.each(CONFIRMATION_CASES)(
    "$id [$category]: $description",
    async (testCase) => {
      await testCase.run();
      expect(testCase.id).toMatch(/^CONF-R(?:0[1-9]|1[0-9]|2[0-5])$/);
    },
  );
});
