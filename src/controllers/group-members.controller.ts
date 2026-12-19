import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  GroupMemberResource,
  type ListGroupMembersResponse,
} from "@/dto/group-members";
import { UserResource } from "@/dto/users";
import {
  assertActiveGroupAdmin,
  assertActiveGroupMember,
} from "@/lib/auth/guards";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { authSession } from "@/lib/auth/session";
import { usersService } from "@/services/users.service";
import { GROUP_MEMBER_ERROR_CODES, MEMBER_ROLE, MEMBER_STATUS } from "@/types";

async function list(rawInput: unknown = {}): Promise<ListGroupMembersResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      groupIds: z.array(z.uuid()).max(200).optional(),
      currentUserId: z.uuid().optional(),
      allowedGroupIds: z.array(z.uuid()).max(200).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  const currentUserId = request.currentUserId ?? (await authSession.getUserId());
  let members;
  let totalCount: number;

  if (request.groupId) {
    const groupId = request.groupId;
    let membership;
    try {
      membership = await groupMembersService.getByGroupAndUser(
        groupId,
        currentUserId,
      );
    } catch (error) {
      if (error instanceof RecordNotFoundError) {
        throw new AccessDeniedError({
          code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
        });
      }
      throw error;
    }
    if (!membership || membership.status !== MEMBER_STATUS.ACTIVE) {
      throw new AccessDeniedError({
        code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
      });
    }

    const output = await groupMembersService.listByGroup(groupId, request);
    members = output.members;
    totalCount = output.totalCount;
  } else if (request.allowedGroupIds) {
    const allowedGroupIdSet = new Set(request.allowedGroupIds);
    const targetGroupIds = request.groupIds
      ? request.groupIds.filter((id) => allowedGroupIdSet.has(id))
      : request.allowedGroupIds;
    if (targetGroupIds.length === 0) {
      return { data: [], meta: { totalCount: 0 } };
    }
    members = await groupMembersService.listByGroups(targetGroupIds);
    totalCount = members.length;
  } else if (request.groupIds) {
    if (request.groupIds.length === 0) {
      return { data: [], meta: { totalCount: 0 } };
    }
    const [memberships, allRequestedMembers] = await Promise.all([
      groupMembersService.listByUser(currentUserId),
      groupMembersService.listByGroups(request.groupIds),
    ]);
    const allowedGroupIdSet = new Set(
      memberships
        .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
        .map((m) => m.group_id),
    );
    members = allRequestedMembers.filter((m) =>
      allowedGroupIdSet.has(m.group_id),
    );
    totalCount = members.length;
  } else {
    const memberships = await groupMembersService.listByUser(currentUserId);
    const targetGroupIds = memberships
      .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
      .map((m) => m.group_id);
    if (targetGroupIds.length === 0) {
      return { data: [], meta: { totalCount: 0 } };
    }
    members = await groupMembersService.listByGroups(targetGroupIds);
    totalCount = members.length;
  }

  const userById = await hydrateMapById(
    members.map((m) => m.user_id),
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );

  return {
    data: GroupMemberResource.fromMany(
      members.map((member) => ({
        ...member,
        user:
          userById.get(member.user_id) ??
          buildFallbackUserResource(member.user_id),
        isCurrentUser: member.user_id === currentUserId,
        isGuest: false,
      })),
    ),
    meta: {
      ...(request.groupId ? { groupId: request.groupId } : {}),
      totalCount,
    },
  };
}

async function add(
  rawInput: unknown,
): Promise<ApiResponse<GroupMemberResource>> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      userId: z.uuid(),
      role: z.enum([MEMBER_ROLE.ADMIN, MEMBER_ROLE.MEMBER]).optional(),
      sharePercentage: z.number().min(0).max(100).optional(),
      shareUnits: z.number().int().min(1).optional(),
    }),
    rawInput,
  );

  const currentUserId = await authSession.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, currentUserId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const member = await groupMembersService.add({
    group_id: request.groupId,
    user_id: request.userId,
    role: request.role ?? MEMBER_ROLE.MEMBER,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: request.sharePercentage ?? 0,
    share_units: request.shareUnits ?? 1,
  });

  const userById = await hydrateMapById(
    [member.user_id],
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );
  return {
    data: GroupMemberResource.from({
      ...member,
      user:
        userById.get(member.user_id) ??
        buildFallbackUserResource(member.user_id),
      isCurrentUser: member.user_id === currentUserId,
      isGuest: false,
    }),
  };
}

async function updateRole(
  rawInput: unknown,
): Promise<ApiResponse<GroupMemberResource>> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      userId: z.uuid(),
      role: z.enum([MEMBER_ROLE.ADMIN, MEMBER_ROLE.MEMBER]),
    }),
    rawInput,
  );

  const currentUserId = await authSession.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, currentUserId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const member = await groupMembersService.updateRole(
    request.groupId,
    request.userId,
    request.role,
  );

  const userById = await hydrateMapById(
    [member.user_id],
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );
  return {
    data: GroupMemberResource.from({
      ...member,
      user:
        userById.get(member.user_id) ??
        buildFallbackUserResource(member.user_id),
      isCurrentUser: member.user_id === currentUserId,
      isGuest: false,
    }),
  };
}

async function remove(
  rawInput: unknown,
): Promise<ApiResponse<{ groupId: string; userId: string }>> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      userId: z.uuid(),
    }),
    rawInput,
  );

  const currentUserId = await authSession.getUserId();
  const membership = await assertActiveGroupMember(
    async () => currentUserId,
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  if (request.userId !== currentUserId) {
    await assertActiveGroupAdmin(
      async () => membership,
      GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
    );
  }

  const removed = await groupMembersService.remove(
    request.groupId,
    request.userId,
  );

  return {
    data: {
      groupId: removed.group_id,
      userId: removed.user_id,
    },
  };
}

export const groupMembersController = {
  list,
  add,
  updateRole,
  remove,
};
