import type { NotificationResource } from "@/dto/notifications";
import type {
  ShellGroupMemberResource,
  ShellGroupResource,
  ShellUserResource,
} from "@/dto/shell";

export type ShellGroupMember = ShellGroupMemberResource;
export type ShellGroupSummary = ShellGroupResource;
export type ShellUserSummary = ShellUserResource;

export interface ShellNotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  createdAt?: string;
  isRead?: boolean;
  unread: boolean;
  href?: string | null;
  type?: NotificationResource["type"];
  deltaCents?: number | null;
  currency?: string | null;
}

export interface RealtimeLedgerChangeDetail {
  table: string;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  newRow: Record<string, unknown> | null;
  oldRow: Record<string, unknown> | null;
}
