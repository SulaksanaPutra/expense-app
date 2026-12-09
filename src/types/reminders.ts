export const REMINDER_CHANNEL = {
  PUSH: "PUSH",
  EMAIL: "EMAIL",
  SMS: "SMS",
} as const;

export type ReminderChannel =
  (typeof REMINDER_CHANNEL)[keyof typeof REMINDER_CHANNEL];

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

export interface ReminderBatchTarget {
  groupId: string;
  debtorId: string;
  channel?: ReminderChannel;
  amountCents?: number | null;
}

export interface EligibleReminderTarget {
  groupId: string;
  debtorId: string;
  channel: ReminderChannel;
}

export interface BatchReminderRateLimitedItem {
  groupId: string;
  debtorId: string;
  message: string;
}

export interface BatchReminderFailedItem {
  groupId: string;
  debtorId: string;
  code: string;
  message: string;
}

export interface PartitionedReminderBatch {
  eligibleTargets: EligibleReminderTarget[];
  failed: BatchReminderFailedItem[];
}
