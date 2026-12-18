export const EXPENSE_REVISION_TABLE = {
  EXPENSE_REVISIONS: "expense_revisions",
} as const;

export const EXPENSE_REVISION_SNAPSHOT_KEY = {
  AMOUNT_CENTS: "amountCents",
  AMOUNT_CENTS_SNAKE: "amount_cents",
  EXPENSE_DATE: "expenseDate",
  EXPENSE_DATE_SNAKE: "expense_date",
  SPLIT_METHOD: "splitMethod",
  SPLIT_METHOD_SNAKE: "split_method",
  PAID_BY: "paidBy",
  PAID_BY_SNAKE: "paid_by",
} as const;

export interface ExpenseRevision {
  id: string;
  expense_id: string;
  updated_by: string;
  old_snapshot:
    Record<string, unknown> | unknown[] | string | number | boolean | null;
  new_snapshot:
    Record<string, unknown> | unknown[] | string | number | boolean | null;
  is_latest: boolean;
  created_at: string;
}

export type ExpenseRevisionInsert = Omit<
  ExpenseRevision,
  "id" | "is_latest" | "created_at"
> &
  Partial<Pick<ExpenseRevision, "id" | "is_latest" | "created_at">>;

export type ExpenseRevisionUpdate = Partial<ExpenseRevision>;
