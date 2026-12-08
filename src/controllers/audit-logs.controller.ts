import { z } from "zod";
import type {
  GroupAuditLogResource,
  ListGroupAuditLogsRequest,
  ListGroupAuditLogsResponse,
} from "@/dto/audit-logs";
import { ValidationError } from "@/lib/errors";
import { listGroupAuditLogs } from "@/services/audit-logs.service";
import type { GroupAuditEventType, GroupAuditLog } from "@/types";

const listGroupAuditLogsInputSchema: z.ZodType<ListGroupAuditLogsRequest> =
  z.object({
    groupId: z.string().uuid(),
    filter: z.enum(["ALL", "EXPENSES", "RULES", "SETTLEMENTS"]).optional(),
    searchQuery: z.string().optional(),
  });

function parseOrThrow<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

function resolveAuditCategory(
  eventType: GroupAuditEventType,
): GroupAuditLogResource["category"] {
  if (eventType === "BILLING_CYCLE_CLOSED") {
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
  rawInput: unknown,
): Promise<ListGroupAuditLogsResponse> {
  const request = parseOrThrow(listGroupAuditLogsInputSchema, rawInput);
  const output = await listGroupAuditLogs(request);

  return {
    data: output.entries.map((entry) => mapAuditLogToResource(entry)),
    meta: {
      groupId: output.groupId,
    },
  };
}
