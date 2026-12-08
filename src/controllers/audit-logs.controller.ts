import { z } from "zod";
import {
  AuditLogResource,
  type GroupAuditLogResource,
  type ListGroupAuditLogsResponse,
} from "@/dto/audit-logs";
import { parseInput } from "@/lib/validation";
import { listGroupAuditLogs } from "@/services/audit-logs.service";
import type { GroupAuditEventType } from "@/types";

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

export async function listGroupAuditLogsController(
  rawInput: unknown,
): Promise<ListGroupAuditLogsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      filter: z.enum(["ALL", "EXPENSES", "RULES", "SETTLEMENTS"]).optional(),
      searchQuery: z.string().optional(),
    }),
    rawInput,
  );
  const output = await listGroupAuditLogs(request);

  return {
    data: output.entries.map((entry) => {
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
        ...AuditLogResource.from({
          ...entry,
          category: resolveAuditCategory(entry.event_type),
          actorName: "Member",
          details,
        }),
        ...(metadata ? { metadata } : {}),
      };
    }),
    meta: {
      groupId: output.groupId,
    },
  };
}
