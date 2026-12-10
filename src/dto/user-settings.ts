import { createTransformer } from "@/lib/transform";
import type { PaymentRail, SplitMethod, UserSetting } from "@/types";
import type { ApiResponse } from "./common";

export interface NotificationPrefsRequest {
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
  payment_methods?: Array<{
    id: string;
    label: string;
    rail: PaymentRail;
    handle: string;
    is_default?: boolean;
  }>;
}

export interface UpdateUserSettingsRequest {
  autoIncludeInExpenses?: boolean;
  notificationPrefs?: Partial<NotificationPrefsResource>;
}

export interface NotificationPrefsResource {
  newExpenseAdded: boolean;
  settlementRecorded: boolean;
  cycleCloseReminder: boolean;
  monthlySummaryDigest: boolean;
  smsNudgesOptIn: boolean;
  autoSettlementReminders: boolean;
  defaultSplitMethod: SplitMethod;
}

const NotificationPrefsResource = createTransformer<
  NotificationPrefsRequest,
  NotificationPrefsResource
>("NotificationPrefsResource", {
  newExpenseAdded: (src) =>
    src.new_expense_added !== undefined
      ? Boolean(src.new_expense_added)
      : src.new_expense !== undefined
        ? Boolean(src.new_expense)
        : true,
  settlementRecorded: (src) =>
    src.settlement_recorded !== undefined
      ? Boolean(src.settlement_recorded)
      : src.settlement_confirmation !== undefined
        ? Boolean(src.settlement_confirmation)
        : true,
  cycleCloseReminder: (src) =>
    src.cycle_close_reminder !== undefined
      ? Boolean(src.cycle_close_reminder)
      : src.auto_settlement_reminders !== undefined
        ? Boolean(src.auto_settlement_reminders)
        : true,
  monthlySummaryDigest: (src) =>
    src.monthly_summary_digest !== undefined
      ? Boolean(src.monthly_summary_digest)
      : src.monthly_recap !== undefined
        ? Boolean(src.monthly_recap)
        : false,
  smsNudgesOptIn: (src) => Boolean(src.sms_nudges_opt_in),
  autoSettlementReminders: (src) =>
    src.auto_settlement_reminders !== undefined
      ? Boolean(src.auto_settlement_reminders)
      : true,
  defaultSplitMethod: (src) => {
    if (!src.default_split_method) {
      throw new Error("MISSING_DEFAULT_SPLIT_METHOD");
    }
    return src.default_split_method;
  },
});

export interface UserSettingResource {
  userId: string;
  autoIncludeInExpenses: boolean;
  notificationPrefs: NotificationPrefsResource;
  updatedAt: string;
}

export const UserSettingResource = createTransformer<
  UserSetting,
  UserSettingResource
>("UserSettingResource", {
  userId: "user_id",
  autoIncludeInExpenses: "auto_include_in_expenses",
  notificationPrefs: (src) =>
    NotificationPrefsResource.from(src.notification_prefs),
  updatedAt: "updated_at",
});

export type GetUserSettingsResponse = ApiResponse<UserSettingResource>;

export type UpdateUserSettingsResponse = ApiResponse<UserSettingResource>;
