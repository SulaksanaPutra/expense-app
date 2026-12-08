export const NOTIFICATION_TYPE = {
  EXPENSE_REVISION: "EXPENSE_REVISION",
  NEW_EXPENSE: "NEW_EXPENSE",
  SETTLEMENT_CONFIRMATION: "SETTLEMENT_CONFIRMATION",
  REMINDER_NUDGE: "REMINDER_NUDGE",
  LEASE_ARCHIVE_PROMPT: "LEASE_ARCHIVE_PROMPT",
  CYCLE_CLOSE_REMINDER: "CYCLE_CLOSE_REMINDER",
} as const;

export type NotificationType =
  (typeof NOTIFICATION_TYPE)[keyof typeof NOTIFICATION_TYPE];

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
