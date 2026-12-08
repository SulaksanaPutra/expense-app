import type { NotificationResource } from "@/dto/notifications";
import type { ShellGroupResource, ShellUserResource } from "@/dto/shell";
import type { UserResource } from "@/dto/users";

export interface ShellGroupMember {
  id: string;
  fullName: string;
  email?: string;
  avatarUrl?: string | null;
  sharePercentage?: number;
  shareUnits?: number;
}

export interface ShellGroupSummary extends ShellGroupResource {
  members?: ShellGroupMember[];
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
}

export interface ShellUserSummary extends ShellUserResource {
  autoIncludeInExpenses?: boolean;
  receiptStorageUsedBytes?: number;
}

export type ShellUserIdentity = UserResource;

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
