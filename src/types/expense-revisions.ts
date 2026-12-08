import type { Json } from "./common";

export interface ExpenseRevision {
  id: string;
  expense_id: string;
  updated_by: string;
  old_snapshot: Json;
  new_snapshot: Json;
  is_latest: boolean;
  created_at: string;
}

export type ExpenseRevisionInsert = Omit<
  ExpenseRevision,
  "id" | "is_latest" | "created_at"
> &
  Partial<Pick<ExpenseRevision, "id" | "is_latest" | "created_at">>;

export type ExpenseRevisionUpdate = Partial<ExpenseRevision>;
