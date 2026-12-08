import type { SplitMethod } from "./expenses";

export interface ExpenseReport {
  expense_id: string;
  group_id: string;
  cycle_slug: string;
  expense_date: string;
  description: string;
  category: string;
  paid_by: string;
  amount_cents: number;
  currency: string;
  split_method: SplitMethod;
  is_locked: boolean;
  synced_at: string;
}

export type ExpenseReportInsert = Omit<
  ExpenseReport,
  "is_locked" | "synced_at"
> &
  Partial<Pick<ExpenseReport, "is_locked" | "synced_at">>;

export type ExpenseReportUpdate = Partial<ExpenseReport>;
