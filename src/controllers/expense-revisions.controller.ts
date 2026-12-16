import { z } from "zod";
import {
  ExpenseRevisionResource,
  type ExpenseRevisionSnapshotResource,
  type ListExpenseRevisionsResponse,
} from "@/dto/expense-revisions";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { buildFallbackUserResource, hydrateMapById } from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { expenseRevisionsService } from "@/services/expense-revisions.service";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { usersService } from "@/services/users.service";
import { EXPENSE_REVISION_SNAPSHOT_KEY, SPLIT_METHOD } from "@/types";

function readSnapshotField(
  record: Record<string, unknown>,
  primaryKey: string,
  legacyKey: string,
): unknown {
  if (record[primaryKey] !== undefined) {
    return record[primaryKey];
  }
  return record[legacyKey];
}

function resolveSnapshot(raw: unknown): ExpenseRevisionSnapshotResource {
  const obj = (
    raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
  ) as Record<string, unknown>;
  const amountValue = readSnapshotField(
    obj,
    EXPENSE_REVISION_SNAPSHOT_KEY.AMOUNT_CENTS,
    EXPENSE_REVISION_SNAPSHOT_KEY.AMOUNT_CENTS_SNAKE,
  );
  const expenseDateValue = readSnapshotField(
    obj,
    EXPENSE_REVISION_SNAPSHOT_KEY.EXPENSE_DATE,
    EXPENSE_REVISION_SNAPSHOT_KEY.EXPENSE_DATE_SNAKE,
  );
  const splitMethodValue = readSnapshotField(
    obj,
    EXPENSE_REVISION_SNAPSHOT_KEY.SPLIT_METHOD,
    EXPENSE_REVISION_SNAPSHOT_KEY.SPLIT_METHOD_SNAKE,
  );
  const paidByValue = readSnapshotField(
    obj,
    EXPENSE_REVISION_SNAPSHOT_KEY.PAID_BY,
    EXPENSE_REVISION_SNAPSHOT_KEY.PAID_BY_SNAKE,
  );
  return {
    description: String(obj.description ?? ""),
    category: String(obj.category ?? ""),
    amountCents: Number(amountValue ?? 0),
    currency: String(obj.currency ?? ""),
    expenseDate: String(expenseDateValue ?? ""),
    splitMethod: String(
      splitMethodValue ?? SPLIT_METHOD.EQUAL,
    ) as ExpenseRevisionSnapshotResource["splitMethod"],
    paidBy: String(paidByValue ?? ""),
  };
}

async function list(rawInput: unknown): Promise<ListExpenseRevisionsResponse> {
  const userId = await sessionService.getUserId();
  const request = parseInput(z.object({ expenseId: z.uuid() }), rawInput);
  const expense = await expensesService.getById(request.expenseId);
  await assertActiveGroupMember(
    () => Promise.resolve(userId),
    (uid) => groupMembersService.getByGroupAndUser(expense.group_id, uid),
  );
  const revisions = await expenseRevisionsService.listByExpense(
    request.expenseId,
  );

  const userById = await hydrateMapById(
    revisions.map((r) => r.updated_by),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );
  const data = ExpenseRevisionResource.fromMany(
    revisions.map((revision) => ({
      ...revision,
      updatedByUser:
        userById.get(revision.updated_by) ??
        buildFallbackUserResource(revision.updated_by),
      old_snapshot: resolveSnapshot(revision.old_snapshot),
      new_snapshot: resolveSnapshot(revision.new_snapshot),
    })),
  );
  return { data, meta: { totalCount: data.length } };
}

export const expenseRevisionsController = {
  list,
};
