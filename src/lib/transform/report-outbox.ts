import type { ProcessReportOutboxBatchAtomicOutput } from "@/dto/transactions";

export function mapProcessReportOutboxBatchResult(
  data: {
    claimed_count?: number;
    processed_count?: number;
    failed_count?: number;
    upserted_count?: number;
    deleted_count?: number;
    locked_count?: number;
    last_synced_at?: string | null;
  } | null,
): ProcessReportOutboxBatchAtomicOutput {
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
}
