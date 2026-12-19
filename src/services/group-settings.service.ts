import type { UpdateGroupSettingsRequest } from "@/dto/group-settings";
import { authSession } from "@/lib/auth/session";
import type {
  GroupSetting,
  GroupSettingInsert,
  GroupSettingUpdate,
} from "@/types";

async function getByGroup(groupId: string): Promise<GroupSetting> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_settings")
    .select("*")
    .eq("group_id", groupId)
    .single();
}

async function listByGroups(groupIds: string[]): Promise<GroupSetting[]> {
  const uniqueGroupIds = Array.from(new Set(groupIds.filter(Boolean)));
  const supabase = await authSession.getClient();
  return supabase
    .from("group_settings")
    .select("*")
    .in("group_id", uniqueGroupIds);
}

async function upsert(
  groupId: string,
  request: Omit<UpdateGroupSettingsRequest, "groupId">,
): Promise<GroupSetting> {
  const supabase = await authSession.getClient();
  const payload: GroupSettingInsert = {
    group_id: groupId,
    ...(request.autoSettleOnReset !== undefined
      ? { auto_settle_on_reset: request.autoSettleOnReset }
      : {}),
    ...(request.allowAnyMemberAddExpense !== undefined
      ? { allow_any_member_add_expense: request.allowAnyMemberAddExpense }
      : {}),
    ...(request.requireReceiptOver100 !== undefined
      ? { require_receipt_over_100: request.requireReceiptOver100 }
      : {}),
    ...(request.sendCycleCloseReminders !== undefined
      ? { send_cycle_close_reminders: request.sendCycleCloseReminders }
      : {}),
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from("group_settings")
    .upsert(payload, { onConflict: "group_id" })
    .select("*")
    .single();
}

async function update(
  groupId: string,
  request: Omit<UpdateGroupSettingsRequest, "groupId">,
): Promise<GroupSetting> {
  const supabase = await authSession.getClient();
  const payload: GroupSettingUpdate = {
    ...(request.autoSettleOnReset !== undefined
      ? { auto_settle_on_reset: request.autoSettleOnReset }
      : {}),
    ...(request.allowAnyMemberAddExpense !== undefined
      ? { allow_any_member_add_expense: request.allowAnyMemberAddExpense }
      : {}),
    ...(request.requireReceiptOver100 !== undefined
      ? { require_receipt_over_100: request.requireReceiptOver100 }
      : {}),
    ...(request.sendCycleCloseReminders !== undefined
      ? { send_cycle_close_reminders: request.sendCycleCloseReminders }
      : {}),
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from("group_settings")
    .update(payload)
    .eq("group_id", groupId)
    .select("*")
    .single();
}

export const groupSettingsService = {
  getByGroup,
  listByGroups,
  upsert,
  update,
};
