import type { NotificationResource } from "@/dto/notifications";

export const REALTIME_LEDGER_CHANGE_EVENT = "ledgersplit:realtime-change";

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

export function getNotificationTypeLabel(
  type?: NotificationResource["type"],
): string | null {
  switch (type) {
    case "NEW_EXPENSE":
      return "New expense";
    case "EXPENSE_REVISION":
      return "Share revision";
    case "SETTLEMENT_CONFIRMATION":
      return "Settlement";
    case "REMINDER_NUDGE":
      return "Reminder";
    case "LEASE_ARCHIVE_PROMPT":
      return "Cycle summary";
    case "CYCLE_CLOSE_REMINDER":
      return "Cycle closing";
    default:
      return null;
  }
}
