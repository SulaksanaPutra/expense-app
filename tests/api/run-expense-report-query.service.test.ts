import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, DatabaseOperationError } from "@/lib/errors";
import {
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  SPLIT_METHOD,
  TRANSACTION_ERROR_CODES,
  TRANSACTION_RPC_NAME,
} from "@/types";

const rpcMock = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  authSession: {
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

  it("forwards filters, grouping, sorting, and export flag to run_expense_report_query and maps the response", async () => {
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
        p_page: 2,
        p_page_size: 50,
        p_export: true,
        p_date_from: null,
        p_date_to: null,
        p_search_fields: null,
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
    });
  });

  it("applies safe defaults and clamps page and pageSize bounds", async () => {
    rpcMock.mockResolvedValue({
      rows: [],
      total_count: 0,
      truncated: false,
      last_synced_at: null,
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
        p_page: 1,
        p_page_size: 100,
        p_export: false,
        p_date_from: null,
        p_date_to: null,
        p_search_fields: null,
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

    await expect(transactionsService.runExpenseReportQuery()).rejects.toSatisfy(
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
