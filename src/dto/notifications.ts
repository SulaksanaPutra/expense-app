import type { Database, NotificationType } from "@/types/database";
import type { ApiResponse } from "./common";

/**
 * Notifications 6-Tier Domain DTOs
 * Pure type-only module — zero runtime code.
 */

// ---------------------------------------------------------------------------
// Tier 1: API Request (Client -> BFF)
// ---------------------------------------------------------------------------

export interface ListNotificationsRequest {
  limit?: number;
  unreadOnly?: boolean;
}

export interface MarkNotificationsReadRequest {
  ids?: string[];
}

// ---------------------------------------------------------------------------
// Tier 2: Service Input (BFF -> Services)
// ---------------------------------------------------------------------------

export interface ListNotificationsInput {
  actorUserId: string;
  limit?: number;
  unreadOnly?: boolean;
}

export interface MarkNotificationsReadInput {
  actorUserId: string;
  ids?: string[];
}

// ---------------------------------------------------------------------------
// Tier 3: DB Entity (Services only — 1:1 Supabase row)
// ---------------------------------------------------------------------------

export type NotificationEntity =
  Database["public"]["Tables"]["notifications"]["Row"];
export type Notification = NotificationEntity;
export type NotificationInsert =
  Database["public"]["Tables"]["notifications"]["Insert"];

// ---------------------------------------------------------------------------
// Tier 5: API Resource (BFF -> Client UI)
// ---------------------------------------------------------------------------

export interface NotificationResource {
  id: string;
  type: NotificationType;
  title: string;
  description: string;
  deltaCents: number | null;
  currency: string | null;
  href: string | null;
  isRead: boolean;
  unread: boolean;
  timestamp: string;
  createdAt: string;
  groupId?: string | null;
  actorId?: string | null;
  expenseId?: string | null;
  revisionId?: string | null;
}

// ---------------------------------------------------------------------------
// Tier 4: Service Output (Services -> SSR / BFF)
// ---------------------------------------------------------------------------

export interface ListNotificationsOutput {
  notifications: NotificationResource[];
  unreadCount: number;
}

export interface MarkNotificationsReadOutput {
  updatedCount: number;
}

// ---------------------------------------------------------------------------
// Tier 6: API Response (BFF -> Client UI)
// ---------------------------------------------------------------------------

export type ListNotificationsResponse = ApiResponse<
  NotificationResource[],
  { unreadCount: number }
>;

export type MarkNotificationsReadResponse =
  ApiResponse<MarkNotificationsReadOutput>;
