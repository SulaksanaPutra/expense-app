export type GroupType = "RESIDENTIAL" | "TRIP" | "RECURRING";
export type GroupCategory = "HOME" | "TRIP" | "DINING" | "UTILITIES" | "OTHER";
export type GroupStatus = "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
export type SplitMode =
  | "EQUAL"
  | "PERCENTAGE"
  | "SHARES"
  | "CUSTOM"
  | "CUSTOM_RATIOS";

export interface Group {
  id: string;
  name: string;
  slug: string;
  group_type: GroupType;
  category: GroupCategory;
  status: GroupStatus;
  base_currency: string;
  default_split_mode: SplitMode;
  operational_budget_cents: number | null;
  billing_cycle_anchor_day: number;
  cycle_reset_day: number;
  auto_settle_on_reset: boolean;
  allow_any_member_add_expense: boolean;
  require_receipt_over_100: boolean;
  send_cycle_close_reminders: boolean;
  trip_auto_archive_enabled: boolean;
  trip_auto_archive_days: number;
  residential_lease_prompt_enabled: boolean;
  zero_balance_since: string | null;
  lease_prompt_snoozed_until: string | null;
  archived_at: string | null;
  archived_by: string | null;
  invite_token: string;
  invite_token_version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type GroupInsert = Pick<Group, "name" | "slug" | "group_type"> &
  Partial<Omit<Group, "name" | "slug" | "group_type">>;

export type GroupUpdate = Partial<Group>;
