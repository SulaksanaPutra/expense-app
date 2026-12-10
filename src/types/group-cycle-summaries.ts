export interface GroupCycleSummary {
  id: string;
  group_id: string;
  billing_cycle_id: string | null;
  cycle_slug: string;
  currency: string;
  total_expenses_cents: number;
  total_settled_cents: number;
  transaction_count: number;
  category_totals: Array<{
    category: string;
    amount_cents: number;
    transaction_count: number;
  }>;
  member_totals: Array<{
    user_id: string;
    paid_cents: number;
    share_cents: number;
  }>;
  updated_at: string;
}

export type GroupCycleSummaryInsert = Pick<
  GroupCycleSummary,
  "group_id" | "cycle_slug" | "currency"
> &
  Partial<Omit<GroupCycleSummary, "group_id" | "cycle_slug" | "currency">>;

export type GroupCycleSummaryUpdate = Partial<GroupCycleSummary>;
