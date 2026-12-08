import type { SplitMethod } from "./expenses";
import type { PaymentRail } from "./settlements";

export interface SavedPaymentMethod {
  id: string;
  label: string;
  rail: PaymentRail;
  handle: string;
  is_default?: boolean;
}

export interface NotificationPrefs {
  new_expense_added?: boolean;
  settlement_recorded?: boolean;
  cycle_close_reminder?: boolean;
  monthly_summary_digest?: boolean;
  new_expense?: boolean;
  settlement_confirmation?: boolean;
  monthly_recap?: boolean;
  sms_nudges_opt_in?: boolean;
  auto_settlement_reminders?: boolean;
  default_split_method?: SplitMethod;
  payment_methods?: SavedPaymentMethod[];
}

export interface UserSetting {
  user_id: string;
  auto_include_in_expenses: boolean;
  notification_prefs: NotificationPrefs;
  updated_at: string;
}

export type UserSettingInsert = Pick<UserSetting, "user_id"> &
  Partial<Omit<UserSetting, "user_id">>;

export type UserSettingUpdate = Partial<UserSetting>;
