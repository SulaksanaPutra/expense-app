import { sessionService } from "@/services/session.service";
import {
  REPORT_OUTBOX_ERROR_CODES,
  REPORT_OUTBOX_STATUS,
  REPORT_OUTBOX_TABLE,
} from "@/types";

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
  markProcessed,
  markFailed,
};
