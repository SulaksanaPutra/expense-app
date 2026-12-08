import type {
  ListGroupAuditLogsOutput,
  ListGroupAuditLogsRequest,
} from "@/dto/audit-logs";
import {
  BadRequestError,
  ForbiddenError,
  InternalServerError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
import type {
  GroupAuditEventType,
  GroupAuditLog,
  GroupAuditLogInsert,
} from "@/types";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

const AUDIT_QUERY_LIMIT = 250;

const EXPENSE_EVENT_TYPES = new Set<string>([
  "EXPENSE_ADDED",
  "EXPENSE_REVISION",
]);

const SETTLEMENT_EVENT_TYPES = new Set<string>([
  "SETTLEMENT_RECORDED",
  "BILLING_CYCLE_CLOSED",
]);

function matchesFilter(
  entry: GroupAuditLog,
  filter: NonNullable<ListGroupAuditLogsRequest["filter"]>,
): boolean {
  if (filter === "ALL") return true;
  if (filter === "EXPENSES") return EXPENSE_EVENT_TYPES.has(entry.event_type);
  if (filter === "SETTLEMENTS") {
    return SETTLEMENT_EVENT_TYPES.has(entry.event_type);
  }
  return (
    !EXPENSE_EVENT_TYPES.has(entry.event_type) &&
    !SETTLEMENT_EVENT_TYPES.has(entry.event_type)
  );
}

function matchesSearchQuery(
  entry: GroupAuditLog,
  searchQuery: string,
): boolean {
  const normalized = searchQuery.trim().toLowerCase();
  if (!normalized) return true;
  const metadataText =
    entry.metadata && typeof entry.metadata === "object"
      ? JSON.stringify(entry.metadata)
      : "";
  const haystack =
    `${entry.summary} ${entry.event_type} ${metadataText}`.toLowerCase();
  return haystack.includes(normalized);
}

export async function listGroupAuditLogs(
  request: ListGroupAuditLogsRequest,
): Promise<ListGroupAuditLogsOutput> {
  const groupId = request.groupId?.trim();
  if (!groupId) {
    throw new BadRequestError("Group ID is required.", "MISSING_GROUP_ID");
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  const memberships = await getAuthenticatedMemberships();
  const isMember = memberships.some((m) => m.group_id === groupId);
  if (!isMember) {
    throw new ForbiddenError(
      "You must be a member of this group to view its audit log.",
    );
  }

  const { data, error } = await supabase
    .from("group_audit_logs")
    .select("id, group_id, actor_id, event_type, summary, metadata, created_at")
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .limit(AUDIT_QUERY_LIMIT);

  if (error) {
    throw new InternalServerError(
      error.message || "Unable to load group audit logs.",
      "AUDIT_LOG_FAILED",
    );
  }

  const filter = request.filter ?? "ALL";
  const searchQuery = request.searchQuery ?? "";

  const entries = (data ?? []).filter(
    (entry) =>
      matchesFilter(entry, filter) && matchesSearchQuery(entry, searchQuery),
  );

  return {
    groupId,
    entries,
  };
}

export interface AppendGroupAuditLogParams {
  groupId: string;
  actorId?: string | null;
  eventType: GroupAuditEventType;
  summary: string;
  metadata?: GroupAuditLogInsert["metadata"];
  createdAt?: string;
}

export async function appendGroupAuditLog(
  params: AppendGroupAuditLogParams,
): Promise<GroupAuditLog> {
  const groupId = params.groupId?.trim();
  if (!groupId) {
    throw new BadRequestError("Group ID is required.", "MISSING_GROUP_ID");
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const resolvedActorId =
    params.actorId !== undefined
      ? params.actorId
      : await getAuthenticatedUserId();

  const insertPayload: GroupAuditLogInsert = {
    id: crypto.randomUUID(),
    group_id: groupId,
    actor_id: resolvedActorId,
    event_type: params.eventType,
    summary: params.summary,
    metadata: params.metadata ?? {},
    created_at: params.createdAt ?? new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("group_audit_logs")
    .insert(insertPayload)
    .select("id, group_id, actor_id, event_type, summary, metadata, created_at")
    .single();

  if (error || !data) {
    throw new InternalServerError(
      error?.message || "Failed to append audit log entry.",
      "AUDIT_LOG_APPEND_FAILED",
    );
  }

  return data;
}
