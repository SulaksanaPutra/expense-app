import { assertPresentKey, createTransformer } from "@/lib/transform";
import type {
  GroupCycleCategoryTotal,
  GroupCycleMemberTotal,
  GroupCycleSummary,
} from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";

export interface ListGroupCycleSummariesRequest {
  groupId?: Uuid;
  cycleSlug?: string;
}

export interface ListGroupCycleSummariesOutput {
  summaries: GroupCycleSummary[];
}

export interface GroupCycleCategoryTotalItem {
  category: string;
  amountCents: number;
  transactionCount: number;
}

export const GroupCycleCategoryTotalItem = createTransformer<
  GroupCycleCategoryTotal,
  GroupCycleCategoryTotalItem
>("GroupCycleCategoryTotalItem", {
  category: "category",
  amountCents: "amount_cents",
  transactionCount: "transaction_count",
});

export interface GroupCycleMemberTotalItem {
  userId: Uuid;
  paidCents: number;
  shareCents: number;
}

export const GroupCycleMemberTotalItem = createTransformer<
  GroupCycleMemberTotal,
  GroupCycleMemberTotalItem
>("GroupCycleMemberTotalItem", {
  userId: "user_id",
  paidCents: "paid_cents",
  shareCents: "share_cents",
});

export interface GroupCycleSummaryResource {
  id: Uuid;
  groupId: Uuid;
  billingCycleId: Uuid | null;
  cycleSlug: string;
  currency: CurrencyCode;
  totalExpensesCents: number;
  totalSettledCents: number;
  transactionCount: number;
  categoryTotals: GroupCycleCategoryTotalItem[];
  memberTotals: GroupCycleMemberTotalItem[];
  updatedAt: IsoDateString;
}

export const GroupCycleSummaryResource = createTransformer<
  GroupCycleSummary,
  GroupCycleSummaryResource
>("GroupCycleSummaryResource", {
  id: "id",
  groupId: "group_id",
  billingCycleId: "billing_cycle_id",
  cycleSlug: "cycle_slug",
  currency: "currency",
  totalExpensesCents: "total_expenses_cents",
  totalSettledCents: "total_settled_cents",
  transactionCount: "transaction_count",
  categoryTotals: (src) =>
    GroupCycleCategoryTotalItem.fromMany(
      assertPresentKey("GroupCycleSummaryResource", src, "category_totals"),
    ),
  memberTotals: (src) =>
    GroupCycleMemberTotalItem.fromMany(
      assertPresentKey("GroupCycleSummaryResource", src, "member_totals"),
    ),
  updatedAt: "updated_at",
});

export type ListGroupCycleSummariesResponse = ApiResponse<
  GroupCycleSummaryResource[],
  { groupId?: Uuid; cycleSlug?: string; totalCount?: number }
>;
