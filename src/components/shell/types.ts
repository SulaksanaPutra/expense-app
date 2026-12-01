import type {
  ShellGroupMember,
  ShellGroupSummary,
} from "@/lib/groups/types";
import type {
  ExpenseSplitMethod,
  NotificationType,
  PaymentRail,
} from "@/types/database";

export type { ShellGroupMember, ShellGroupSummary };

export interface ShellUserSummary {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  displayCurrency?: string;
  baseCurrency?: string;
  instantSettlementTag?: string | null;
  personalShareCapCents?: number | null;
  autoIncludeInExpenses?: boolean;
  defaultSplitMethod?: ExpenseSplitMethod;
  defaultPaymentRail?: PaymentRail;
  receiptStorageUsedBytes?: number;
}

export interface ShellNotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  createdAt?: string;
  unread: boolean;
  href?: string;
  type?: NotificationType;
  deltaCents?: number | null;
  currency?: string | null;
}

export interface RealtimeLedgerChangeDetail {
  table: string;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  newRow: Record<string, unknown> | null;
  oldRow: Record<string, unknown> | null;
}
