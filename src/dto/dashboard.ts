import { createTransformer } from "@/lib/transform";
import type { BillingCycleResource } from "./billing-cycles";
import type {
  ApiResponse,
  PaginationMeta,
  PaginationRequest,
} from "./common";
import type {
  CategoryBreakdownResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  PeerBalanceResource,
  SimplifiedDebtResource,
} from "./expenses";
import type { SettlementResource } from "./settlements";

export interface GetDashboardRequest extends PaginationRequest {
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

export interface GetDashboardOutput {
  groupId: string;
  cycleSlug: string;
  totalExpenseCount: number;
}

export interface DashboardSummaryResource {
  summary: ExpensesKpiSummaryResource;
  categoryBreakdown: CategoryBreakdownResource[];
  peerBalances: PeerBalanceResource[];
  simplifiedDebts: SimplifiedDebtResource[];
  recentExpenses: ExpenseResource[];
  settlements: SettlementResource[];
  billingCycles: BillingCycleResource[];
}

export const DashboardSummaryResource = createTransformer<
  DashboardSummaryResource,
  DashboardSummaryResource
>("DashboardSummaryResource", {
  summary: "summary",
  categoryBreakdown: "categoryBreakdown",
  peerBalances: "peerBalances",
  simplifiedDebts: "simplifiedDebts",
  recentExpenses: "recentExpenses",
  settlements: "settlements",
  billingCycles: "billingCycles",
});

export interface DashboardSummaryMeta {
  groupId: string;
  cycleSlug: string;
  totalExpenseCount: number;
  pagination?: PaginationMeta;
}

export const DashboardSummaryMeta = createTransformer<
  DashboardSummaryMeta,
  DashboardSummaryMeta
>("DashboardSummaryMeta", {
  groupId: "groupId",
  cycleSlug: "cycleSlug",
  totalExpenseCount: "totalExpenseCount",
});

export type GetDashboardResponse = ApiResponse<
  DashboardSummaryResource,
  DashboardSummaryMeta
>;
