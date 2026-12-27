import { describe, expect, it, vi } from "vitest";
import {
  REPORT_DATASET_REGISTRY,
  deriveReportColumns,
  type ReportSpec,
} from "@/lib/transform/report-dataset-registry";
import {
  executeLiveReportQuery,
  type LiveReportQueryDeps,
} from "@/lib/transform/report-live-execution";
import { createDefaultReportSpec } from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import { evaluateInternalReportTurn } from "@/app/(app)/reports/utils/ai-report-internal";
import { formatQuickReportSummary } from "@/utils/report-summary";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  REPORT_DATASET,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
} from "@/types";

const GROUP_ID = "00000000-0000-4000-8000-000000000101";
const USER_ID = "00000000-0000-4000-8000-000000000001";

function makeBaseSpec(overrides: Partial<ReportSpec> = {}): ReportSpec {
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

describe("groupBy: [] scalar aggregate vs itemized fallback", () => {
  it("returns scalar aggregate columns when groupBy is empty and metrics are non-empty", () => {
    const columns = deriveReportColumns(
      makeBaseSpec({
        groupBy: [],
        metrics: [REPORT_METRIC.SUM_AMOUNT],
      }),
    );

    expect(columns.map((c) => c.key)).toEqual(["currency", "sumAmountCents"]);
  });

  it("preserves ITEMIZED_EXPENSE_REPORT_COLUMNS fallback when groupBy and metrics are both empty", () => {
    const columns = deriveReportColumns(
      makeBaseSpec({
        groupBy: [],
        metrics: [],
      }),
    );

    expect(columns.map((c) => c.key)).toEqual(
      REPORT_DATASET_REGISTRY[REPORT_DATASET.EXPENSE_REPORTS].columns.map(
        (c) => c.key,
      ),
    );
  });

  it("evaluates 'Total spend this month' as a scalar SUM_AMOUNT spec with empty groupBy and no stale itemized columns", () => {
    const result = evaluateInternalReportTurn({
      message: "Total spend this month",
      currentSpec: createDefaultReportSpec(),
      anchorCycleSlug: "2026-12",
      mode: "QUICK_CHAT",
    });

    expect(result.outcome).toBe("HANDLED");
    expect(result.spec?.groupBy).toEqual([]);
    expect(result.spec?.metrics).toEqual([REPORT_METRIC.SUM_AMOUNT]);
    expect(result.spec?.timeWindow).toBe(REPORT_TIME_WINDOW.SINGLE_CYCLE);
    expect(result.spec?.columns).toBeUndefined();
    expect(result.spec?.sort.field).toBe(REPORT_SORT_FIELD.SUM_AMOUNT);
    expect(result.suggestedName).toBe("Expense Summary");
  });

  it("aggregates itemized RPC rows into 1 summary row per currency in executeLiveReportQuery", async () => {
    const runExpenseReportQuery = vi.fn(async () => ({
      rows: [
        {
          expense_id: "exp-1",
          amount_cents: 2000,
          currency: "USD",
          expense_date: "2026-12-28",
          is_locked: false,
        },
        {
          expense_id: "exp-2",
          amount_cents: 206200,
          currency: "USD",
          expense_date: "2026-12-10",
          is_locked: true,
        },
      ],
      totalCount: 2,
      truncated: false,
      lastSyncedAt: "2026-12-28T00:00:00Z",
    }));

    const deps: LiveReportQueryDeps = {
      getByGroupAndUser: vi.fn(async () => ({
        group_id: GROUP_ID,
        user_id: USER_ID,
        role: MEMBER_ROLE.MEMBER,
        status: MEMBER_STATUS.ACTIVE,
        share_percentage: 50,
        share_units: 1,
        joined_at: "2026-01-01T00:00:00Z",
      })),
      listMembersByUser: vi.fn(async () => []),
      listUsersByIds: vi.fn(async () => []),
      runExpenseReportQuery,
    };

    const response = await executeLiveReportQuery(
      USER_ID,
      makeBaseSpec({
        groupBy: [],
        metrics: [REPORT_METRIC.SUM_AMOUNT],
      }),
      {
        groupId: GROUP_ID,
        cycleSlug: "2026-12",
        exportAll: false,
      },
      deps,
    );

    expect(runExpenseReportQuery).toHaveBeenCalledWith(
      expect.objectContaining({ exportAll: true }),
    );
    expect(response.data.columns.map((c) => c.key)).toEqual([
      "currency",
      "sumAmountCents",
    ]);
    expect(response.data.rows).toHaveLength(1);
    expect(response.data.rows[0]).toMatchObject({
      rowKey: "summary:USD",
      currency: "USD",
      sumAmountCents: 208200,
      count: 2,
      lockState: "PARTIAL",
    });
    expect(response.meta?.totalCount).toBe(1);
  });

  it("never labels ungrouped or non-amount-sorted summaries with Top or Lowest prefixes", () => {
    const scalarSummary = formatQuickReportSummary({
      rows: [{ currency: "USD", sumAmountCents: 208200, count: 5 }],
      totalCount: 1,
      cycleSlug: "2026-12",
      timeWindow: "SINGLE_CYCLE",
      groupBy: [],
      sortField: "SUM_AMOUNT",
      sortDirection: "DESC",
    });
    expect(scalarSummary).toBe(
      "Total spending was $2,082.00 in December 2026 (5 expenses).",
    );
    expect(scalarSummary).not.toMatch(/\b(?:Top|Lowest)\b/);

    const itemizedSummary = formatQuickReportSummary({
      rows: [
        { currency: "USD", amountCents: 2000, paidById: "usr-1" },
        { currency: "USD", amountCents: 206200, paidById: "usr-2" },
      ],
      totalCount: 2,
      cycleSlug: "2026-12",
      timeWindow: "SINGLE_CYCLE",
      groupBy: [],
      sortField: "expense_date",
      sortDirection: "DESC",
      entities: [
        { entityType: "USER", id: "usr-1", label: "Jordan Doe" },
        { entityType: "USER", id: "usr-2", label: "Alex Lee" },
      ],
    });
    expect(itemizedSummary).toBe(
      "Total spending was $2,082.00 across 2 results in December 2026.",
    );
    expect(itemizedSummary).not.toMatch(/\b(?:Top|Lowest)\b/);
  });
});
