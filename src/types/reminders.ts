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
