import type {
  NotificationEntity,
  NotificationResource,
} from "@/dto/notifications";

export type NotificationDbRow = Pick<
  NotificationEntity,
  | "id"
  | "type"
  | "title"
  | "description"
  | "delta_cents"
  | "currency"
  | "href"
  | "is_read"
  | "created_at"
> &
  Partial<
    Pick<
      NotificationEntity,
      "user_id" | "group_id" | "actor_id" | "expense_id" | "revision_id"
    >
  >;

export function formatNotificationTimestamp(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(parsed);
}

export function mapNotificationEntityToResource(
  row: NotificationDbRow,
): NotificationResource {
  const isRead = Boolean(row.is_read);
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    description: row.description,
    deltaCents:
      row.delta_cents !== null && row.delta_cents !== undefined
        ? Number(row.delta_cents)
        : null,
    currency: row.currency ?? null,
    href: row.href ?? null,
    isRead,
    unread: !isRead,
    timestamp: formatNotificationTimestamp(row.created_at),
    createdAt: row.created_at,
    ...(row.group_id !== undefined ? { groupId: row.group_id } : {}),
    ...(row.actor_id !== undefined ? { actorId: row.actor_id } : {}),
    ...(row.expense_id !== undefined ? { expenseId: row.expense_id } : {}),
    ...(row.revision_id !== undefined ? { revisionId: row.revision_id } : {}),
  };
}
