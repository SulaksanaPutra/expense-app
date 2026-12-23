import type {
  ListGroupAuditLogsOutput,
  ListGroupAuditLogsRequest,
} from "@/dto/audit-logs";
import type { PaginationRequest } from "@/dto/common";
import { getPaginationRange } from "@/lib/api/pagination";
import { authSession } from "@/lib/auth/session";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import {
  AUDIT_LOG_FILTERS,
  GROUP_AUDIT_EVENT_TYPE,
  type GroupAuditEventType,
  type GroupAuditLog,
  type GroupAuditLogInsert,
} from "@/types";

const RULE_EVENT_TYPES: GroupAuditEventType[] = [
  GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED,
  GROUP_AUDIT_EVENT_TYPE.SPLIT_MODE_CHANGED,
  GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_FLAGGED,
  GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_CLEARED,
  GROUP_AUDIT_EVENT_TYPE.ARCHIVE_RULES_UPDATED,
];

const SETTLEMENT_EVENT_TYPES: GroupAuditEventType[] = [
  GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED,
];

const GOVERNANCE_EVENT_TYPES: GroupAuditEventType[] = [
  GROUP_AUDIT_EVENT_TYPE.GROUP_CREATED,
  GROUP_AUDIT_EVENT_TYPE.MEMBER_JOINED,
  GROUP_AUDIT_EVENT_TYPE.MEMBER_REJOINED,
  GROUP_AUDIT_EVENT_TYPE.MEMBER_LEFT,
  GROUP_AUDIT_EVENT_TYPE.MEMBER_REMOVED,
  GROUP_AUDIT_EVENT_TYPE.MEMBER_MARKED_FORMER,
  GROUP_AUDIT_EVENT_TYPE.MEMBER_ROLE_CHANGED,
  GROUP_AUDIT_EVENT_TYPE.INVITE_LINK_REGENERATED,
  GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
  GROUP_AUDIT_EVENT_TYPE.GROUP_UNARCHIVED,
];

async function list(
  request: ListGroupAuditLogsRequest & PaginationRequest,
): Promise<ListGroupAuditLogsOutput & { totalCount: number }> {
  const supabase = await authSession.getClient();
  const { from, to } = getPaginationRange(request);

  let query = supabase
    .from("group_audit_logs")
    .select("*", { count: "exact" })
    .eq("group_id", request.groupId)
    .order("created_at", { ascending: false });

  if (request.filter === AUDIT_LOG_FILTERS.SETTLEMENTS) {
    query = query.in("event_type", SETTLEMENT_EVENT_TYPES);
  } else if (request.filter === AUDIT_LOG_FILTERS.RULES) {
    query = query.in("event_type", RULE_EVENT_TYPES);
  } else if (request.filter === AUDIT_LOG_FILTERS.EXPENSES) {
    query = query.in("event_type", GOVERNANCE_EVENT_TYPES);
  }

  const normalizedSearch = request.searchQuery?.trim();
  if (normalizedSearch) {
    query = query.ilike("summary", `%${normalizedSearch}%`);
  }

  const result = await loadOptionalRecord(() => query.range(from, to));
  const entries = result?.data ?? [];
  return {
    groupId: request.groupId,
    entries,
    totalCount: result?.count ?? entries.length,
  };
}

async function getById(
  auditLogId: string,
  groupId?: string,
): Promise<GroupAuditLog> {
  const supabase = await authSession.getClient();
  let query = supabase
    .from("group_audit_logs")
    .select("*")
    .eq("id", auditLogId);

  if (groupId) {
    query = query.eq("group_id", groupId);
  }

  return query.single();
}

async function create(params: {
  groupId: string;
  actorId?: string | null;
  eventType: GroupAuditEventType;
  summary: string;
  metadata?:
    Record<string, unknown> | unknown[] | string | number | boolean | null;
  createdAt?: string;
  useAdminClient?: boolean;
}): Promise<GroupAuditLog> {
  const supabase = params.useAdminClient
    ? await authSession.getAdminClient()
    : await authSession.getClient();

  const resolvedActorId =
    params.actorId !== undefined
      ? params.actorId
      : await authSession.getUserId();

  const payload: GroupAuditLogInsert = {
    id: crypto.randomUUID(),
    group_id: params.groupId,
    actor_id: resolvedActorId,
    event_type: params.eventType,
    summary: params.summary,
    metadata: params.metadata ?? {},
    created_at: params.createdAt ?? new Date().toISOString(),
  };

  return supabase.from("group_audit_logs").insert(payload).select("*").single();
}

export const auditLogsService = {
  list,
  getById,
  create,
};
