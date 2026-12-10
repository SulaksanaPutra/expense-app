import { createTransformer } from "@/lib/transform";
import type { ExpenseReport, SplitMethod } from "@/types";
import type { ApiResponse } from "./common";
import type { UserResource } from "./users";

export interface ExpensesReportExportRequest {
  id: string;
  groupName: string;
  expenseDate: string;
  description: string;
  category: string;
  payer?: { fullName: string };
  payerFullName?: string;
  amountCents: number;
  currency: string;
  splitMethod: string;
  isLocked: boolean;
}

export interface ListExpenseReportsRequest {
  groupId?: string;
  cycleSlug?: string;
  category?: string;
  paidBy?: string;
  searchQuery?: string;
  limit?: number;
}

export interface ListExpenseReportsOutput {
  reports: ExpenseReport[];
  totalCount: number;
  truncated: boolean;
  limit: number;
  lastSyncedAt: string | null;
}

export interface ExpenseReportResource {
  expenseId: string;
  groupId: string;
  groupName: string;
  cycleSlug: string;
  expenseDate: string;
  description: string;
  category: string;
  paidBy: string;
  payer: UserResource;
  amountCents: number;
  currency: string;
  splitMethod: SplitMethod;
  isLocked: boolean;
  syncedAt: string;
}

export const ExpenseReportResource = createTransformer<
  ExpenseReport & { groupName: string; payer: UserResource },
  ExpenseReportResource
>("ExpenseReportResource", {
  expenseId: "expense_id",
  groupId: "group_id",
  groupName: "groupName",
  cycleSlug: "cycle_slug",
  expenseDate: "expense_date",
  description: "description",
  category: "category",
  paidBy: "paid_by",
  payer: "payer",
  amountCents: "amount_cents",
  currency: "currency",
  splitMethod: "split_method",
  isLocked: "is_locked",
  syncedAt: "synced_at",
});

export type ListExpenseReportsResponse = ApiResponse<
  ExpenseReportResource[],
  {
    truncated: boolean;
    totalCount: number;
    limit: number;
    groupId?: string;
    cycleSlug?: string;
    lastSyncedAt: string | null;
  }
>;
