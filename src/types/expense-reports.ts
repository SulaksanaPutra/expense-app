import type { SplitMethod } from "./expenses";

export const EXPENSE_REPORT_ERROR_CODES = {
  ACTIVE_GROUP_MEMBERSHIP_REQUIRED: "ACTIVE_GROUP_MEMBERSHIP_REQUIRED",
  FORBIDDEN: "FORBIDDEN",
} as const;

export const EXPENSE_REPORT_DEFAULTS = {
  FALLBACK_GROUP_NAME: "Group",
} as const;

export const EXPENSE_REPORT_FILTER = {
  ALL: "all",
} as const;

export const EXPENSE_REPORT_TABLE = {
  EXPENSE_REPORTS: "expense_reports",
} as const;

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
