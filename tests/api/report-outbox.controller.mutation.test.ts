import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { REPORT_OUTBOX_ERROR_CODES } from "@/types";

const { processBatchAtomicMock, safeCompareSecretMock } = vi.hoisted(() => ({
  processBatchAtomicMock: vi.fn(),
  safeCompareSecretMock: vi.fn((provided: string, expected: string) =>
    Boolean(provided && expected && provided === expected),
  ),
}));

vi.mock("@/services/report-outbox.service", () => ({
  reportOutboxService: {
    processBatchAtomic: processBatchAtomicMock,
    safeCompareSecret: safeCompareSecretMock,
  },
}));

import { reportOutboxController } from "@/controllers/report-outbox.controller";

const TS = "2026-12-01T00:00:00.000Z";

const MOCK_RUN = {
  claimedCount: 2,
  processedCount: 2,
  failedCount: 0,
  upsertedCount: 2,
  deletedCount: 0,
  lockedCount: 0,
  lastSyncedAt: TS,
};

describe("reportOutboxController mutation coverage", () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "  secret-token-304  ";
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  it("trims CRON_SECRET and bearerToken and applies default batchSize=100 and leaseTimeoutSeconds=300", async () => {
    processBatchAtomicMock.mockResolvedValueOnce(MOCK_RUN);

    const res = await reportOutboxController.runCron({
      bearerToken: "  secret-token-304  ",
    });

    expect(safeCompareSecretMock).toHaveBeenCalledWith(
      "secret-token-304",
      "secret-token-304",
    );
    expect(processBatchAtomicMock).toHaveBeenCalledWith({
      batchSize: 100,
      leaseTimeoutSeconds: 300,
    });
    expect(res.data.claimedCount).toBe(2);
    expect(res.data.lastSyncedAt).toBe(TS);
  });

  it("accepts boundary batchSize=500 and leaseTimeoutSeconds=3600", async () => {
    processBatchAtomicMock.mockResolvedValueOnce(MOCK_RUN);

    await reportOutboxController.runCron({
      bearerToken: "secret-token-304",
      batchSize: "500",
      leaseTimeoutSeconds: "3600",
    });

    expect(processBatchAtomicMock).toHaveBeenCalledWith({
      batchSize: 500,
      leaseTimeoutSeconds: 3600,
    });
  });

  it("throws AccessDeniedError without calling safeCompareSecret when CRON_SECRET is missing or blank", async () => {
    delete process.env.CRON_SECRET;
    await expect(
      reportOutboxController.runCron({ bearerToken: "secret-token-304" }),
    ).rejects.toMatchObject({
      details: { code: REPORT_OUTBOX_ERROR_CODES.INVALID_CRON_SECRET },
    });

    process.env.CRON_SECRET = "   ";
    await expect(
      reportOutboxController.runCron({ bearerToken: "secret-token-304" }),
    ).rejects.toThrow(AccessDeniedError);
    expect(safeCompareSecretMock).not.toHaveBeenCalled();
    expect(processBatchAtomicMock).not.toHaveBeenCalled();
  });

  it("throws AccessDeniedError without calling safeCompareSecret when bearerToken is missing, null, or blank, and calls it on mismatch", async () => {
    await expect(reportOutboxController.runCron()).rejects.toThrow(
      AccessDeniedError,
    );
    await expect(
      reportOutboxController.runCron({ bearerToken: null }),
    ).rejects.toThrow(AccessDeniedError);
    await expect(
      reportOutboxController.runCron({ bearerToken: "   " }),
    ).rejects.toThrow(AccessDeniedError);
    expect(safeCompareSecretMock).not.toHaveBeenCalled();

    await expect(
      reportOutboxController.runCron({ bearerToken: "wrong" }),
    ).rejects.toMatchObject({
      details: { code: REPORT_OUTBOX_ERROR_CODES.INVALID_CRON_SECRET },
    });
    expect(safeCompareSecretMock).toHaveBeenCalledWith(
      "wrong",
      "secret-token-304",
    );
    expect(processBatchAtomicMock).not.toHaveBeenCalled();
  });

  it("rejects out-of-range batchSize and leaseTimeoutSeconds", async () => {
    for (const bad of [
      { bearerToken: "secret-token-304", batchSize: 0 },
      { bearerToken: "secret-token-304", batchSize: 501 },
      { bearerToken: "secret-token-304", batchSize: 1.5 },
      { bearerToken: "secret-token-304", leaseTimeoutSeconds: 0 },
      { bearerToken: "secret-token-304", leaseTimeoutSeconds: 3601 },
      { bearerToken: "secret-token-304", leaseTimeoutSeconds: 2.5 },
    ]) {
      await expect(reportOutboxController.runCron(bad)).rejects.toThrow(
        ValidationError,
      );
    }
  });
});
