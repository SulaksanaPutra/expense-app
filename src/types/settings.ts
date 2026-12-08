import type { ExpenseSplitMethod } from "./expenses";
import type { PaymentRail } from "./settlements";

export type SettlementHandleProvider =
  | "VENMO"
  | "ZELLE"
  | "CASH_APP"
  | "PAYPAL"
  | "WISE"
  | "REVOLUT"
  | "BANK_TRANSFER"
  | "CUSTOM";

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
  default_split_method?: ExpenseSplitMethod;
  payment_methods?: SavedPaymentMethod[];
}

export interface User {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  phone_verified: boolean;
  timezone: string;
  base_currency: string;
  display_currency: string;
  personal_share_cap_cents: number | null;
  auto_include_in_expenses: boolean;
  notification_prefs: NotificationPrefs;
  is_guest?: boolean;
  created_at: string;
  updated_at: string;
}

export type UserInsert = Pick<User, "id" | "full_name" | "email"> &
  Partial<Omit<User, "id" | "full_name" | "email">>;

export type UserUpdate = Partial<User>;

export interface SettlementHandle {
  id: string;
  user_id: string;
  provider: SettlementHandleProvider;
  handle: string;
  display_note: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export type SettlementHandleInsert = Pick<
  SettlementHandle,
  "user_id" | "provider" | "handle"
> &
  Partial<Omit<SettlementHandle, "user_id" | "provider" | "handle">>;

export type SettlementHandleUpdate = Partial<SettlementHandle>;
