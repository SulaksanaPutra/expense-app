import type {
  NotificationPrefsRequest,
  UpdateUserSettingsRequest,
} from "@/dto/user-settings";
import { sessionService } from "@/services/session.service";
import type { UserSetting, UserSettingInsert, UserSettingUpdate } from "@/types";

function buildNotificationPrefs(
  input: NonNullable<UpdateUserSettingsRequest["notificationPrefs"]>,
  existingPrefs?: NotificationPrefsRequest,
): NotificationPrefsRequest {
  return {
    ...(existingPrefs ?? {}),
    ...(input.newExpenseAdded !== undefined ? { new_expense_added: input.newExpenseAdded } : {}),
    ...(input.settlementRecorded !== undefined ? { settlement_recorded: input.settlementRecorded } : {}),
    ...(input.cycleCloseReminder !== undefined ? { cycle_close_reminder: input.cycleCloseReminder } : {}),
    ...(input.monthlySummaryDigest !== undefined ? { monthly_summary_digest: input.monthlySummaryDigest } : {}),
    ...(input.smsNudgesOptIn !== undefined ? { sms_nudges_opt_in: input.smsNudgesOptIn } : {}),
    ...(input.autoSettlementReminders !== undefined ? { auto_settlement_reminders: input.autoSettlementReminders } : {}),
    ...(input.defaultSplitMethod !== undefined ? { default_split_method: input.defaultSplitMethod } : {}),
  };
}

async function getByUserId(userId: string): Promise<UserSetting> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("user_settings")
    .select("*")
    .eq("user_id", userId)
    .single();
}

async function upsert(
  userId: string,
  request: UpdateUserSettingsRequest,
  existingPrefs?: NotificationPrefsRequest,
): Promise<UserSetting> {
  const supabase = await sessionService.getClient();
  const payload: UserSettingInsert = {
    user_id: userId,
    ...(request.autoIncludeInExpenses !== undefined
      ? { auto_include_in_expenses: request.autoIncludeInExpenses }
      : {}),
    ...(request.notificationPrefs !== undefined
      ? { notification_prefs: buildNotificationPrefs(request.notificationPrefs, existingPrefs) }
      : {}),
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from("user_settings")
    .upsert(payload, { onConflict: "user_id" })
    .select("*")
    .single();
}

async function update(
  userId: string,
  request: UpdateUserSettingsRequest,
  existingPrefs?: NotificationPrefsRequest,
): Promise<UserSetting> {
  const supabase = await sessionService.getClient();
  const payload: UserSettingUpdate = {
    ...(request.autoIncludeInExpenses !== undefined
      ? { auto_include_in_expenses: request.autoIncludeInExpenses }
      : {}),
    ...(request.notificationPrefs !== undefined
      ? { notification_prefs: buildNotificationPrefs(request.notificationPrefs, existingPrefs) }
      : {}),
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from("user_settings")
    .update(payload)
    .eq("user_id", userId)
    .select("*")
    .single();
}

export const userSettingsService = {
  getByUserId,
  upsert,
  update,
};
