import { createTransformer } from "@/lib/transform";
import type { ExpenseReportInsert } from "@/types";
import type { ApiResponse, IsoDateString } from "./common";

export interface ReportOutboxBatchOutput {
  upsertRows: ExpenseReportInsert[];
  deleteIds: string[];
  lockIds: string[];
  succeededIds: number[];
  failedIds: number[];
  failedMessages: string[];
}

interface RunReportOutboxCronOutput {
  claimedCount: number;
  processedCount: number;
  failedCount: number;
  upsertedCount: number;
  deletedCount: number;
  lockedCount: number;
  lastSyncedAt: IsoDateString | null;
}

export interface ReportOutboxRunResource {
  claimedCount: number;
  processedCount: number;
  failedCount: number;
  upsertedCount: number;
  deletedCount: number;
  lockedCount: number;
  lastSyncedAt: IsoDateString | null;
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
