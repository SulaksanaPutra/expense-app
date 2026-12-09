import { z } from "zod";
import {
  ReportOutboxRunResource,
  type RunReportOutboxCronResponse,
} from "@/dto/report-outbox";
import { AccessDeniedError } from "@/lib/errors";
import { partitionOutboxBatch } from "@/lib/report-outbox";
import { safeCompareSecret } from "@/lib/security/timing-safe";
import { parseInput } from "@/lib/validation";
import { expenseReportsService } from "@/services/expense-reports.service";
import { reportOutboxService } from "@/services/report-outbox.service";
import { transactionsService } from "@/services/transactions.service";

async function runCron(
  rawInput: unknown = {},
): Promise<RunReportOutboxCronResponse> {
  const request = parseInput(
    z.object({
      bearerToken: z.string().nullable().optional(),
      batchSize: z.coerce.number().int().positive().max(500).optional(),
      leaseTimeoutSeconds: z.coerce
        .number()
        .int()
        .positive()
        .max(3600)
        .optional(),
    }),
    rawInput,
  );

  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  const bearerToken = request.bearerToken?.trim() ?? "";
  if (
    !cronSecret ||
    !bearerToken ||
    !safeCompareSecret(bearerToken, cronSecret)
  ) {
    throw new AccessDeniedError({ code: "INVALID_CRON_SECRET" });
  }

  const events = await transactionsService.claimReportOutboxBatch({
    p_batch_size: request.batchSize ?? 100,
    p_lease_timeout_seconds: request.leaseTimeoutSeconds ?? 300,
  });

  if (events.length === 0) {
    return {
      data: ReportOutboxRunResource.from({
        claimedCount: 0,
        processedCount: 0,
        failedCount: 0,
        upsertedCount: 0,
        deletedCount: 0,
        lockedCount: 0,
        lastSyncedAt: null,
      }),
    };
  }

  const syncedAt = new Date().toISOString();
  const {
    upsertRows,
    deleteIds,
    lockIds,
    succeededIds,
    failedIds,
    failedMessages,
  } = partitionOutboxBatch(events, syncedAt);

  if (upsertRows.length > 0) {
    await expenseReportsService.upsertProjection(upsertRows);
  }
  if (deleteIds.length > 0) {
    await expenseReportsService.deleteByExpenseIds(deleteIds);
  }
  if (lockIds.length > 0) {
    await expenseReportsService.lockByExpenseIds(lockIds, syncedAt);
  }

  if (succeededIds.length > 0) {
    await reportOutboxService.markProcessed(succeededIds, syncedAt);
  }
  if (failedIds.length > 0) {
    await reportOutboxService.markFailed(
      failedIds,
      failedMessages.join("; "),
    );
  }

  return {
    data: ReportOutboxRunResource.from({
      claimedCount: events.length,
      processedCount: succeededIds.length,
      failedCount: failedIds.length,
      upsertedCount: upsertRows.length,
      deletedCount: deleteIds.length,
      lockedCount: lockIds.length,
      lastSyncedAt: succeededIds.length > 0 ? syncedAt : null,
    }),
  };
}

export const reportOutboxController = {
  runCron,
};
