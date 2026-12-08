import { createTransformer } from "@/lib/transform";
import type {
  ReportOutboxEvent,
  ReportOutboxEventType,
  ReportOutboxStatus,
} from "@/types";
import type { ApiResponse, IsoDateString } from "./common";

export interface RunReportOutboxCronRequest {
  bearerToken?: string | null;
  batchSize?: number;
}

export interface RunReportOutboxCronOutput {
  claimedCount: number;
  processedCount: number;
  failedCount: number;
  upsertedCount: number;
  deletedCount: number;
  lockedCount: number;
  lastSyncedAt: IsoDateString | null;
}

export interface ReportOutboxEventResource {
  id: number;
  eventType: ReportOutboxEventType;
  status: ReportOutboxStatus;
  claimedAt: IsoDateString | null;
  createdAt: IsoDateString;
  processedAt: IsoDateString | null;
  lastError: string | null;
}

export const ReportOutboxEventResource = createTransformer<
  ReportOutboxEvent,
  ReportOutboxEventResource
>("ReportOutboxEventResource", {
  id: "id",
  eventType: "event_type",
  status: "status",
  claimedAt: "claimed_at",
  createdAt: "created_at",
  processedAt: "processed_at",
  lastError: "last_error",
});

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
