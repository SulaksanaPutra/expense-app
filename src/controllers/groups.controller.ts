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
import { AccessDeniedError, DomainConflictError, RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import {
  archiveGroupSchema,
  createGroupSchema,
  groupIdSchema,
  listGroupsSchema,
  updateGroupSchema,
} from "@/lib/validation-schemas";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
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
  type GroupType,
  type MemberRole,
} from "@/types";

async function list(rawInput: unknown = {}): Promise<ListGroupsResponse> {
  const request = parseInput(z.unknown().pipe(listGroupsSchema), rawInput);

  const userId = await sessionService.getUserId();
  const [memberships, output] = await Promise.all([
    groupMembersService.listByUser(userId),
    groupsService.list(request),
  ]);

  const roleByGroupId = new Map<string, MemberRole>(memberships.map((m) => [m.group_id, m.role]));

  return {
    data: GroupResource.fromMany(
      output.groups.map((group) => ({ ...group, currentUserRole: roleByGroupId.get(group.id) ?? null })),
    ),
    meta: { ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}), totalCount: output.totalCount },
  };
}

async function getById(rawInput: unknown): Promise<ApiResponse<GroupResource>> {
  const request = parseInput(z.unknown().pipe(groupIdSchema), rawInput);
  const userId = await sessionService.getUserId();

  let membership: Awaited<ReturnType<typeof groupMembersService.getByGroupAndUser>>;
  try {
    membership = await groupMembersService.getByGroupAndUser(request.groupId, userId);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
    }
    throw err;
  }

  if (membership.status !== MEMBER_STATUS.ACTIVE) {
    throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
  }

  const group = await groupsService.getById(request.groupId);
  return { data: GroupResource.from({ ...group, currentUserRole: membership.role }) };
}

async function create(rawInput: unknown): Promise<CreateGroupResponse> {
  const request: CreateGroupRequest = parseInput(
    z.unknown().pipe(createGroupSchema),
    rawInput,
  );

  await sessionService.getUserId();

  const slugBase = request.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const slug = `${slugBase || GROUP_DEFAULTS.DEFAULT_SLUG_PREFIX}-${randomBytes(3).toString("hex")}`;
  const resolvedGroupType: GroupType =
    request.groupType ??
    (request.category === GROUP_CATEGORY.HOME || request.category === GROUP_CATEGORY.UTILITIES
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
  return { data: GroupResource.from({ ...group, currentUserRole: MEMBER_ROLE.ADMIN }) };
}

async function update(rawInput: unknown): Promise<UpdateGroupResponse> {
  const request: UpdateGroupRequest = parseInput(
    z.unknown().pipe(updateGroupSchema),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );
  const existing = await groupsService.getById(request.groupId);
  if (existing.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({ code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED });
  }

  const updated = await groupsService.update(request.groupId, {
    ...(request.name !== undefined ? { name: request.name } : {}),
    ...(request.category !== undefined ? { category: request.category } : {}),
    ...(request.baseCurrency !== undefined ? { base_currency: request.baseCurrency.toUpperCase() } : {}),
    ...(request.splitMode !== undefined ? { split_mode: request.splitMode } : {}),
    ...(request.cycleResetDay !== undefined ? { cycle_reset_day: request.cycleResetDay } : {}),
  });

  return { data: GroupResource.from({ ...updated, currentUserRole: MEMBER_ROLE.ADMIN }) };
}

async function archive(rawInput: unknown): Promise<ArchiveGroupResponse> {
  const request = parseInput(z.unknown().pipe(archiveGroupSchema), rawInput);

  const userId = await sessionService.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const leasePromptSnoozedUntil =
    typeof request.snoozeLeasePromptDays === "number"
      ? new Date(Date.now() + Math.trunc(request.snoozeLeasePromptDays) * 86_400_000).toISOString()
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
  const userId = await sessionService.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );
}

async function restore(rawInput: unknown): Promise<RestoreGroupResponse> {
  const request = parseInput(z.unknown().pipe(groupIdSchema), rawInput);
  await authorizeGroupAdmin(request.groupId);

  const restored = await groupsService.restore(request.groupId, GROUP_STATUS.ACTIVE);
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

async function remove(rawInput: unknown): Promise<ApiResponse<{ groupId: string }>> {
  const request = parseInput(z.unknown().pipe(groupIdSchema), rawInput);
  await authorizeGroupAdmin(request.groupId);

  const deleted = await groupsService.remove(request.groupId);
  return { data: { groupId: deleted.id } };
}

export const groupsController = { list, getById, create, update, archive, restore, remove };
