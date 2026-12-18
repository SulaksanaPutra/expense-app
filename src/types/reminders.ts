export const REMINDER_CHANNEL = {
  PUSH: "PUSH",
  EMAIL: "EMAIL",
  SMS: "SMS",
} as const;

export type ReminderChannel =
  (typeof REMINDER_CHANNEL)[keyof typeof REMINDER_CHANNEL];

export const REMINDER_DELIVERY_MODE = {
  SMS: "sms",
  SANDBOX_SMS: "sandbox_sms",
  PUSH: "push",
} as const;

export type ReminderDeliveryMode =
  (typeof REMINDER_DELIVERY_MODE)[keyof typeof REMINDER_DELIVERY_MODE];

export const REMINDER_BATCH_FAILURE_REASON = {
  RECORD_NOT_FOUND: "RECORD_NOT_FOUND",
  GROUP_MEMBER_REQUIRED: "GROUP_MEMBER_REQUIRED",
  SELF_REMINDER_NOT_ALLOWED: "SELF_REMINDER_NOT_ALLOWED",
  DOMAIN_CONFLICT: "DOMAIN_CONFLICT",
} as const;

export type ReminderBatchFailureReason =
  (typeof REMINDER_BATCH_FAILURE_REASON)[keyof typeof REMINDER_BATCH_FAILURE_REASON];

export const REMINDERS_TABLE = {
  REMINDER_LOGS: "reminder_logs",
} as const;

export const REMINDERS_COLUMN = {
  ID: "id",
  GROUP_ID: "group_id",
  CREDITOR_ID: "creditor_id",
  SENT_AT: "sent_at",
} as const;

export interface ReminderLog {
  id: string;
  creditor_id: string;
  debtor_id: string;
  group_id: string;
  channel: ReminderChannel;
  sent_at: string;
}

export type ReminderLogInsert = Omit<ReminderLog, "id" | "sent_at"> &
  Partial<Pick<ReminderLog, "id" | "sent_at">>;

export type ReminderLogUpdate = Partial<ReminderLog>;
