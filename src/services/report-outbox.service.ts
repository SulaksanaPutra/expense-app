import type {
  ProcessReportOutboxBatchAtomicOutput,
  ProcessReportOutboxBatchAtomicRequest,
} from "@/dto/transactions";
import { RecordNotFoundError } from "@/lib/errors";
import { safeCompareSecret } from "@/lib/security/timing-safe";
import { sessionService } from "@/services/session.service";
import {
  REPORT_OUTBOX_ERROR_CODES,
  REPORT_OUTBOX_STATUS,
  REPORT_OUTBOX_TABLE,
  TRANSACTION_RPC_NAME,
} from "@/types";

function isValidCronSecret(bearerToken: string, cronSecret: string): boolean {
  if (!cronSecret || !bearerToken) {
    return false;
  }
  return safeCompareSecret(bearerToken, cronSecret);
}

async function processBatchAtomic(
  request: ProcessReportOutboxBatchAtomicRequest = {},
): Promise<ProcessReportOutboxBatchAtomicOutput> {
  const admin = await sessionService.getAdminClient();
  try {
    const data = (await admin.rpc(
      TRANSACTION_RPC_NAME.PROCESS_REPORT_OUTBOX_BATCH_ATOMIC,
      {
        p_batch_size: request.batchSize ?? 100,
        p_lease_timeout_seconds: request.leaseTimeoutSeconds ?? 300,
      },
    )) as {
      claimed_count?: number;
      processed_count?: number;
      failed_count?: number;
      upserted_count?: number;
      deleted_count?: number;
      locked_count?: number;
      last_synced_at?: string | null;
    } | null;

    if (!data) {
      return {
        claimedCount: 0,
        processedCount: 0,
        failedCount: 0,
        upsertedCount: 0,
        deletedCount: 0,
        lockedCount: 0,
        lastSyncedAt: null,
      };
    }

    return {
      claimedCount: Number(data.claimed_count ?? 0),
      processedCount: Number(data.processed_count ?? 0),
      failedCount: Number(data.failed_count ?? 0),
      upsertedCount: Number(data.upserted_count ?? 0),
      deletedCount: Number(data.deleted_count ?? 0),
      lockedCount: Number(data.locked_count ?? 0),
      lastSyncedAt:
        typeof data.last_synced_at === "string" ? data.last_synced_at : null,
    };
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        claimedCount: 0,
        processedCount: 0,
        failedCount: 0,
        upsertedCount: 0,
        deletedCount: 0,
        lockedCount: 0,
        lastSyncedAt: null,
      };
    }
    throw err;
  }
}

async function markProcessed(
  ids: number[],
  processedAt: string = new Date().toISOString(),
): Promise<void> {
  const uniqueIds = Array.from(new Set(ids));
  const admin = await sessionService.getAdminClient();
  await admin
    .from(REPORT_OUTBOX_TABLE.REPORT_OUTBOX)
    .update({
      status: REPORT_OUTBOX_STATUS.PROCESSED,
      processed_at: processedAt,
      last_error: null,
    })
    .in("id", uniqueIds);
}

async function markFailed(
  ids: number[],
  errorMessage: string = REPORT_OUTBOX_ERROR_CODES.OUTBOX_PROCESSING_FAILED,
): Promise<void> {
  const uniqueIds = Array.from(new Set(ids));
  const admin = await sessionService.getAdminClient();
  await admin
    .from(REPORT_OUTBOX_TABLE.REPORT_OUTBOX)
    .update({
      status: REPORT_OUTBOX_STATUS.FAILED,
      last_error: errorMessage.slice(0, 1000),
    })
    .in("id", uniqueIds);
}

export const reportOutboxService = {
  isValidCronSecret,
  processBatchAtomic,
  markProcessed,
  markFailed,
};
