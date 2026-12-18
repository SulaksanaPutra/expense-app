export const REPORT_OUTBOX_EVENT_TYPE = {
  EXPENSE_CREATED: "EXPENSE_CREATED",
  EXPENSE_UPDATED: "EXPENSE_UPDATED",
  EXPENSE_DELETED: "EXPENSE_DELETED",
  EXPENSES_LOCKED: "EXPENSES_LOCKED",
} as const;

export type ReportOutboxEventType =
  (typeof REPORT_OUTBOX_EVENT_TYPE)[keyof typeof REPORT_OUTBOX_EVENT_TYPE];

export const REPORT_OUTBOX_STATUS = {
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  PROCESSED: "PROCESSED",
  FAILED: "FAILED",
} as const;

export type ReportOutboxStatus =
  (typeof REPORT_OUTBOX_STATUS)[keyof typeof REPORT_OUTBOX_STATUS];

export const REPORT_OUTBOX_ERROR_CODES = {
  INVALID_OUTBOX_PAYLOAD: "INVALID_OUTBOX_PAYLOAD",
  INVALID_CRON_SECRET: "INVALID_CRON_SECRET",
  UNSUPPORTED_OUTBOX_EVENT_TYPE: "UNSUPPORTED_OUTBOX_EVENT_TYPE",
  OUTBOX_PROCESSING_FAILED: "OUTBOX_PROCESSING_FAILED",
} as const;

export const REPORT_OUTBOX_PAYLOAD_FIELD = {
  AMOUNT_CENTS: "amount_cents",
  SPLIT_METHOD: "split_method",
  EXPENSE_ID: "expense_id",
  GROUP_ID: "group_id",
  CYCLE_SLUG: "cycle_slug",
  EXPENSE_DATE: "expense_date",
  DESCRIPTION: "description",
  CATEGORY: "category",
  PAID_BY: "paid_by",
  CURRENCY: "currency",
  EXPENSE_IDS: "expense_ids",
} as const;

export const REPORT_OUTBOX_TABLE = {
  REPORT_OUTBOX: "report_outbox",
} as const;

export interface ReportOutboxEvent {
  id: number;
  event_type: ReportOutboxEventType;
  payload:
    Record<string, unknown> | unknown[] | string | number | boolean | null;
  status: ReportOutboxStatus;
  claimed_at: string | null;
  created_at: string;
  processed_at: string | null;
  last_error: string | null;
}

export type ReportOutboxEventInsert = Pick<
  ReportOutboxEvent,
  "event_type" | "payload"
> &
  Partial<Omit<ReportOutboxEvent, "id" | "event_type" | "payload">>;

export type ReportOutboxEventUpdate = Partial<ReportOutboxEvent>;
