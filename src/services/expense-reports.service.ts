import type {
  ListExpenseReportsOutput,
  ListExpenseReportsRequest,
} from "@/dto/expense-reports";
import { sessionService } from "@/services/session.service";
import {
  EXPENSE_REPORT_FILTER,
  EXPENSE_REPORT_TABLE,
  type ExpenseReport,
  type ExpenseReportInsert,
  type Group,
} from "@/types";

const DEFAULT_REPORT_LIMIT = 1000;
const MAX_REPORT_LIMIT = 5000;

async function list(
  request: ListExpenseReportsRequest = {},
): Promise<ListExpenseReportsOutput> {
  const supabase = await sessionService.getClient();
  const limit =
    typeof request.limit === "number" && Number.isFinite(request.limit)
      ? Math.min(Math.max(Math.trunc(request.limit), 1), MAX_REPORT_LIMIT)
      : DEFAULT_REPORT_LIMIT;

  let query = supabase
    .from(EXPENSE_REPORT_TABLE.EXPENSE_REPORTS)
    .select("*", { count: "exact" })
    .order("expense_date", { ascending: false });

  if (request.groupId) {
    query = query.eq("group_id", request.groupId);
  }
  if (request.cycleSlug) {
    query = query.eq("cycle_slug", request.cycleSlug);
  }
  if (request.category && request.category !== EXPENSE_REPORT_FILTER.ALL) {
    query = query.eq("category", request.category);
  }
  if (request.paidBy) {
    query = query.eq("paid_by", request.paidBy);
  }
  if (request.searchQuery?.trim()) {
    query = query.ilike("description", `%${request.searchQuery.trim()}%`);
  }

  const { data, count } = await query.range(0, limit - 1);
  const rows: ExpenseReport[] = data;
  const totalCount = count ?? rows.length;
  const lastSyncedAt = rows.reduce<string | null>(
    (latest: string | null, row: ExpenseReport): string | null =>
      latest === null || row.synced_at > latest ? row.synced_at : latest,
    null,
  );
  return {
    reports: rows,
    totalCount,
    truncated: totalCount > rows.length,
    limit,
    lastSyncedAt,
  };
}

async function getByExpenseId(expenseId: string): Promise<ExpenseReport> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(EXPENSE_REPORT_TABLE.EXPENSE_REPORTS)
    .select("*")
    .eq("expense_id", expenseId)
    .single();
}

async function listGroupsByIds(groupIds: string[]): Promise<Group[]> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  const supabase = await sessionService.getClient();
  return supabase
    .from("groups")
    .select("*")
    .in("id", uniqueIds)
    .order("created_at", { ascending: true });
}

async function upsertProjection(rows: ExpenseReportInsert[]): Promise<void> {
  const deduplicatedByExpenseId = new Map<string, ExpenseReportInsert>();
  for (const row of rows) {
    deduplicatedByExpenseId.set(row.expense_id, row);
  }
  const deduplicatedRows = Array.from(deduplicatedByExpenseId.values());
  const admin = await sessionService.getAdminClient();
  await admin
    .from(EXPENSE_REPORT_TABLE.EXPENSE_REPORTS)
    .upsert(deduplicatedRows, { onConflict: "expense_id" });
}

async function runByUniqueExpenseIds(
  expenseIds: string[],
  execute: (
    admin: Awaited<ReturnType<typeof sessionService.getAdminClient>>,
    uniqueIds: string[],
  ) => Promise<void>,
): Promise<void> {
  const uniqueIds = Array.from(new Set(expenseIds.filter(Boolean)));
  const admin = await sessionService.getAdminClient();
  await execute(admin, uniqueIds);
}

async function deleteByExpenseIds(expenseIds: string[]): Promise<void> {
  await runByUniqueExpenseIds(
    expenseIds,
    async (
      admin: Awaited<ReturnType<typeof sessionService.getAdminClient>>,
      uniqueIds: string[],
    ): Promise<void> => {
      await admin
        .from(EXPENSE_REPORT_TABLE.EXPENSE_REPORTS)
        .delete()
        .in("expense_id", uniqueIds);
    },
  );
}

async function lockByExpenseIds(
  expenseIds: string[],
  syncedAt: string = new Date().toISOString(),
): Promise<void> {
  await runByUniqueExpenseIds(
    expenseIds,
    async (
      admin: Awaited<ReturnType<typeof sessionService.getAdminClient>>,
      uniqueIds: string[],
    ): Promise<void> => {
      await admin
        .from(EXPENSE_REPORT_TABLE.EXPENSE_REPORTS)
        .update({
          is_locked: true,
          synced_at: syncedAt,
        })
        .in("expense_id", uniqueIds);
    },
  );
}

export const expenseReportsService = {
  list,
  getByExpenseId,
  listGroupsByIds,
  upsertProjection,
  deleteByExpenseIds,
  lockByExpenseIds,
};
