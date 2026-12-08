export interface GroupBalance {
  group_id: string;
  user_id: string;
  currency: string;
  balance_cents: number;
  unsettled_expense_count: number;
  updated_at: string;
}

export type GroupBalanceInsert = Pick<
  GroupBalance,
  "group_id" | "user_id" | "currency"
> &
  Partial<Omit<GroupBalance, "group_id" | "user_id" | "currency">>;

export type GroupBalanceUpdate = Partial<GroupBalance>;
