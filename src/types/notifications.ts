export type NotificationType =
  | "EXPENSE_REVISION"
  | "NEW_EXPENSE"
  | "SETTLEMENT_CONFIRMATION"
  | "REMINDER_NUDGE"
  | "LEASE_ARCHIVE_PROMPT"
  | "CYCLE_CLOSE_REMINDER";

export interface Notification {
  id: string;
  user_id: string;
  group_id: string | null;
  actor_id: string | null;
  expense_id: string | null;
  revision_id: string | null;
  type: NotificationType;
  title: string;
  description: string;
  delta_cents: number | null;
  currency: string | null;
  href: string | null;
  dedupe_key?: string | null;
  is_read: boolean;
  created_at: string;
}

export type NotificationInsert = Pick<
  Notification,
  "user_id" | "type" | "title" | "description"
> &
  Partial<Omit<Notification, "user_id" | "type" | "title" | "description">>;

export type NotificationUpdate = Partial<Notification>;
