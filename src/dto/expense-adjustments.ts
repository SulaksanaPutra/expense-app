import { assertPresentKey, createTransformer } from "@/lib/transform";
import type { ExpenseAdjustment, SplitMethod } from "@/types";
import type { ApiResponse } from "./common";
import type { ExpenseSplitItemRequest, SplitBreakdownOutput } from "./expenses";
import type { UserResource } from "./users";

export interface CreateExpenseAdjustmentRequest {
  groupId: string;
  expenseId: string;
  paidBy?: string;
  reason: string;
  deltaCents: number;
  currency: string;
  splitMethod?: SplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
}

interface ExpenseAdjustmentSplitItemResource {
  userId: string;
  shareCents: number;
}

const ExpenseAdjustmentSplitItemResource = createTransformer<
  SplitBreakdownOutput,
  ExpenseAdjustmentSplitItemResource
>("ExpenseAdjustmentSplitItemResource", {
  userId: "user_id",
  shareCents: "share_cents",
});

export interface ExpenseAdjustmentResource {
  id: string;
  groupId: string;
  expenseId: string;
  createdBy: string;
  paidBy: string;
  payer: UserResource;
  reason: string;
  deltaCents: number;
  currency: string;
  splitMethod: SplitMethod;
  splitBreakdown: ExpenseAdjustmentSplitItemResource[];
  adjustedAt: string;
}

export const ExpenseAdjustmentResource = createTransformer<
  ExpenseAdjustment & { payer: UserResource },
  ExpenseAdjustmentResource
>("ExpenseAdjustmentResource", {
  id: "id",
  groupId: "group_id",
  expenseId: "expense_id",
  createdBy: "created_by",
  paidBy: "paid_by",
  payer: "payer",
  reason: "reason",
  deltaCents: "delta_cents",
  currency: "currency",
  splitMethod: "split_method",
  splitBreakdown: (source) =>
    ExpenseAdjustmentSplitItemResource.fromMany(
      assertPresentKey("ExpenseAdjustmentResource", source, "split_breakdown"),
    ),
  adjustedAt: "adjusted_at",
});

export type ListExpenseAdjustmentsResponse = ApiResponse<
  ExpenseAdjustmentResource[],
  { groupId?: string; totalCount?: number }
>;

export type CreateExpenseAdjustmentResponse =
  ApiResponse<ExpenseAdjustmentResource>;
