type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type GroupAuditEventType =
  | "GROUP_CREATED"
  | "RATIOS_UPDATED"
  | "SPLIT_MODE_CHANGED"
  | "NEEDS_RATIO_UPDATE_FLAGGED"
  | "NEEDS_RATIO_UPDATE_CLEARED"
  | "MEMBER_JOINED"
  | "MEMBER_REJOINED"
  | "MEMBER_LEFT"
  | "MEMBER_REMOVED"
  | "MEMBER_MARKED_FORMER"
  | "MEMBER_ROLE_CHANGED"
  | "INVITE_LINK_REGENERATED"
  | "BILLING_CYCLE_CLOSED"
  | "ARCHIVE_RULES_UPDATED"
  | "GROUP_ARCHIVED"
  | "GROUP_UNARCHIVED";

export interface GroupAuditLog {
  id: string;
  group_id: string;
  actor_id: string | null;
  event_type: GroupAuditEventType;
  summary: string;
  metadata: Json;
  created_at: string;
}

export type GroupAuditLogInsert = Omit<
  GroupAuditLog,
  "id" | "actor_id" | "metadata" | "created_at"
> &
  Partial<Pick<GroupAuditLog, "id" | "actor_id" | "metadata" | "created_at">>;

export type GroupAuditLogUpdate = Partial<GroupAuditLog>;
