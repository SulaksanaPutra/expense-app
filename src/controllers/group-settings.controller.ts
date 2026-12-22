import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  GroupSettingResource,
  type GetGroupSettingsResponse,
  type UpdateGroupSettingsResponse,
} from "@/dto/group-settings";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { AccessDeniedError, DomainConflictError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupSettingsService } from "@/services/group-settings.service";
import { groupsService } from "@/services/groups.service";
import { authSession } from "@/lib/auth/session";
import { transactionsService } from "@/services/transactions.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
} from "@/types";

async function get(rawInput: unknown): Promise<GetGroupSettingsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => authSession.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );
  const setting = await groupSettingsService.getByGroup(request.groupId);

  return {
    data: GroupSettingResource.from(setting),
  };
}

async function update(rawInput: unknown): Promise<UpdateGroupSettingsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      autoSettleOnReset: z.boolean().optional(),
      allowAnyMemberAddExpense: z.boolean().optional(),
      requireReceiptOver100: z.boolean().optional(),
      sendCycleCloseReminders: z.boolean().optional(),
      defaultSettlementHandleId: z.uuid().optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  const membership = await groupMembersService.getByGroupAndUser(
    request.groupId,
    userId,
  );
  if (
    membership.status !== MEMBER_STATUS.ACTIVE ||
    membership.role !== MEMBER_ROLE.ADMIN
  ) {
    throw new AccessDeniedError({
      code: GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
    });
  }

  const existing = await groupsService.getById(request.groupId);
  if (existing.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({
      code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
    });
  }

  const setting = await transactionsService.updateGroupSettingsAtomic({
    groupId: request.groupId,
    userId,
    autoSettleOnReset: request.autoSettleOnReset,
    allowAnyMemberAddExpense: request.allowAnyMemberAddExpense,
    requireReceiptOver100: request.requireReceiptOver100,
    sendCycleCloseReminders: request.sendCycleCloseReminders,
    defaultSettlementHandleId: request.defaultSettlementHandleId ?? null,
  });

  return {
    data: GroupSettingResource.from(setting),
  };
}

async function list(
  rawInput: unknown = {},
): Promise<ApiResponse<GroupSettingResource[]>> {
  const request = parseInput(
    z
      .object({
        groupIds: z.array(z.uuid()).max(200).optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const userId = await authSession.getUserId();
  const memberships = await groupMembersService.listByUser(userId);
  const allowedGroupIds = memberships
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.group_id);
  const targetGroupIds = request.groupIds
    ? request.groupIds.filter((id) => allowedGroupIds.includes(id))
    : allowedGroupIds;
  if (targetGroupIds.length === 0) {
    return { data: [] };
  }
  const settings = await groupSettingsService.listByGroups(targetGroupIds);
  return {
    data: GroupSettingResource.fromMany(settings),
  };
}

export const groupSettingsController = {
  get,
  list,
  update,
};
