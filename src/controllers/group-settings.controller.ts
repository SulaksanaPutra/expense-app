import { z } from "zod";
import {
  GroupSettingResource,
  type GetGroupSettingsResponse,
  type UpdateGroupSettingsResponse,
} from "@/dto/group-settings";
import { AccessDeniedError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupSettingsService } from "@/services/group-settings.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { MEMBER_ROLE, MEMBER_STATUS } from "@/types";

async function get(rawInput: unknown): Promise<GetGroupSettingsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const membership = await groupMembersService.getByGroupAndUser(
    request.groupId,
    userId,
  );
  if (membership.status !== MEMBER_STATUS.ACTIVE) {
    throw new AccessDeniedError({ code: "GROUP_MEMBER_REQUIRED" });
  }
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

  const userId = await sessionService.getUserId();
  const membership = await groupMembersService.getByGroupAndUser(
    request.groupId,
    userId,
  );
  if (
    membership.status !== MEMBER_STATUS.ACTIVE ||
    membership.role !== MEMBER_ROLE.ADMIN
  ) {
    throw new AccessDeniedError({ code: "GROUP_ADMIN_REQUIRED" });
  }

  if (request.defaultSettlementHandleId) {
    await transactionsService.setDefaultSettlementHandle({
      handleId: request.defaultSettlementHandleId,
    });
  }

  const setting = await groupSettingsService.upsert(request.groupId, {
    autoSettleOnReset: request.autoSettleOnReset,
    allowAnyMemberAddExpense: request.allowAnyMemberAddExpense,
    requireReceiptOver100: request.requireReceiptOver100,
    sendCycleCloseReminders: request.sendCycleCloseReminders,
  });

  return {
    data: GroupSettingResource.from(setting),
  };
}

export const groupSettingsController = {
  get,
  update,
};
