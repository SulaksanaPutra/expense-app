import type { UserProfileResource } from "@/dto/settings";

export interface SettingsNotificationPrefs {
  new_expense_added: boolean;
  settlement_recorded: boolean;
  cycle_close_reminder: boolean;
  monthly_summary_digest: boolean;
}

export interface SettingsUserProfile
  extends Omit<UserProfileResource, "notificationPrefs"> {
  notificationPrefs: SettingsNotificationPrefs;
}
