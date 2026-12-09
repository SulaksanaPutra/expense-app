import { assertPresentKey, createTransformer } from "@/lib/transform";
import type {
  Expense,
  ExpenseSplitMethod,
  SplitBreakdownItem,
} from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  PaginationMeta,
  PaginationRequest,
  Uuid,
} from "./common";
import type { UserResource } from "./users";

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
  userId: Uuid;
  shareCents: number;
  percentage?: number;
  shares?: number;
}

export interface ResolveLedgerSplitRequest {
  members: readonly { status: string; user_id: string }[];
  actorId: string;
  paidBy?: string;
  amountCents: number;
  splitMethod?: ExpenseSplitMethod;
  splitBreakdown?: readonly ExpenseSplitItemRequest[];
  allowNegative?: boolean;
}

export interface ResolveLedgerSplitOutput {
  paidBy: string;
  splitMethod: ExpenseSplitMethod;
  breakdown: SplitBreakdownItem[];
}

export interface CreateExpenseRequest {
  groupId: Uuid;
  paidBy?: Uuid;
  description: string;
  category: string;
  amountCents: number;
  expenseDate?: string;
  splitMethod?: ExpenseSplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
  receiptUrl?: string | null;
}

export interface UpdateExpenseRequest {
  groupId: Uuid;
  expenseId: Uuid;
  paidBy?: Uuid;
  description?: string;
  category?: string;
  amountCents?: number;
  expenseDate?: string;
  splitMethod?: ExpenseSplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
  receiptUrl?: string | null;
}

export interface ListExpensesOutput {
  expenses: Expense[];
  totalCount: number;
}

export interface ExpenseSplitItemResource {
  userId: Uuid;
  shareCents: number;
  percentage?: number;
  shares?: number;
}

const ExpenseSplitItemResource = createTransformer<
  SplitBreakdownItem,
  ExpenseSplitItemResource
>("ExpenseSplitItemResource", {
  userId: "user_id",
  shareCents: "share_cents",
});

export interface ExpenseResource {
  id: Uuid;
  groupId: Uuid;
  groupName: string;
  groupBaseCurrency: CurrencyCode;
  createdBy: Uuid;
  paidBy: Uuid;
  payer: UserResource;
  description: string;
  category: string;
  expenseDate: IsoDateString;
  amountCents: number;
  currency: CurrencyCode;
  splitMethod: ExpenseSplitMethod;
  splitBreakdown: ExpenseSplitItemResource[];
  receiptUrl: string | null;
  isLocked: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export const ExpenseResource = createTransformer<
  Expense & {
    groupName: string;
    groupBaseCurrency: CurrencyCode;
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
    pagination?: PaginationMeta;
    totalCount?: number;
    groupId?: Uuid;
    cycleSlug?: string;
  }
>;

export type CreateExpenseResponse = ApiResponse<ExpenseResource>;

export type UpdateExpenseResponse = ApiResponse<ExpenseResource>;

export type DeleteExpenseResponse = ApiResponse<{
  expenseId: Uuid;
  deletedAt: IsoDateString;
}>;
