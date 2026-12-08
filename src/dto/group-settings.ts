import { createTransformer } from "@/lib/transform";
import type { GroupSetting } from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

export interface GetGroupSettingsRequest {
  groupId: Uuid;
}

export interface UpdateGroupSettingsRequest {
  groupId: Uuid;
  autoSettleOnReset?: boolean;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  sendCycleCloseReminders?: boolean;
}

export interface GetGroupSettingsOutput {
  setting: GroupSetting;
}

export interface UpdateGroupSettingsOutput {
  setting: GroupSetting;
}

export interface GroupSettingResource {
  groupId: Uuid;
  autoSettleOnReset: boolean;
  allowAnyMemberAddExpense: boolean;
  requireReceiptOver100: boolean;
  sendCycleCloseReminders: boolean;
  updatedAt: IsoDateString;
}

export const GroupSettingResource = createTransformer<
  GroupSetting,
  GroupSettingResource
>("GroupSettingResource", {
  groupId: "group_id",
  autoSettleOnReset: "auto_settle_on_reset",
  allowAnyMemberAddExpense: "allow_any_member_add_expense",
  requireReceiptOver100: "require_receipt_over_100",
  sendCycleCloseReminders: "send_cycle_close_reminders",
  updatedAt: "updated_at",
});

export type GetGroupSettingsResponse = ApiResponse<GroupSettingResource>;

export type UpdateGroupSettingsResponse = ApiResponse<GroupSettingResource>;
