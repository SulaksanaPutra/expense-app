export const SPLIT_METHOD = {
  EQUAL: "EQUAL",
  PERCENTAGE: "PERCENTAGE",
  EXACT: "EXACT",
  SHARES: "SHARES",
} as const;

export type SplitMethod = (typeof SPLIT_METHOD)[keyof typeof SPLIT_METHOD];

export type ExpenseSplitMethod = SplitMethod;

export const EXPENSE_CATEGORY = {
  GROCERIES: "Groceries",
  HOUSING_UTILITIES: "Housing & Utilities",
  DINING_SOCIAL: "Dining & Social",
  TRAVEL_FUEL: "Travel & Fuel",
  SUPPLIES_MISC: "Supplies & Misc",
  ENTERTAINMENT: "Entertainment",
  GENERAL: "General",
} as const;

export type ExpenseCategory =
  (typeof EXPENSE_CATEGORY)[keyof typeof EXPENSE_CATEGORY];

export interface SplitBreakdownItem {
  user_id: string;
  share_cents: number;
  percentage?: number;
  shares?: number;
}

export interface Expense {
  id: string;
  group_id: string;
  created_by: string;
  paid_by: string;
  description: string;
  category: string;
  expense_date: string;
  amount_cents: number;
  currency: string;
  split_method: SplitMethod;
  split_breakdown: SplitBreakdownItem[];
  receipt_url: string | null;
  is_locked: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ExpenseInsert = Omit<
  Expense,
  | "id"
  | "expense_date"
  | "receipt_url"
  | "is_locked"
  | "deleted_at"
  | "created_at"
  | "updated_at"
> &
  Partial<
    Pick<
      Expense,
      | "id"
      | "expense_date"
      | "receipt_url"
      | "is_locked"
      | "deleted_at"
      | "created_at"
      | "updated_at"
    >
  >;

export type ExpenseUpdate = Partial<Expense>;
