import { z } from "zod";
import {
  ExpenseRevisionResource,
  type ExpenseRevisionSnapshotResource,
  type ListExpenseRevisionsResponse,
} from "@/dto/expense-revisions";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { buildFallbackUserResource, hydrateMapById } from "@/lib/hydration";
import { parseInput } from "@/lib/validation";
import { expenseRevisionsService } from "@/services/expense-revisions.service";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { usersService } from "@/services/users.service";
import { SPLIT_METHOD, type Json } from "@/types";

function resolveSnapshot(raw: Json): ExpenseRevisionSnapshotResource {
  const obj = (
    raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
  ) as Record<string, unknown>;
  return {
    description: String(obj.description ?? ""),
    category: String(obj.category ?? ""),
    amountCents: Number(obj.amountCents ?? obj.amount_cents ?? 0),
    currency: String(obj.currency ?? ""),
    expenseDate: String(obj.expenseDate ?? obj.expense_date ?? ""),
    splitMethod: String(
      obj.splitMethod ?? obj.split_method ?? SPLIT_METHOD.EQUAL,
    ) as ExpenseRevisionSnapshotResource["splitMethod"],
    paidBy: String(obj.paidBy ?? obj.paid_by ?? ""),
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
