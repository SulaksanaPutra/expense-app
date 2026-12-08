import type {
  GroupAuditLogResource,
  ListGroupAuditLogsRequest,
  ListGroupAuditLogsResponse,
} from "@/dto/audit-logs";
import type { ActionResult } from "@/dto/common";
import { listGroupAuditLogs } from "@/services/audit-logs.service";
import type { GroupAuditEventType, GroupAuditLog } from "@/types";

function resolveAuditCategory(
  eventType: GroupAuditEventType,
): GroupAuditLogResource["category"] {
  if (
    eventType === "BILLING_CYCLE_CLOSED"
  ) {
    return "LEDGER";
  }
  if (
    eventType === "RATIOS_UPDATED" ||
    eventType === "SPLIT_MODE_CHANGED" ||
    eventType === "NEEDS_RATIO_UPDATE_FLAGGED" ||
    eventType === "NEEDS_RATIO_UPDATE_CLEARED"
  ) {
    return "RATIOS";
  }
  return "GOVERNANCE";
}

export function mapAuditLogToResource(
  entry: GroupAuditLog,
  actorName = "Member",
): GroupAuditLogResource {
  const metadata =
    entry.metadata &&
    typeof entry.metadata === "object" &&
    !Array.isArray(entry.metadata)
      ? (entry.metadata as Record<string, unknown>)
      : undefined;

  const details = Array.isArray(metadata?.details)
    ? metadata.details.map((item) => String(item))
    : [];

  return {
    id: entry.id,
    groupId: entry.group_id,
    category: resolveAuditCategory(entry.event_type),
    eventType: entry.event_type,
    actorId: entry.actor_id,
    actorName,
    summary: entry.summary,
    details,
    createdAt: entry.created_at,
    ...(metadata ? { metadata } : {}),
  };
}

export async function listGroupAuditLogsController(
  request: ListGroupAuditLogsRequest,
): Promise<ActionResult<ListGroupAuditLogsResponse>> {
  const result = await listGroupAuditLogs(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data.entries.map((entry) => mapAuditLogToResource(entry)),
      meta: {
        groupId: result.data.groupId,
      },
    },
  };
}
