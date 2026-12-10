import { assertPresentKey, createTransformer } from "@/lib/transform";
import type { Expense, SplitMethod } from "@/types";
import type { ApiResponse, PaginationRequest, PaginationResponse } from "./common";
import type { UserResource } from "./users";

export interface SplitBreakdownOutput {
  user_id: string;
  share_cents: number;
  percentage?: number;
  shares?: number;
}

export interface ListExpensesRequest extends PaginationRequest {
  groupId?: string;
  cycleSlug?: string;
  category?: string;
  ownership?: "all" | "paid-by-me" | "split-with-me";
  status?: "all" | "settled" | "pending";
  searchQuery?: string;
  sortBy?:
    | "date-desc"
    | "date-asc"
    | "amount-desc"
    | "amount-asc"
    | "share-desc";
}

export interface ExpenseSplitItemRequest {
  userId: string;
  shareCents: number;
  percentage?: number;
  shares?: number;
}

export interface ResolveLedgerSplitRequest {
  members: readonly { status: string; user_id: string }[];
  actorId: string;
  paidBy?: string;
  amountCents: number;
  splitMethod?: SplitMethod;
  splitBreakdown?: readonly ExpenseSplitItemRequest[];
  allowNegative?: boolean;
}

export interface ResolveLedgerSplitOutput {
  paidBy: string;
  splitMethod: SplitMethod;
  breakdown: SplitBreakdownOutput[];
}

export interface CreateExpenseRequest {
  groupId: string;
  paidBy?: string;
  description: string;
  category: string;
  amountCents: number;
  expenseDate?: string;
  splitMethod?: SplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
  receiptUrl?: string | null;
}

export interface UpdateExpenseRequest {
  groupId: string;
  expenseId: string;
  paidBy?: string;
  description?: string;
  category?: string;
  amountCents?: number;
  expenseDate?: string;
  splitMethod?: SplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
  receiptUrl?: string | null;
}

export interface ListExpensesOutput {
  expenses: Expense[];
  totalCount: number;
}

export interface ExpenseSplitItemResource {
  userId: string;
  shareCents: number;
  percentage?: number | null;
  shares?: number | null;
}

const ExpenseSplitItemResource = createTransformer<
  SplitBreakdownOutput,
  ExpenseSplitItemResource
>("ExpenseSplitItemResource", {
  userId: "user_id",
  shareCents: "share_cents",
  percentage: (src) => src.percentage ?? null,
  shares: (src) => src.shares ?? null,
});

export interface ExpenseResource {
  id: string;
  groupId: string;
  groupName: string;
  groupBaseCurrency: string;
  createdBy: string;
  paidBy: string;
  payer: UserResource;
  description: string;
  category: string;
  expenseDate: string;
  amountCents: number;
  currency: string;
  splitMethod: SplitMethod;
  splitBreakdown: ExpenseSplitItemResource[];
  receiptUrl: string | null;
  isLocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export const ExpenseResource = createTransformer<
  Expense & {
    groupName: string;
    groupBaseCurrency: string;
    payer: UserResource;
  },
  ExpenseResource
>("ExpenseResource", {
  id: "id",
  groupId: "group_id",
  groupName: "groupName",
  groupBaseCurrency: "groupBaseCurrency",
  createdBy: "created_by",
  paidBy: "paid_by",
  payer: "payer",
  description: "description",
  category: "category",
  expenseDate: "expense_date",
  amountCents: "amount_cents",
  currency: "currency",
  splitMethod: "split_method",
  splitBreakdown: (source) =>
    ExpenseSplitItemResource.fromMany(
      assertPresentKey("ExpenseResource", source, "split_breakdown"),
    ),
  receiptUrl: "receipt_url",
  isLocked: "is_locked",
  createdAt: "created_at",
  updatedAt: "updated_at",
});

export type ListExpensesResponse = ApiResponse<
  ExpenseResource[],
  {
    pagination?: PaginationResponse;
    totalCount?: number;
    groupId?: string;
    cycleSlug?: string;
  }
>;

export type CreateExpenseResponse = ApiResponse<ExpenseResource>;

export type UpdateExpenseResponse = ApiResponse<ExpenseResource>;

export type DeleteExpenseResponse = ApiResponse<{
  expenseId: string;
  deletedAt: string;
}>;
