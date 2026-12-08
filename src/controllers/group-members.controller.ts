import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  GroupMemberResource,
  type ListGroupMembersResponse,
} from "@/dto/group-members";
import { UserResource } from "@/dto/users";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { usersService } from "@/services/users.service";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupMember,
  type User,
} from "@/types";

function buildFallbackUserResource(userId: string): UserResource {
  return {
    id: userId,
    fullName: "Unknown User",
    email: "",
    avatarUrl: null,
  };
}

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

async function requireActiveAdmin(
  groupId: string,
  userId: string,
): Promise<GroupMember> {
  const membership = await groupMembersService.getByGroupAndUser(groupId, userId);
  if (
    membership.status !== MEMBER_STATUS.ACTIVE ||
    membership.role !== MEMBER_ROLE.ADMIN
  ) {
    throw new AccessDeniedError({ code: "GROUP_ADMIN_REQUIRED" });
  }
  return membership;
}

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
  let membership: GroupMember;
  try {
    membership = await groupMembersService.getByGroupAndUser(
      request.groupId,
      currentUserId,
    );
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      throw new AccessDeniedError({ code: "GROUP_MEMBER_REQUIRED" });
    }
    throw err;
  }
  if (membership.status !== MEMBER_STATUS.ACTIVE) {
    throw new AccessDeniedError({ code: "GROUP_MEMBER_REQUIRED" });
  }

  let output: { members: GroupMember[]; totalCount: number };
  try {
    output = await groupMembersService.listByGroup(request.groupId, request);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          groupId: request.groupId,
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  const userById = await hydrateUsersMap(output.members.map((m) => m.user_id));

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
  await requireActiveAdmin(request.groupId, currentUserId);

  const member = await groupMembersService.add({
    group_id: request.groupId,
    user_id: request.userId,
    role: request.role ?? MEMBER_ROLE.MEMBER,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: request.sharePercentage ?? 0,
    share_units: request.shareUnits ?? 1,
  });

  const userById = await hydrateUsersMap([member.user_id]);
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
  await requireActiveAdmin(request.groupId, currentUserId);

  const member = await groupMembersService.updateRole(
    request.groupId,
    request.userId,
    request.role,
  );

  const userById = await hydrateUsersMap([member.user_id]);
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

  const currentUserId = await sessionService.getUserId();
  if (request.userId !== currentUserId) {
    await requireActiveAdmin(request.groupId, currentUserId);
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
