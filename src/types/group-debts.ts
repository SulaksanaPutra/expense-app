export interface GroupDebt {
  id: string;
  group_id: string;
  payer_id: string;
  recipient_id: string;
  amount_cents: number;
  currency: string;
  updated_at: string;
}

export type GroupDebtInsert = Omit<GroupDebt, "id" | "updated_at"> &
  Partial<Pick<GroupDebt, "id" | "updated_at">>;

export type GroupDebtUpdate = Partial<GroupDebt>;
