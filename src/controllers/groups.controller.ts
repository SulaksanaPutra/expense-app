import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  ArchiveGroupResource,
  GroupResource,
  type ArchiveGroupResponse,
  type CreateGroupRequest,
  type CreateGroupResponse,
  type ListGroupsResponse,
  type RestoreGroupResponse,
  type UpdateGroupRequest,
  type UpdateGroupResponse,
} from "@/dto/groups";
import { assertActiveGroupAdmin } from "@/lib/auth/guards";
import {
  AccessDeniedError,
  DomainConflictError,
  RecordNotFoundError,
  ValidationError,
} from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { authSession } from "@/lib/auth/session";
import { transactionsService } from "@/services/transactions.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_CATEGORY,
  GROUP_DEFAULTS,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type GroupType,
  type MemberRole,
} from "@/types";

async function list(rawInput: unknown = {}): Promise<ListGroupsResponse> {
  const request = parseInput(
    z.object({
      status: z
        .enum([
          GROUP_STATUS.ACTIVE,
          GROUP_STATUS.NEEDS_RATIO_UPDATE,
          GROUP_STATUS.ARCHIVED,
        ])
        .optional(),
      cycleSlug: z.string().optional(),
      q: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  const [memberships, output] = await Promise.all([
    groupMembersService.listByUser(userId),
    groupsService.list(request),
  ]);

  const roleByGroupId = new Map<string, MemberRole>(
    memberships.map((m) => [m.group_id, m.role]),
  );

  return {
    data: GroupResource.fromMany(
      output.groups.map((group) => ({
        ...group,
        currentUserRole: roleByGroupId.get(group.id) ?? null,
      })),
    ),
    meta: {
      ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
      totalCount: output.totalCount,
    },
  };
}

async function getById(rawInput: unknown): Promise<ApiResponse<GroupResource>> {
  const request = parseInput(z.object({ groupId: z.uuid() }), rawInput);
  const userId = await authSession.getUserId();

  let membership: Awaited<
    ReturnType<typeof groupMembersService.getByGroupAndUser>
  >;
  try {
    membership = await groupMembersService.getByGroupAndUser(
      request.groupId,
      userId,
    );
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      throw new AccessDeniedError({
        code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
      });
    }
    throw err;
  }

  if (membership.status !== MEMBER_STATUS.ACTIVE) {
    throw new AccessDeniedError({
      code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
    });
  }

  const group = await groupsService.getById(request.groupId);
  return {
    data: GroupResource.from({ ...group, currentUserRole: membership.role }),
  };
}

async function create(rawInput: unknown): Promise<CreateGroupResponse> {
  const request: CreateGroupRequest = parseInput(
    z.object({
      name: z.string().trim().min(1).max(120),
      category: z.enum([
        GROUP_CATEGORY.HOME,
        GROUP_CATEGORY.TRIP,
        GROUP_CATEGORY.DINING,
        GROUP_CATEGORY.UTILITIES,
        GROUP_CATEGORY.OTHER,
      ]),
      groupType: z
        .enum([GROUP_TYPE.RESIDENTIAL, GROUP_TYPE.TRIP, GROUP_TYPE.RECURRING])
        .optional(),
      baseCurrency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .transform((v: string): string => v.toUpperCase()),
      splitMode: z.enum([
        SPLIT_MODE.EQUAL,
        SPLIT_MODE.PERCENTAGE,
        SPLIT_MODE.SHARES,
        SPLIT_MODE.CUSTOM,
      ]),
      operationalBudgetCents: z
        .number()
        .int()
        .refine((v: number): boolean => Number.isSafeInteger(v) && v >= 0)
        .nullable()
        .optional(),
      billingCycleAnchorDay: z.number().int().min(1).max(28),
    }),
    rawInput,
  );

  await authSession.getUserId();

  const slugBase = request.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const slug = `${slugBase || GROUP_DEFAULTS.DEFAULT_SLUG_PREFIX}-${randomBytes(3).toString("hex")}`;
  const resolvedGroupType: GroupType =
    request.groupType ??
    (request.category === GROUP_CATEGORY.HOME ||
    request.category === GROUP_CATEGORY.UTILITIES
      ? GROUP_TYPE.RESIDENTIAL
      : request.category === GROUP_CATEGORY.TRIP
        ? GROUP_TYPE.TRIP
        : GROUP_TYPE.RECURRING);

  const created = await transactionsService.createGroupWithAdmin({
    name: request.name,
    slug,
    groupType: resolvedGroupType,
    category: request.category,
    baseCurrency: request.baseCurrency.toUpperCase(),
    splitMode: request.splitMode,
    billingCycleAnchorDay: request.billingCycleAnchorDay,
  });

  const group = await groupsService.getById(created.groupId);
  return {
    data: GroupResource.from({ ...group, currentUserRole: MEMBER_ROLE.ADMIN }),
  };
}

async function update(rawInput: unknown): Promise<UpdateGroupResponse> {
  const request: UpdateGroupRequest = parseInput(
    z.object({
      groupId: z.uuid(),
      name: z.string().trim().min(1).max(120).optional(),
      category: z
        .enum([
          GROUP_CATEGORY.HOME,
          GROUP_CATEGORY.TRIP,
          GROUP_CATEGORY.DINING,
          GROUP_CATEGORY.UTILITIES,
          GROUP_CATEGORY.OTHER,
        ])
        .optional(),
      baseCurrency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .transform((v: string): string => v.toUpperCase())
        .optional(),
      splitMode: z
        .enum([
          SPLIT_MODE.EQUAL,
          SPLIT_MODE.PERCENTAGE,
          SPLIT_MODE.SHARES,
          SPLIT_MODE.CUSTOM,
        ])
        .optional(),
      cycleResetDay: z.number().int().min(1).max(28).optional(),
      memberShares: z
        .array(
          z.object({
            userId: z.uuid(),
            sharePercentage: z.number().finite().min(0).max(100).optional(),
            shareUnits: z.number().int().positive().optional(),
          }),
        )
        .min(1)
        .optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );
  const existing = await groupsService.getById(request.groupId);
  if (existing.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({
      code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
    });
  }

  let normalizedMemberShares:
    | Array<{ userId: string; sharePercentage: number; shareUnits?: number }>
    | undefined;

  if (request.memberShares) {
    const effectiveSplitMode = request.splitMode ?? existing.split_mode;
    const { members } = await groupMembersService.listByGroup(request.groupId, {
      page: 1,
      pageSize: 200,
    });
    const activeMemberIds = new Set(
      members
        .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
        .map((m) => m.user_id),
    );
    const seen = new Set<string>();
    for (const item of request.memberShares) {
      if (seen.has(item.userId)) {
        throw new ValidationError(
          "Duplicate member allocation in memberShares.",
        );
      }
      seen.add(item.userId);
      if (!activeMemberIds.has(item.userId)) {
        throw new ValidationError(
          "Member shares can only be assigned to active group members.",
        );
      }
    }

    if (effectiveSplitMode === SPLIT_MODE.SHARES) {
      let totalUnits = 0;
      for (const item of request.memberShares) {
        if (
          typeof item.shareUnits !== "number" ||
          !Number.isInteger(item.shareUnits) ||
          item.shareUnits < 1
        ) {
          throw new ValidationError(
            "Each member must have a positive integer shareUnits value in SHARES mode.",
          );
        }
        totalUnits += item.shareUnits;
      }
      let assignedBps = 0;
      normalizedMemberShares = request.memberShares.map((item, idx) => {
        const units = item.shareUnits as number;
        let sharePercentage: number;
        if (idx === request.memberShares!.length - 1) {
          sharePercentage = Number(((10_000 - assignedBps) / 100).toFixed(2));
        } else {
          const bps = Math.round((units / totalUnits) * 10_000);
          assignedBps += bps;
          sharePercentage = Number((bps / 100).toFixed(2));
        }
        return {
          userId: item.userId,
          sharePercentage,
          shareUnits: units,
        };
      });
    } else {
      let totalBps = 0;
      normalizedMemberShares = request.memberShares.map((item) => {
        if (
          typeof item.sharePercentage !== "number" ||
          !Number.isFinite(item.sharePercentage) ||
          item.sharePercentage < 0 ||
          item.sharePercentage > 100
        ) {
          throw new ValidationError(
            "Each member sharePercentage must be a number between 0 and 100.",
          );
        }
        const scaled = item.sharePercentage * 100;
        const bps = Math.round(scaled);
        if (Math.abs(scaled - bps) > 1e-6) {
          throw new ValidationError(
            "Share percentages support up to 2 decimal places.",
          );
        }
        totalBps += bps;
        return {
          userId: item.userId,
          sharePercentage: Number((bps / 100).toFixed(2)),
          ...(item.shareUnits !== undefined
            ? { shareUnits: item.shareUnits }
            : {}),
        };
      });
      if (totalBps !== 10_000) {
        throw new ValidationError(
          `Split percentages must sum to 100.00% (currently ${(totalBps / 100).toFixed(2)}%).`,
        );
      }
    }
  }

  const updated = await groupsService.update(request.groupId, {
    ...(request.name !== undefined ? { name: request.name } : {}),
    ...(request.category !== undefined ? { category: request.category } : {}),
    ...(request.baseCurrency !== undefined
      ? { base_currency: request.baseCurrency.toUpperCase() }
      : {}),
    ...(request.splitMode !== undefined
      ? { split_mode: request.splitMode }
      : {}),
    ...(request.cycleResetDay !== undefined
      ? { cycle_reset_day: request.cycleResetDay }
      : {}),
    ...(normalizedMemberShares &&
    existing.status === GROUP_STATUS.NEEDS_RATIO_UPDATE
      ? { status: GROUP_STATUS.ACTIVE }
      : {}),
  });

  let updatedShares:
    | Array<{ userId: string; sharePercentage: number; shareUnits: number }>
    | undefined;
  if (normalizedMemberShares) {
    const updatedRows = await groupsService.updateMemberShares(
      request.groupId,
      normalizedMemberShares,
    );
    updatedShares = updatedRows.map((row) => ({
      userId: row.user_id,
      sharePercentage: row.share_percentage,
      shareUnits: row.share_units,
    }));
  }

  return {
    data: GroupResource.from({
      ...updated,
      currentUserRole: MEMBER_ROLE.ADMIN,
    }),
    ...(updatedShares ? { meta: { memberShares: updatedShares } } : {}),
  };
}

async function archive(rawInput: unknown): Promise<ArchiveGroupResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      tripAutoArchiveEnabled: z.boolean().optional(),
      tripAutoArchiveDays: z.number().int().min(1).max(365).optional(),
      residentialLeasePromptEnabled: z.boolean().optional(),
      snoozeLeasePromptDays: z.number().int().min(1).max(365).optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const leasePromptSnoozedUntil =
    typeof request.snoozeLeasePromptDays === "number"
      ? new Date(
          Date.now() + Math.trunc(request.snoozeLeasePromptDays) * 86_400_000,
        ).toISOString()
      : undefined;

  const archived = await groupsService.archive(request.groupId, userId, {
    tripAutoArchiveEnabled: request.tripAutoArchiveEnabled,
    tripAutoArchiveDays: request.tripAutoArchiveDays,
    residentialLeasePromptEnabled: request.residentialLeasePromptEnabled,
    leasePromptSnoozedUntil,
  });

  return {
    data: ArchiveGroupResource.from({
      groupId: archived.id,
      status: archived.status,
      tripAutoArchiveEnabled: archived.trip_auto_archive_enabled,
      tripAutoArchiveDays: archived.trip_auto_archive_days,
      residentialLeasePromptEnabled: archived.residential_lease_prompt_enabled,
      leasePromptSnoozedUntil: archived.lease_prompt_snoozed_until,
      archivedAt: archived.archived_at,
    }),
  };
}

async function authorizeGroupAdmin(groupId: string): Promise<void> {
  const userId = await authSession.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );
}

async function restore(rawInput: unknown): Promise<RestoreGroupResponse> {
  const request = parseInput(z.object({ groupId: z.uuid() }), rawInput);
  await authorizeGroupAdmin(request.groupId);

  const restored = await groupsService.restore(
    request.groupId,
    GROUP_STATUS.ACTIVE,
  );
  return {
    data: ArchiveGroupResource.from({
      groupId: restored.id,
      status: restored.status,
      tripAutoArchiveEnabled: restored.trip_auto_archive_enabled,
      tripAutoArchiveDays: restored.trip_auto_archive_days,
      residentialLeasePromptEnabled: restored.residential_lease_prompt_enabled,
      leasePromptSnoozedUntil: restored.lease_prompt_snoozed_until,
      archivedAt: restored.archived_at,
    }),
  };
}

async function remove(
  rawInput: unknown,
): Promise<ApiResponse<{ groupId: string }>> {
  const request = parseInput(z.object({ groupId: z.uuid() }), rawInput);
  await authorizeGroupAdmin(request.groupId);

  const deleted = await groupsService.remove(request.groupId);
  return { data: { groupId: deleted.id } };
}

export const groupsController = {
  list,
  getById,
  create,
  update,
  archive,
  restore,
  remove,
};
