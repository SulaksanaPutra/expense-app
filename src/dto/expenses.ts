import type {
  CurrencyCode,
  IsoDateString,
  PaginationMeta,
  PaginationParams,
  Uuid,
  ApiResponse,
} from "./common";
import type {
  BillingCycleStatus,
  Database,
  ExpenseSplitMethod,
  GroupStatus,
  MemberRole,
  MemberStatus,
  PaymentRail,
  SettlementHandleProvider,
  SettlementStatus,
  SplitBreakdownItem,
  SplitMode,
} from "@/types/database";

export type {
  BillingCycleStatus,
  ExpenseSplitMethod,
  GroupStatus,
  MemberRole,
  MemberStatus,
  PaymentRail,
  SettlementHandleProvider,
  SettlementStatus,
  SplitBreakdownItem,
  SplitMode,
};

/**
 * Expenses 6-Tier Domain DTOs
 * Pure type-only module — zero runtime code.
 */

export type ExpenseOwnershipFilter = "all" | "paid-by-me" | "split-with-me";

export type ExpenseStatusFilter = "all" | "settled" | "pending";

export type ExpenseSortOption =
  | "date-desc"
  | "date-asc"
  | "amount-desc"
  | "amount-asc"
  | "share-desc";

export type ExpenseExportFormat = "csv" | "json";

export type ExchangeRateSource = "API" | "MANUAL_OVERRIDE";

export type ExpenseCategoryName =
  | "Groceries"
  | "Housing & Utilities"
  | "Dining & Social"
  | "Travel & Fuel"
  | "Supplies & Misc"
  | "Entertainment"
  | "General";

// ---------------------------------------------------------------------------
// Tier 1: API Request (Client -> BFF)
// ---------------------------------------------------------------------------

export interface ListExpensesRequest extends PaginationParams {
  groupId?: string;
  cycleSlug?: string;
  category?: string;
  ownership?: ExpenseOwnershipFilter;
  status?: ExpenseStatusFilter;
  searchQuery?: string;
  sortBy?: ExpenseSortOption;
}

export interface ExpenseSplitItemRequest {
  userId: Uuid;
  shareCents: number;
  percentage?: number;
  shares?: number;
}

export interface CreateExpenseRequest {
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

export type UpdateExpenseRequest = Partial<
  Omit<CreateExpenseRequest, "adjustmentForExpenseId">
>;

export interface DeleteExpenseRequest {
  expenseId: Uuid;
}

export interface CreateSettlementRequest {
  payerId: Uuid;
  recipientId: Uuid;
  amountCents: number;
  paymentRail?: PaymentRail;
  settlementHandleId?: Uuid | null;
}

export interface ConfirmSettlementRequest {
  settlementId: Uuid;
}

export interface ExportExpensesRequest {
  groupId?: string;
  cycleSlug?: string;
  category?: string;
  ownership?: ExpenseOwnershipFilter;
  status?: ExpenseStatusFilter;
  searchQuery?: string;
  sortBy?: ExpenseSortOption;
  format?: ExpenseExportFormat;
}

// ---------------------------------------------------------------------------
// Tier 2: Service Input (BFF -> Services)
// ---------------------------------------------------------------------------

export interface ListExpensesInput extends ListExpensesRequest {
  actorUserId: Uuid;
}

export interface CreateExpenseInput extends CreateExpenseRequest {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface UpdateExpenseInput extends UpdateExpenseRequest {
  actorUserId: Uuid;
  groupId: Uuid;
  expenseId: Uuid;
}

export interface DeleteExpenseInput {
  actorUserId: Uuid;
  groupId: Uuid;
  expenseId: Uuid;
}

export interface CreateSettlementInput extends CreateSettlementRequest {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface ConfirmSettlementInput {
  actorUserId: Uuid;
  groupId: Uuid;
  settlementId: Uuid;
}

export interface ExportExpensesInput extends ExportExpensesRequest {
  actorUserId: Uuid;
}

// ---------------------------------------------------------------------------
// Tier 3: DB Entities (Services only — 1:1 Supabase rows)
// ---------------------------------------------------------------------------

export type ExpenseEntity = Database["public"]["Tables"]["expenses"]["Row"];
export type Expense = ExpenseEntity;
export type ExpenseInsert = Database["public"]["Tables"]["expenses"]["Insert"];
export type ExpenseUpdate = Database["public"]["Tables"]["expenses"]["Update"];

export type ExpenseRevisionEntity =
  Database["public"]["Tables"]["expense_revisions"]["Row"];
export type ExpenseRevision = ExpenseRevisionEntity;

export type SettlementEntity =
  Database["public"]["Tables"]["settlements"]["Row"];
export type Settlement = SettlementEntity;
export type SettlementInsert =
  Database["public"]["Tables"]["settlements"]["Insert"];

export type BillingCycleEntity =
  Database["public"]["Tables"]["billing_cycles"]["Row"];
export type BillingCycle = BillingCycleEntity;

// ---------------------------------------------------------------------------
// Tier 5: API Resources (BFF -> Client UI)
// ---------------------------------------------------------------------------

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
  originalAmountCents: number | null;
  originalCurrency: CurrencyCode | null;
  exchangeRate: number | null;
  exchangeRateSource: ExchangeRateSource | null;
  splitMethod: ExpenseSplitMethod;
  splitBreakdown: ExpenseSplitItemResource[];
  receiptUrl: string | null;
  isRecurringGenerated: boolean;
  recurringRuleId: Uuid | null;
  adjustmentForExpenseId: Uuid | null;
  lockStatus?: ExpenseLockStatusResource;
}

export interface SettlementResource {
  id: Uuid;
  groupId: Uuid;
  payerId: Uuid;
  recipientId: Uuid;
  amountCents: number;
  currency: CurrencyCode;
  paymentRail?: PaymentRail;
  settlementHandleId?: Uuid | null;
  status: SettlementStatus;
  confirmedBy?: Uuid | null;
  confirmedAt?: IsoDateString | null;
  settledAt: IsoDateString;
}

export interface BillingCycleResource {
  id: Uuid;
  groupId: Uuid;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  status: BillingCycleStatus;
  closedBy?: Uuid | null;
  closedAt?: IsoDateString | null;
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
  recipientInstantTag: string | null;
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

export interface ExpensesExportResource {
  scopeLabel: string;
  cycleSlug: string;
  recordCount: number;
  csv: string;
  json: string;
}

// ---------------------------------------------------------------------------
// Tier 4: Service Output (Services -> SSR / BFF)
// ---------------------------------------------------------------------------

export interface ListExpensesOutput {
  expenses: ExpenseResource[];
  summary: ExpensesKpiSummaryResource;
  categoryBreakdown: CategoryBreakdownResource[];
  peerBalances: PeerBalanceResource[];
  simplifiedDebts: SimplifiedDebtResource[];
  settlements: SettlementResource[];
  billingCycles: BillingCycleResource[];
  pagination?: PaginationMeta;
}

export interface CreateExpenseOutput {
  expense: ExpenseResource;
}

export interface UpdateExpenseOutput {
  expense: ExpenseResource;
}

export interface DeleteExpenseOutput {
  expenseId: Uuid;
  deletedAt: IsoDateString;
}

export interface CreateSettlementOutput {
  settlement: SettlementResource;
}

export interface ConfirmSettlementOutput {
  settlement: SettlementResource;
}

export type ExportExpensesOutput = ExpensesExportResource;

// ---------------------------------------------------------------------------
// Tier 6: API Response (BFF -> Client UI)
// ---------------------------------------------------------------------------

export type ListExpensesResponse = ApiResponse<
  ExpenseResource[],
  Omit<ListExpensesOutput, "expenses">
>;

export type CreateExpenseResponse = ApiResponse<ExpenseResource>;

export type UpdateExpenseResponse = ApiResponse<ExpenseResource>;

export type DeleteExpenseResponse = ApiResponse<DeleteExpenseOutput>;

export type CreateSettlementResponse = ApiResponse<SettlementResource>;

export type ConfirmSettlementResponse = ApiResponse<SettlementResource>;

export type ExportExpensesResponse = ApiResponse<ExpensesExportResource>;
