import { createTransformer } from "@/lib/transform";
import type { ExpenseRevision, SplitMethod } from "@/types";
import type { ApiResponse } from "./common";
import type { UserResource } from "./users";

export interface ExpenseRevisionSnapshotResource {
  description: string;
  category: string;
  amountCents: number;
  currency: string;
  expenseDate: string;
  splitMethod: SplitMethod;
  paidBy: string;
}

export const ExpenseRevisionSnapshotResource = createTransformer<
  ExpenseRevisionSnapshotResource,
  ExpenseRevisionSnapshotResource
>("ExpenseRevisionSnapshotResource", {
  description: "description",
  category: "category",
  amountCents: "amountCents",
  currency: "currency",
  expenseDate: "expenseDate",
  splitMethod: "splitMethod",
  paidBy: "paidBy",
});

export interface ExpenseRevisionResource {
  id: string;
  expenseId: string;
  updatedBy: string;
  updatedByUser: UserResource;
  oldSnapshot: ExpenseRevisionSnapshotResource;
  newSnapshot: ExpenseRevisionSnapshotResource;
  isLatest: boolean;
  createdAt: string;
}

export const ExpenseRevisionResource = createTransformer<
  Omit<ExpenseRevision, "old_snapshot" | "new_snapshot"> & {
    updatedByUser: UserResource;
    old_snapshot: ExpenseRevisionSnapshotResource;
    new_snapshot: ExpenseRevisionSnapshotResource;
  },
  ExpenseRevisionResource
>("ExpenseRevisionResource", {
  id: "id",
  expenseId: "expense_id",
  updatedBy: "updated_by",
  updatedByUser: "updatedByUser",
  oldSnapshot: (src) => ExpenseRevisionSnapshotResource.from(src.old_snapshot),
  newSnapshot: (src) => ExpenseRevisionSnapshotResource.from(src.new_snapshot),
  isLatest: "is_latest",
  createdAt: "created_at",
});

export type ListExpenseRevisionsResponse = ApiResponse<
  ExpenseRevisionResource[],
  { totalCount?: number }
>;
