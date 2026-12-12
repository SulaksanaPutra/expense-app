import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
} from "@/lib/errors";
import {
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  SPLIT_METHOD,
  TRANSACTION_ERROR_CODES,
  TRANSACTION_RPC_NAME,
} from "@/types";

const rpcMock = vi.fn();

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: vi.fn(async () => ({
      rpc: rpcMock,
    })),
  },
}));

import { transactionsService } from "@/services/transactions.service";

describe("transactionsService.runExpenseReportQuery", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("forwards filters, grouping, sorting, KPIs, and export flag to run_expense_report_query and maps the response", async () => {
    rpcMock.mockResolvedValueOnce({
      rows: [
        {
          category: "Groceries",
          currency: "USD",
          sum_amount_cents: 10000,
          expense_count: 2,
          avg_amount_cents: 5000,
          max_expense_date: "2026-11-18T12:00:00Z",
          lock_state: "PARTIAL",
        },
      ],
      total_count: 1,
      truncated: false,
      last_synced_at: "2026-11-18T12:05:00Z",
      summary: [
        {
          kpi_key: "TOTAL_SPEND",
          currency: "USD",
          amount_cents: 10000,
          count: 2,
          locked_count: null,
          total_count: null,
          percentage: null,
          entity_id: null,
          other_currency_count: 0,
        },
        {
          kpi_key: "LOCK_COVERAGE",
          currency: null,
          amount_cents: null,
          count: 1,
          locked_count: 1,
          total_count: 2,
          percentage: 50,
          entity_id: null,
          other_currency_count: null,
        },
      ],
    });

    const result = await transactionsService.runExpenseReportQuery({
      groupIds: ["grp-1"],
      cycleSlugs: ["2026-11"],
      categories: ["Groceries"],
      paidByIds: ["usr-1"],
      splitMethods: [SPLIT_METHOD.EQUAL, SPLIT_METHOD.EXACT],
      isLocked: null,
      description: "Trader",
      groupBy: [REPORT_GROUP_BY.CATEGORY],
      metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
      sortField: REPORT_SORT_FIELD.SUM_AMOUNT,
      sortDirection: REPORT_SORT_DIRECTION.DESC,
      kpis: [REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.LOCK_COVERAGE],
      page: 2,
      pageSize: 50,
      exportAll: true,
    });

    expect(rpcMock).toHaveBeenCalledWith(
      TRANSACTION_RPC_NAME.RUN_EXPENSE_REPORT_QUERY,
      {
        p_group_ids: ["grp-1"],
        p_cycle_slugs: ["2026-11"],
        p_categories: ["Groceries"],
        p_paid_by_ids: ["usr-1"],
        p_split_methods: ["EQUAL", "EXACT"],
        p_is_locked: null,
        p_description: "Trader",
        p_group_by: ["category"],
        p_metrics: ["SUM_AMOUNT", "COUNT"],
        p_sort_field: "SUM_AMOUNT",
        p_sort_direction: "DESC",
        p_kpis: ["TOTAL_SPEND", "LOCK_COVERAGE"],
        p_page: 2,
        p_page_size: 50,
        p_export: true,
      },
    );

    expect(result).toEqual({
      rows: [
        {
          category: "Groceries",
          currency: "USD",
          sum_amount_cents: 10000,
          expense_count: 2,
          avg_amount_cents: 5000,
          max_expense_date: "2026-11-18T12:00:00Z",
          lock_state: "PARTIAL",
        },
      ],
      totalCount: 1,
      truncated: false,
      lastSyncedAt: "2026-11-18T12:05:00Z",
      summary: [
        {
          kpiKey: "TOTAL_SPEND",
          currency: "USD",
          amountCents: 10000,
          count: 2,
          lockedCount: null,
          totalCount: null,
          percentage: null,
          entityId: null,
          otherCurrencyCount: 0,
        },
        {
          kpiKey: "LOCK_COVERAGE",
          currency: null,
          amountCents: null,
          count: 1,
          lockedCount: 1,
          totalCount: 2,
          percentage: 50,
          entityId: null,
          otherCurrencyCount: null,
        },
      ],
    });
  });

  it("applies safe defaults and clamps page and pageSize bounds", async () => {
    rpcMock.mockResolvedValue({
      rows: [],
      total_count: 0,
      truncated: false,
      last_synced_at: null,
      summary: [],
    });

    await transactionsService.runExpenseReportQuery({
      page: -3,
      pageSize: 999,
    });

    expect(rpcMock).toHaveBeenNthCalledWith(
      1,
      TRANSACTION_RPC_NAME.RUN_EXPENSE_REPORT_QUERY,
      {
        p_group_ids: null,
        p_cycle_slugs: null,
        p_categories: null,
        p_paid_by_ids: null,
        p_split_methods: null,
        p_is_locked: null,
        p_description: null,
        p_group_by: [],
        p_metrics: ["SUM_AMOUNT", "COUNT"],
        p_sort_field: "expense_date",
        p_sort_direction: "DESC",
        p_kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"],
        p_page: 1,
        p_page_size: 100,
        p_export: false,
      },
    );

    await transactionsService.runExpenseReportQuery({
      splitMethods: [],
      groupBy: [REPORT_GROUP_BY.PAID_BY],
      page: 0,
      pageSize: 0,
    });

    expect(rpcMock).toHaveBeenNthCalledWith(
      2,
      TRANSACTION_RPC_NAME.RUN_EXPENSE_REPORT_QUERY,
      expect.objectContaining({
        p_split_methods: null,
        p_group_by: ["paid_by"],
        p_sort_field: "SUM_AMOUNT",
        p_page: 1,
        p_page_size: 1,
      }),
    );
  });

  it("throws DatabaseOperationError when the RPC returns a malformed or null payload", async () => {
    rpcMock.mockResolvedValueOnce(null);

    await expect(
      transactionsService.runExpenseReportQuery(),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof DatabaseOperationError &&
        err.details?.code === TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED,
    );
  });

  it("propagates domain errors thrown by the wrapped Supabase client", async () => {
    rpcMock.mockRejectedValueOnce(new AccessDeniedError({ code: "42501" }));

    await expect(
      transactionsService.runExpenseReportQuery({ groupIds: ["grp-foreign"] }),
    ).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
