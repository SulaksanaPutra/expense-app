import type {
  Expense,
  ExpenseSplitMethod,
  SettlementHandleProvider,
} from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  PaginationMeta,
  PaginationRequest,
  Uuid,
} from "./common";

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

export interface CreateExpenseRequest {
  groupId: Uuid;
  paidBy?: Uuid;
  description: string;
  category: string;
  amountCents: number;
  expenseDate?: IsoDateString;
  splitMethod?: ExpenseSplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
  receiptUrl?: string | null;
  adjustmentForExpenseId?: Uuid | null;
}

export interface UpdateExpenseRequest {
  groupId: Uuid;
  expenseId: Uuid;
  paidBy?: Uuid;
  description?: string;
  category?: string;
  amountCents?: number;
  expenseDate?: IsoDateString;
  splitMethod?: ExpenseSplitMethod;
  splitBreakdown?: ExpenseSplitItemRequest[];
  receiptUrl?: string | null;
}

export interface DeleteExpenseRequest {
  groupId: Uuid;
  expenseId: Uuid;
}

export interface ExpensesReportRequest {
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

export interface ListExpensesOutput {
  expenses: Expense[];
  totalCount: number;
}

export interface CreateExpenseOutput {
  expense: Expense;
}

export interface UpdateExpenseOutput {
  expense: Expense;
}

export interface DeleteExpenseOutput {
  expenseId: Uuid;
  deletedAt: IsoDateString;
}

export interface ExpensesReportOutput {
  scopeLabel: string;
  cycleSlug: string;
  expenses: Expense[];
  totalCount: number;
  truncated: boolean;
}

export interface ExpenseSplitItemResource {
  userId: Uuid;
  shareCents: number;
  percentage?: number;
  shares?: number;
}

export interface ExpenseLockStatusResource {
  isLocked: boolean;
  isCycleClosed: boolean;
  isSettledByWatermark: boolean;
  isSettledForUser: boolean;
}

export interface ExpenseResource extends ExpenseLockStatusResource {
  id: Uuid;
  groupId: Uuid;
  groupName: string;
  groupBaseCurrency: CurrencyCode;
  groupBillingAnchorDay: number;
  createdBy: Uuid;
  paidBy: Uuid;
  payerName: string;
  description: string;
  category: string;
  expenseDate: IsoDateString;
  amountCents: number;
  currency: CurrencyCode;
  splitMethod: ExpenseSplitMethod;
  splitBreakdown: ExpenseSplitItemResource[];
  receiptUrl: string | null;
  adjustmentForExpenseId: Uuid | null;
  lockStatus?: ExpenseLockStatusResource;
}

export interface CategoryBreakdownResource {
  category: string;
  amountCents: number;
  count: number;
  sharePercent?: number;
}

export interface PeerBalanceResource {
  userId: Uuid;
  name: string;
  groupId: Uuid;
  currency: CurrencyCode;
  netBalanceCents: number;
  paidThisPeriodCents?: number;
  shareThisPeriodCents?: number;
}

export interface ExpenseMemberHandleResource {
  id: Uuid;
  provider: SettlementHandleProvider;
  handle: string;
  displayNote: string | null;
  isDefault: boolean;
}

export interface SimplifiedDebtResource {
  groupId: Uuid;
  groupName: string;
  currency: CurrencyCode;
  payerId: Uuid;
  payerName: string;
  recipientId: Uuid;
  recipientName: string;
  recipientSettlementHandles?: ExpenseMemberHandleResource[];
  amountCents: number;
}

export interface ExpensesKpiSummaryResource {
  totalGroupExpensesCents: number;
  previousCycleExpensesCents: number;
  momDeltaPercent: number | null;
  transactionCount: number;
  activeMemberCount: number;
  personalShareCents: number;
  personalShareOfTotalPercent: number;
  personalShareCapCents: number | null;
  personalCapPercent: number | null;
  unsettledTotalCents: number;
  pendingItemsCount: number;
  pendingPeerCount: number;
  youOweCount: number;
  youOwePeerCount: number;
  youOweCents: number;
  owedToYouCount: number;
  owedToYouCents: number;
  netSettlementCents: number;
  operationalBudgetCents: number | null;
  budgetUtilizationPercent: number | null;
  displayCurrency: CurrencyCode;
  hasMixedCurrencies: boolean;
  isFxRolledUp: boolean;
  nextSettlementDateIso: IsoDateString;
  nextSettlementDateLabel: string;
  categoryTotals: CategoryBreakdownResource[];
}

export interface ExpensesReportResource {
  scopeLabel: string;
  cycleSlug: string;
  expenses: ExpenseResource[];
}

export interface ExpensesReportMeta {
  truncated: boolean;
  totalCount: number;
  limit: number;
}

export type ListExpensesResponse = ApiResponse<
  ExpenseResource[],
  {
    summary: ExpensesKpiSummaryResource;
    categoryBreakdown: CategoryBreakdownResource[];
    peerBalances: PeerBalanceResource[];
    simplifiedDebts: SimplifiedDebtResource[];
    pagination?: PaginationMeta;
  }
>;

export type CreateExpenseResponse = ApiResponse<ExpenseResource>;

export type UpdateExpenseResponse = ApiResponse<ExpenseResource>;

export type DeleteExpenseResponse = ApiResponse<{
  expenseId: Uuid;
  deletedAt: IsoDateString;
}>;

export type ExpensesReportResponse = ApiResponse<
  ExpensesReportResource,
  ExpensesReportMeta
>;
