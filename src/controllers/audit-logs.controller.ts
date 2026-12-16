import { z } from "zod";
import {
  GroupAuditLogResource,
  type ListGroupAuditLogsResponse,
} from "@/dto/audit-logs";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { hydrateMapById } from "@/lib/transform/hydration";
import { buildPaginationMeta } from "@/lib/api/pagination";
import { parseInput } from "@/lib/validation";
import { auditLogsService } from "@/services/audit-logs.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { usersService } from "@/services/users.service";
import {
  AUDIT_LOG_CATEGORIES,
  AUDIT_LOG_FILTERS,
  GROUP_AUDIT_EVENT_TYPE,
} from "@/types";

async function list(rawInput: unknown): Promise<ListGroupAuditLogsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      filter: z
        .enum([
          AUDIT_LOG_FILTERS.ALL,
          AUDIT_LOG_FILTERS.EXPENSES,
          AUDIT_LOG_FILTERS.RULES,
          AUDIT_LOG_FILTERS.SETTLEMENTS,
        ])
        .optional(),
      searchQuery: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => sessionService.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );

  const output = await auditLogsService.list(request);

  const actorIds = output.entries
    .map((entry) => entry.actor_id)
    .filter((id): id is string => Boolean(id));
  const userById = await hydrateMapById(
    actorIds,
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  return {
    data: GroupAuditLogResource.fromMany(
      output.entries.map((entry) => {
        const category: GroupAuditLogResource["category"] =
          entry.event_type === GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED
            ? AUDIT_LOG_CATEGORIES.LEDGER
            : entry.event_type === GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED ||
                entry.event_type ===
                  GROUP_AUDIT_EVENT_TYPE.SPLIT_MODE_CHANGED ||
                entry.event_type ===
                  GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_FLAGGED ||
                entry.event_type ===
                  GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_CLEARED
              ? AUDIT_LOG_CATEGORIES.RATIOS
              : AUDIT_LOG_CATEGORIES.GOVERNANCE;

        const rawDetails =
          entry.metadata &&
          typeof entry.metadata === "object" &&
          !Array.isArray(entry.metadata)
            ? (entry.metadata as Record<string, unknown>).details
            : undefined;
        const details = Array.isArray(rawDetails)
          ? rawDetails.map((item) => String(item))
          : [];

        return {
          ...entry,
          category,
          actor: entry.actor_id ? (userById.get(entry.actor_id) ?? null) : null,
          details,
        };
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
