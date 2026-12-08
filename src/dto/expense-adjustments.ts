import { assertPresentKey, createTransformer } from "@/lib/transform";
import type {
  ExpenseAdjustment,
  SplitBreakdownItem,
  SplitMethod,
} from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
import type { ExpenseSplitItemRequest } from "./expenses";
import type { UserResource } from "./users";

export interface ListExpenseAdjustmentsRequest {
  groupId: Uuid;
  expenseId?: Uuid;
}

export interface CreateExpenseAdjustmentRequest {
  groupId: Uuid;
  expenseId: Uuid;
  paidBy?: Uuid;
  reason: string;
  deltaCents: number;
  splitMethod?: SplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
}

export interface ListExpenseAdjustmentsOutput {
  adjustments: ExpenseAdjustment[];
}

export interface CreateExpenseAdjustmentOutput {
  adjustment: ExpenseAdjustment;
}

export interface ExpenseAdjustmentSplitItemResource {
  userId: Uuid;
  shareCents: number;
}

export const ExpenseAdjustmentSplitItemResource = createTransformer<
  SplitBreakdownItem,
  ExpenseAdjustmentSplitItemResource
>("ExpenseAdjustmentSplitItemResource", {
  userId: "user_id",
  shareCents: "share_cents",
});

export interface ExpenseAdjustmentResource {
  id: Uuid;
  groupId: Uuid;
  expenseId: Uuid;
  createdBy: Uuid;
  paidBy: Uuid;
  payer: UserResource;
  reason: string;
  deltaCents: number;
  currency: CurrencyCode;
  splitMethod: SplitMethod;
  splitBreakdown: ExpenseAdjustmentSplitItemResource[];
  adjustedAt: IsoDateString;
}

export type ExpenseAdjustmentSource = ExpenseAdjustment & {
  payer: UserResource;
};

export const ExpenseAdjustmentResource = createTransformer<
  ExpenseAdjustmentSource,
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
  { groupId?: Uuid; totalCount?: number }
>;

export type CreateExpenseAdjustmentResponse =
  ApiResponse<ExpenseAdjustmentResource>;
