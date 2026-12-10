import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  REPORT_OUTBOX_EVENT_TYPE,
  REPORT_OUTBOX_STATUS,
  SPLIT_METHOD,
} from "@/types";

const {
  claimReportOutboxBatchMock,
  upsertProjectionMock,
  markProcessedMock,
} = vi.hoisted(() => ({
  claimReportOutboxBatchMock: vi.fn(),
  upsertProjectionMock: vi.fn(),
  markProcessedMock: vi.fn(),
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    claimReportOutboxBatch: claimReportOutboxBatchMock,
  },
}));

vi.mock("@/services/expense-reports.service", () => ({
  expenseReportsService: {
    upsertProjection: upsertProjectionMock,
  },
}));

vi.mock("@/services/report-outbox.service", () => ({
  reportOutboxService: {
    markProcessed: markProcessedMock,
    markFailed: vi.fn(),
  },
}));

import { reportOutboxController } from "@/controllers/report-outbox.controller";

const GRP_AUTO = "11111111-1111-4111-8111-111111111101";
const U_ALEX = "22222222-2222-4222-8222-222222222201";
const TS = "2026-12-01T00:00:00.000Z";

describe("Issue #116 — Report Outbox Cron Controller", () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret-116";
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  it("executes reportOutboxController.runCron with valid CRON_SECRET", async () => {
    claimReportOutboxBatchMock.mockResolvedValueOnce([
      {
        id: 1,
        event_type: REPORT_OUTBOX_EVENT_TYPE.EXPENSE_CREATED,
        payload: {
          expense_id: "55555555-5555-4555-8555-555555555501",
          group_id: GRP_AUTO,
          cycle_slug: "2026-11",
          expense_date: "2026-11-10T12:00:00.000Z",
          description: "Groceries",
          category: "Food",
          paid_by: U_ALEX,
          amount_cents: 9000,
          currency: "USD",
          split_method: SPLIT_METHOD.EQUAL,
          is_locked: false,
        },
        status: REPORT_OUTBOX_STATUS.PROCESSING,
        claimed_at: TS,
        created_at: TS,
        processed_at: null,
        last_error: null,
      },
    ]);
    upsertProjectionMock.mockResolvedValueOnce(undefined);
    markProcessedMock.mockResolvedValueOnce(undefined);

    const okRes = await reportOutboxController.runCron({
      bearerToken: "test-cron-secret-116",
      batchSize: 25,
    });
    expect(okRes.data.claimedCount).toBe(1);
    expect(okRes.data.processedCount).toBe(1);
    expect(okRes.data.failedCount).toBe(0);
  });
});
