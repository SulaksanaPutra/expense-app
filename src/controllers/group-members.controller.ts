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
import { buildFallbackUserResource, hydrateMapById } from "@/lib/hydration";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import { GROUP_MEMBER_ERROR_CODES, MEMBER_ROLE, MEMBER_STATUS } from "@/types";

async function list(rawInput: unknown): Promise<ListGroupMembersResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  const currentUserId = await sessionService.getUserId();
  let membership: Awaited<
    ReturnType<typeof groupMembersService.getByGroupAndUser>
  >;
  try {
    membership = await groupMembersService.getByGroupAndUser(
      request.groupId,
      currentUserId,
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

  const output = await groupMembersService.listByGroup(request.groupId, request);

  const userById = await hydrateMapById(
    output.members.map((m) => m.user_id),
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );

  return {
    data: GroupMemberResource.fromMany(
      output.members.map((member) => ({
        ...member,
        user:
          userById.get(member.user_id) ??
          buildFallbackUserResource(member.user_id),
        isCurrentUser: member.user_id === currentUserId,
        isGuest: false,
      })),
    ),
    meta: {
      groupId: request.groupId,
      totalCount: output.totalCount,
    },
  };
}

async function add(rawInput: unknown): Promise<ApiResponse<GroupMemberResource>> {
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

  const currentUserId = await sessionService.getUserId();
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

  const currentUserId = await sessionService.getUserId();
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

  let currentUserId = "";
  await assertActiveGroupMember(
    async () => {
      currentUserId = await sessionService.getUserId();
      return currentUserId;
    },
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  if (request.userId === currentUserId) {
    const left = await transactionsService.leaveGroupAtomic(request.groupId);
    return {
      data: {
        groupId: left.groupId,
        userId: left.userId,
      },
    };
  }

  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, currentUserId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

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
