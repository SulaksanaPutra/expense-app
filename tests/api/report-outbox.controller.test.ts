import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { processBatchAtomicMock } = vi.hoisted(() => ({
  processBatchAtomicMock: vi.fn(),
}));

vi.mock("@/services/report-outbox.service", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/report-outbox.service")>();
  return {
    reportOutboxService: {
      ...actual.reportOutboxService,
      processBatchAtomic: processBatchAtomicMock,
    },
  };
});

import { reportOutboxController } from "@/controllers/report-outbox.controller";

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
    processBatchAtomicMock.mockResolvedValueOnce({
      claimedCount: 1,
      processedCount: 1,
      failedCount: 0,
      upsertedCount: 1,
      deletedCount: 0,
      lockedCount: 0,
      lastSyncedAt: TS,
    });

    const okRes = await reportOutboxController.runCron({
      bearerToken: "test-cron-secret-116",
      batchSize: 25,
    });
    expect(processBatchAtomicMock).toHaveBeenCalledWith({
      batchSize: 25,
      leaseTimeoutSeconds: 300,
    });
    expect(okRes.data.claimedCount).toBe(1);
    expect(okRes.data.processedCount).toBe(1);
    expect(okRes.data.failedCount).toBe(0);
    expect(okRes.data.lastSyncedAt).toBe(TS);
  });
});
