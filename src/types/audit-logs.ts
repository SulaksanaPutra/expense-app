export const GROUP_AUDIT_EVENT_TYPE = {
  GROUP_CREATED: "GROUP_CREATED",
  RATIOS_UPDATED: "RATIOS_UPDATED",
  SPLIT_MODE_CHANGED: "SPLIT_MODE_CHANGED",
  NEEDS_RATIO_UPDATE_FLAGGED: "NEEDS_RATIO_UPDATE_FLAGGED",
  NEEDS_RATIO_UPDATE_CLEARED: "NEEDS_RATIO_UPDATE_CLEARED",
  MEMBER_JOINED: "MEMBER_JOINED",
  MEMBER_REJOINED: "MEMBER_REJOINED",
  MEMBER_LEFT: "MEMBER_LEFT",
  MEMBER_REMOVED: "MEMBER_REMOVED",
  MEMBER_MARKED_FORMER: "MEMBER_MARKED_FORMER",
  MEMBER_ROLE_CHANGED: "MEMBER_ROLE_CHANGED",
  INVITE_LINK_REGENERATED: "INVITE_LINK_REGENERATED",
  BILLING_CYCLE_CLOSED: "BILLING_CYCLE_CLOSED",
  ARCHIVE_RULES_UPDATED: "ARCHIVE_RULES_UPDATED",
  GROUP_ARCHIVED: "GROUP_ARCHIVED",
  GROUP_UNARCHIVED: "GROUP_UNARCHIVED",
} as const;

export type GroupAuditEventType =
  (typeof GROUP_AUDIT_EVENT_TYPE)[keyof typeof GROUP_AUDIT_EVENT_TYPE];

export const AUDIT_LOG_FILTERS = {
  ALL: "ALL",
  EXPENSES: "EXPENSES",
  RULES: "RULES",
  SETTLEMENTS: "SETTLEMENTS",
} as const;

export type AuditLogFilter =
  (typeof AUDIT_LOG_FILTERS)[keyof typeof AUDIT_LOG_FILTERS];

export const AUDIT_LOG_CATEGORIES = {
  LEDGER: "LEDGER",
  RATIOS: "RATIOS",
  GOVERNANCE: "GOVERNANCE",
} as const;

export type AuditLogCategory =
  (typeof AUDIT_LOG_CATEGORIES)[keyof typeof AUDIT_LOG_CATEGORIES];

export interface GroupAuditLog {
  id: string;
  group_id: string;
  actor_id: string | null;
  event_type: GroupAuditEventType;
  summary: string;
  metadata:
    Record<string, unknown> | unknown[] | string | number | boolean | null;
  created_at: string;
}

export type GroupAuditLogInsert = Omit<
  GroupAuditLog,
  "id" | "actor_id" | "metadata" | "created_at"
> &
  Partial<Pick<GroupAuditLog, "id" | "actor_id" | "metadata" | "created_at">>;

export type GroupAuditLogUpdate = Partial<GroupAuditLog>;
