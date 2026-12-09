import { assertPresentKey, createTransformer } from "@/lib/transform";
import type { GroupCycleSummary } from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";

export interface GroupCycleSummaryResource {
  id: Uuid;
  groupId: Uuid;
  billingCycleId: Uuid | null;
  cycleSlug: string;
  currency: CurrencyCode;
  totalExpensesCents: number;
  totalSettledCents: number;
  transactionCount: number;
  categoryTotals: Array<{
    category: string;
    amountCents: number;
    transactionCount: number;
  }>;
  memberTotals: Array<{
    userId: Uuid;
    paidCents: number;
    shareCents: number;
  }>;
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
  { groupId?: Uuid; cycleSlug?: string; totalCount?: number }
>;
