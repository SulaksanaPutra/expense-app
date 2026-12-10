import { createTransformer } from "@/lib/transform";
import type { ApiResponse } from "./common";

interface RunReportOutboxCronOutput {
  claimedCount: number;
  processedCount: number;
  failedCount: number;
  upsertedCount: number;
  deletedCount: number;
  lockedCount: number;
  lastSyncedAt: string | null;
}

export interface ReportOutboxRunResource {
  claimedCount: number;
  processedCount: number;
  failedCount: number;
  upsertedCount: number;
  deletedCount: number;
  lockedCount: number;
  lastSyncedAt: string | null;
}

export const ReportOutboxRunResource = createTransformer<
  RunReportOutboxCronOutput,
  ReportOutboxRunResource
>("ReportOutboxRunResource", {
  claimedCount: "claimedCount",
  processedCount: "processedCount",
  failedCount: "failedCount",
  upsertedCount: "upsertedCount",
  deletedCount: "deletedCount",
  lockedCount: "lockedCount",
  lastSyncedAt: "lastSyncedAt",
});

export type RunReportOutboxCronResponse = ApiResponse<ReportOutboxRunResource>;
