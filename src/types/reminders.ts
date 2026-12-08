export type ReminderChannel = "PUSH" | "EMAIL" | "SMS";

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
