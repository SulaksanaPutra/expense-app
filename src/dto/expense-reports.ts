import { createTransformer } from "@/lib/transform";
import type { ExpenseReport, SplitMethod } from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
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
  groupId?: Uuid;
  cycleSlug?: string;
  category?: string;
  paidBy?: Uuid;
  searchQuery?: string;
  limit?: number;
}

export interface ListExpenseReportsOutput {
  reports: ExpenseReport[];
  totalCount: number;
  truncated: boolean;
  limit: number;
  lastSyncedAt: IsoDateString | null;
}

export interface ExpenseReportResource {
  expenseId: Uuid;
  groupId: Uuid;
  groupName: string;
  cycleSlug: string;
  expenseDate: IsoDateString;
  description: string;
  category: string;
  paidBy: Uuid;
  payer: UserResource;
  amountCents: number;
  currency: CurrencyCode;
  splitMethod: SplitMethod;
  isLocked: boolean;
  syncedAt: IsoDateString;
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
    groupId?: Uuid;
    cycleSlug?: string;
    lastSyncedAt: IsoDateString | null;
  }
>;
