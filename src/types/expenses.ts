type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ExpenseSplitMethod = "EQUAL" | "PERCENTAGE" | "EXACT" | "SHARES";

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
  split_method: ExpenseSplitMethod;
  split_breakdown: SplitBreakdownItem[];
  receipt_url: string | null;
  adjustment_for_expense_id: string | null;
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
  | "adjustment_for_expense_id"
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
      | "adjustment_for_expense_id"
      | "is_locked"
      | "deleted_at"
      | "created_at"
      | "updated_at"
    >
  >;

export type ExpenseUpdate = Partial<Expense>;

export interface ExpenseRevision {
  id: string;
  expense_id: string;
  updated_by: string;
  old_snapshot: Json;
  new_snapshot: Json;
  created_at: string;
}

export type ExpenseRevisionInsert = Omit<
  ExpenseRevision,
  "id" | "created_at"
> &
  Partial<Pick<ExpenseRevision, "id" | "created_at">>;

export type ExpenseRevisionUpdate = Partial<ExpenseRevision>;
