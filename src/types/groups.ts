export const GROUP_TYPE = {
  RESIDENTIAL: "RESIDENTIAL",
  TRIP: "TRIP",
  RECURRING: "RECURRING",
} as const;

export type GroupType = (typeof GROUP_TYPE)[keyof typeof GROUP_TYPE];

export const GROUP_CATEGORY = {
  HOME: "HOME",
  TRIP: "TRIP",
  DINING: "DINING",
  UTILITIES: "UTILITIES",
  OTHER: "OTHER",
} as const;

export type GroupCategory =
  (typeof GROUP_CATEGORY)[keyof typeof GROUP_CATEGORY];

export const GROUP_STATUS = {
  ACTIVE: "ACTIVE",
  NEEDS_RATIO_UPDATE: "NEEDS_RATIO_UPDATE",
  ARCHIVED: "ARCHIVED",
} as const;

export type GroupStatus = (typeof GROUP_STATUS)[keyof typeof GROUP_STATUS];

export const SPLIT_MODE = {
  EQUAL: "EQUAL",
  PERCENTAGE: "PERCENTAGE",
  SHARES: "SHARES",
  CUSTOM: "CUSTOM",
} as const;

export type SplitMode = (typeof SPLIT_MODE)[keyof typeof SPLIT_MODE];

export const GROUP_DEFAULTS = {
  DEFAULT_SLUG_PREFIX: "group",
} as const;

export const GROUP_COLUMN = {
  NAME: "name",
  SLUG: "slug",
} as const;

export const GROUP_SHARE_ERROR_CODES = {
  DUPLICATE_MEMBER_SHARE: "DUPLICATE_MEMBER_SHARE",
  INACTIVE_MEMBER_SHARE: "INACTIVE_MEMBER_SHARE",
  INVALID_SHARE_UNITS: "INVALID_SHARE_UNITS",
  INVALID_SHARE_PERCENTAGE: "INVALID_SHARE_PERCENTAGE",
  INVALID_SHARE_PRECISION: "INVALID_SHARE_PRECISION",
  SHARE_TOTAL_MISMATCH: "SHARE_TOTAL_MISMATCH",
} as const;

export type GroupShareErrorCode =
  (typeof GROUP_SHARE_ERROR_CODES)[keyof typeof GROUP_SHARE_ERROR_CODES];

export interface Group {
  id: string;
  name: string;
  slug: string;
  group_type: GroupType;
  category: GroupCategory;
  status: GroupStatus;
  base_currency: string;
  split_mode: SplitMode;
  operational_budget_cents: number | null;
  billing_cycle_anchor_day: number;
  cycle_reset_day: number;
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
