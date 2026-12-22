import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  GroupMemberResource,
  type ListGroupMembersResponse,
  type UpdateGroupMemberSharesRequest,
  type UpdateGroupMemberSharesResponse,
} from "@/dto/group-members";
import { UserResource } from "@/dto/users";
import {
  assertActiveGroupAdmin,
  assertActiveGroupMember,
} from "@/lib/auth/guards";
import {
  AccessDeniedError,
  RecordNotFoundError,
  ValidationError,
} from "@/lib/errors";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { authSession } from "@/lib/auth/session";
import { usersService } from "@/services/users.service";
import {
  GROUP_MEMBER_ERROR_CODES,
  GROUP_SHARE_ERROR_CODES,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
} from "@/types";

async function list(rawInput: unknown = {}): Promise<ListGroupMembersResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      groupIds: z.array(z.uuid()).max(200).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  const currentUserId = await authSession.getUserId();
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

async function updateShares(
  rawInput: unknown,
): Promise<UpdateGroupMemberSharesResponse> {
  const request: UpdateGroupMemberSharesRequest = parseInput(
    z.object({
      groupId: z.uuid(),
      splitMode: z
        .enum([
          SPLIT_MODE.EQUAL,
          SPLIT_MODE.PERCENTAGE,
          SPLIT_MODE.SHARES,
          SPLIT_MODE.CUSTOM,
        ])
        .optional(),
      memberShares: z
        .array(
          z.object({
            userId: z.uuid(),
            sharePercentage: z.number().finite().min(0).max(100).optional(),
            shareUnits: z.number().int().positive().optional(),
          }),
        )
        .min(1),
    }),
    rawInput,
  );

  const currentUserId = await authSession.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, currentUserId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const { members } = await groupMembersService.listByGroup(request.groupId, {
    page: 1,
    pageSize: 200,
  });
  const activeMemberIds = new Set(
    members
      .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
      .map((m) => m.user_id),
  );
  const splitMode = request.splitMode ?? SPLIT_MODE.PERCENTAGE;
  const seen = new Set<string>();
  const duplicateOrInactive = request.memberShares.find((item) => {
    if (seen.has(item.userId)) return true;
    seen.add(item.userId);
    return false;
  });
  if (duplicateOrInactive) {
    throw new ValidationError(GROUP_SHARE_ERROR_CODES.DUPLICATE_MEMBER_SHARE);
  }
  if (request.memberShares.some((item) => !activeMemberIds.has(item.userId))) {
    throw new ValidationError(GROUP_SHARE_ERROR_CODES.INACTIVE_MEMBER_SHARE);
  }

  let normalizedShares: Array<{
    userId: string;
    sharePercentage: number;
    shareUnits?: number;
  }>;
  if (splitMode === SPLIT_MODE.SHARES) {
    if (
      request.memberShares.some(
        (item) =>
          typeof item.shareUnits !== "number" ||
          !Number.isInteger(item.shareUnits) ||
          item.shareUnits < 1,
      )
    ) {
      throw new ValidationError(GROUP_SHARE_ERROR_CODES.INVALID_SHARE_UNITS);
    }
    const totalUnits = request.memberShares.reduce(
      (sum, item) => sum + (item.shareUnits as number),
      0,
    );
    let assignedBps = 0;
    normalizedShares = request.memberShares.map((item, idx) => {
      const units = item.shareUnits as number;
      const sharePercentage =
        idx === request.memberShares.length - 1
          ? Number(((10_000 - assignedBps) / 100).toFixed(2))
          : ((): number => {
              const bps = Math.round((units / totalUnits) * 10_000);
              assignedBps += bps;
              return Number((bps / 100).toFixed(2));
            })();
      return { userId: item.userId, sharePercentage, shareUnits: units };
    });
  } else {
    if (
      request.memberShares.some(
        (item) =>
          typeof item.sharePercentage !== "number" ||
          !Number.isFinite(item.sharePercentage) ||
          item.sharePercentage < 0 ||
          item.sharePercentage > 100,
      )
    ) {
      throw new ValidationError(
        GROUP_SHARE_ERROR_CODES.INVALID_SHARE_PERCENTAGE,
      );
    }
    if (
      request.memberShares.some((item) => {
        const scaled = (item.sharePercentage as number) * 100;
        return Math.abs(scaled - Math.round(scaled)) > 1e-6;
      })
    ) {
      throw new ValidationError(
        GROUP_SHARE_ERROR_CODES.INVALID_SHARE_PRECISION,
      );
    }
    const totalBps = request.memberShares.reduce(
      (sum, item) => sum + Math.round((item.sharePercentage as number) * 100),
      0,
    );
    if (totalBps !== 10_000) {
      throw new ValidationError(GROUP_SHARE_ERROR_CODES.SHARE_TOTAL_MISMATCH);
    }
    normalizedShares = request.memberShares.map((item) => ({
      userId: item.userId,
      sharePercentage: Number(
        (Math.round((item.sharePercentage as number) * 100) / 100).toFixed(2),
      ),
      ...(item.shareUnits !== undefined ? { shareUnits: item.shareUnits } : {}),
    }));
  }

  const updatedRows = await groupMembersService.updateSharesBatch(
    request.groupId,
    normalizedShares,
  );
  const userById = await hydrateMapById(
    updatedRows.map((row) => row.user_id),
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );

  return {
    data: GroupMemberResource.fromMany(
      updatedRows.map((row) => ({
        ...row,
        user:
          userById.get(row.user_id) ?? buildFallbackUserResource(row.user_id),
        isCurrentUser: row.user_id === currentUserId,
        isGuest: false,
      })),
    ),
  };
}

export const groupMembersController = {
  list,
  add,
  updateRole,
  updateShares,
  remove,
};
