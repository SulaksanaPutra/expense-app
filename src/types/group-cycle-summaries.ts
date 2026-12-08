export interface GroupCycleCategoryTotal {
  category: string;
  amount_cents: number;
  transaction_count: number;
}

export interface GroupCycleMemberTotal {
  user_id: string;
  paid_cents: number;
  share_cents: number;
}

export interface GroupCycleSummary {
  id: string;
  group_id: string;
  billing_cycle_id: string | null;
  cycle_slug: string;
  currency: string;
  total_expenses_cents: number;
  total_settled_cents: number;
  transaction_count: number;
  category_totals: GroupCycleCategoryTotal[];
  member_totals: GroupCycleMemberTotal[];
  updated_at: string;
}

export type GroupCycleSummaryInsert = Pick<
  GroupCycleSummary,
  "group_id" | "cycle_slug" | "currency"
> &
  Partial<Omit<GroupCycleSummary, "group_id" | "cycle_slug" | "currency">>;

export type GroupCycleSummaryUpdate = Partial<GroupCycleSummary>;
