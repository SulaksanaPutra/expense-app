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

export const NOTIFICATIONS_TABLE = {
  NOTIFICATIONS: "notifications",
} as const;

export const NOTIFICATIONS_COLUMN = {
  ID: "id",
  USER_ID: "user_id",
  IS_READ: "is_read",
  CREATED_AT: "created_at",
} as const;

export const NOTIFICATIONS_SELECT = {
  LIST: "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
  ID: "id",
} as const;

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
  dedupe_key: string | null;
  is_read: boolean;
  created_at: string;
}

export type NotificationInsert = Pick<
  Notification,
  "user_id" | "type" | "title" | "description"
> &
  Partial<Omit<Notification, "user_id" | "type" | "title" | "description">>;

export type NotificationUpdate = Partial<Notification>;
