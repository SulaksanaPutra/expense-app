import { assertPresentKey, createTransformer } from "@/lib/transform";
import type { GroupCycleSummary } from "@/types";
import type { ApiResponse } from "./common";

export interface GroupCycleSummaryResource {
  id: string;
  groupId: string;
  billingCycleId: string | null;
  cycleSlug: string;
  currency: string;
  totalExpensesCents: number;
  totalSettledCents: number;
  transactionCount: number;
  categoryTotals: Array<{
    category: string;
    amountCents: number;
    transactionCount: number;
  }>;
  memberTotals: Array<{
    userId: string;
    paidCents: number;
    shareCents: number;
  }>;
  updatedAt: string;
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
    assertPresentKey("GroupCycleSummaryResource", src, "category_totals").map(
      (item) => ({
        category: item.category,
        amountCents: item.amount_cents,
        transactionCount: item.transaction_count,
      }),
    ),
  memberTotals: (src) =>
    assertPresentKey("GroupCycleSummaryResource", src, "member_totals").map(
      (item) => ({
        userId: item.user_id,
        paidCents: item.paid_cents,
        shareCents: item.share_cents,
      }),
    ),
  updatedAt: "updated_at",
});

export type ListGroupCycleSummariesResponse = ApiResponse<
  GroupCycleSummaryResource[],
  { groupId?: string; cycleSlug?: string; totalCount?: number }
>;
