import type { SplitMethod } from "./expenses";

export const EXPENSE_ADJUSTMENT_TABLE = {
  EXPENSE_ADJUSTMENTS: "expense_adjustments",
} as const;

export interface ExpenseAdjustment {
  id: string;
  group_id: string;
  expense_id: string;
  created_by: string;
  paid_by: string;
  reason: string;
  delta_cents: number;
  currency: string;
  split_method: SplitMethod;
  split_breakdown: Array<{
    user_id: string;
    share_cents: number;
    percentage?: number;
    shares?: number;
  }>;
  adjusted_at: string;
}

export type ExpenseAdjustmentInsert = Omit<
  ExpenseAdjustment,
  "id" | "adjusted_at"
> &
  Partial<Pick<ExpenseAdjustment, "id" | "adjusted_at">>;

export type ExpenseAdjustmentUpdate = Partial<ExpenseAdjustment>;
