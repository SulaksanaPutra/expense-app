import type {
  ListExpenseReportsOutput,
  ListExpenseReportsRequest,
} from "@/dto/expense-reports";
import { sessionService } from "@/services/session.service";
import type { ExpenseReport, ExpenseReportInsert } from "@/types";

const DEFAULT_REPORT_LIMIT = 1000;
const MAX_REPORT_LIMIT = 5000;

function clampLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return DEFAULT_REPORT_LIMIT;
  }
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_REPORT_LIMIT);
}

function resolveLastSyncedAt(reports: ExpenseReport[]): string | null {
  return reports.reduce<string | null>(
    (latest, row) =>
      latest === null || row.synced_at > latest ? row.synced_at : latest,
    null,
  );
}

async function list(
  request: ListExpenseReportsRequest = {},
): Promise<ListExpenseReportsOutput> {
  const supabase = await sessionService.getClient();
  const limit = clampLimit(request.limit);

  let query = supabase
    .from("expense_reports")
    .select("*", { count: "exact" })
    .order("expense_date", { ascending: false });

  if (request.groupId) {
    query = query.eq("group_id", request.groupId);
  }
  if (request.cycleSlug) {
    query = query.eq("cycle_slug", request.cycleSlug);
  }
  if (request.category && request.category !== "all") {
    query = query.eq("category", request.category);
  }
  if (request.paidBy) {
    query = query.eq("paid_by", request.paidBy);
  }
  if (request.searchQuery?.trim()) {
    query = query.ilike("description", `%${request.searchQuery.trim()}%`);
  }

  const { data, count } = await query.range(0, limit - 1);
  const totalCount = count ?? data.length;
  return {
    reports: data,
    totalCount,
    truncated: totalCount > data.length,
    limit,
    lastSyncedAt: resolveLastSyncedAt(data),
  };
}

async function getByExpenseId(expenseId: string): Promise<ExpenseReport> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("expense_reports")
    .select("*")
    .eq("expense_id", expenseId)
    .single();
}

async function upsertProjection(
  rows: ExpenseReportInsert[],
): Promise<ExpenseReport[]> {
  const admin = await sessionService.getAdminClient();
  return admin
    .from("expense_reports")
    .upsert(rows, { onConflict: "expense_id" })
    .select("*");
}

async function deleteByExpenseIds(
  expenseIds: string[],
): Promise<ExpenseReport[]> {
  const uniqueIds = Array.from(new Set(expenseIds.filter(Boolean)));
  const admin = await sessionService.getAdminClient();
  return admin
    .from("expense_reports")
    .delete()
    .in("expense_id", uniqueIds)
    .select("*");
}

async function lockByExpenseIds(
  expenseIds: string[],
  syncedAt: string = new Date().toISOString(),
): Promise<ExpenseReport[]> {
  const uniqueIds = Array.from(new Set(expenseIds.filter(Boolean)));
  const admin = await sessionService.getAdminClient();
  return admin
    .from("expense_reports")
    .update({
      is_locked: true,
      synced_at: syncedAt,
    })
    .in("expense_id", uniqueIds)
    .select("*");
}

export const expenseReportsService = {
  list,
  getByExpenseId,
  upsertProjection,
  deleteByExpenseIds,
  lockByExpenseIds,
};
