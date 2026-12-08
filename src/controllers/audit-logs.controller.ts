import { z } from "zod";
import {
  GroupAuditLogResource,
  type ListGroupAuditLogsResponse,
} from "@/dto/audit-logs";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { buildPaginationMeta } from "@/lib/pagination";
import { parseInput } from "@/lib/validation";
import { auditLogsService } from "@/services/audit-logs.service";
import { usersService } from "@/services/users.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  type GroupAuditEventType,
  type User,
} from "@/types";

async function hydrateUsersMap(
  userIds: string[],
): Promise<Map<string, UserResource>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return new Map<string, UserResource>();
  }

  let users: User[];
  try {
    users = await usersService.listByIds(uniqueIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      users = [];
    } else {
      throw err;
    }
  }

  return new Map<string, UserResource>(
    users.map((user) => [user.id, UserResource.from(user)]),
  );
}

function resolveAuditCategory(
  eventType: GroupAuditEventType,
): GroupAuditLogResource["category"] {
  if (eventType === GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED) {
    return "LEDGER";
  }
  if (
    eventType === GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED ||
    eventType === GROUP_AUDIT_EVENT_TYPE.SPLIT_MODE_CHANGED ||
    eventType === GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_FLAGGED ||
    eventType === GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_CLEARED
  ) {
    return "RATIOS";
  }
  return "GOVERNANCE";
}

function extractMetadataDetails(metadata: unknown): string[] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return [];
  }
  const details = (metadata as Record<string, unknown>).details;
  return Array.isArray(details) ? details.map((item) => String(item)) : [];
}

async function list(rawInput: unknown): Promise<ListGroupAuditLogsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      filter: z.enum(["ALL", "EXPENSES", "RULES", "SETTLEMENTS"]).optional(),
      searchQuery: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  let output: Awaited<ReturnType<typeof auditLogsService.list>>;
  try {
    output = await auditLogsService.list(request);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          pagination: buildPaginationMeta(0, request.page, request.pageSize),
          groupId: request.groupId,
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  const actorIds = output.entries
    .map((entry) => entry.actor_id)
    .filter((id): id is string => Boolean(id));
  const userById = await hydrateUsersMap(actorIds);

  return {
    data: output.entries.map((entry) =>
      GroupAuditLogResource.from({
        ...entry,
        category: resolveAuditCategory(entry.event_type),
        actor: entry.actor_id ? (userById.get(entry.actor_id) ?? null) : null,
        details: extractMetadataDetails(entry.metadata),
      }),
    ),
    meta: {
      pagination: buildPaginationMeta(
        output.totalCount,
        request.page,
        request.pageSize,
      ),
      groupId: output.groupId,
      totalCount: output.totalCount,
    },
  };
}

export const auditLogsController = {
  list,
};
