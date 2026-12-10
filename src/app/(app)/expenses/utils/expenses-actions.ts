import type {
  BillingCycleResource,
  CloseBillingCycleResponse,
} from "@/dto/billing-cycles";
import type {
  ExpenseReportResource,
  ExpensesReportExportRequest,
  ListExpenseReportsResponse,
} from "@/dto/expense-reports";
import type { DeleteExpenseResponse } from "@/dto/expenses";
import type { ListExpensesRequest } from "@/dto/expenses";
import { downloadExpensesReport } from "@/utils/export";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

async function parseJsonResponse<T>(res: Response): Promise<T | null> {
  const raw = await res.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn("[expenses-actions] Non-JSON response payload:", err);
    return null;
  }
}

export async function deleteExpenseApi(
  expenseId: string,
  groupId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch(
      `/api/expenses/${encodeURIComponent(expenseId)}?groupId=${encodeURIComponent(groupId)}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId }),
      },
    );
    const data = await parseJsonResponse<
      Partial<DeleteExpenseResponse> & { error?: string }
    >(res);

    if (!res.ok) {
      return {
        ok: false,
        error: data?.error || "Unable to delete expense. Please try again.",
      };
    }
    return { ok: true };
  } catch (err) {
    console.error("[expenses-actions] Delete expense request failed:", err);
    return { ok: false, error: "Network error while deleting expense." };
  }
}

export async function closeBillingCycleApi(
  groupId: string,
  cycleSlug: string,
): Promise<
  | {
      ok: true;
      billingCycle: BillingCycleResource;
      lockedExpenseCount: number;
    }
  | { ok: false; error: string }
> {
  try {
    const response = await fetch("/api/billing-cycles/close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId, cycleSlug }),
    });
    const payload = await parseJsonResponse<
      Partial<CloseBillingCycleResponse> & { error?: string }
    >(response);
    if (!response.ok || !payload?.data?.billingCycle) {
      return {
        ok: false,
        error:
          payload?.error || "Unable to close and lock this billing cycle.",
      };
    }
    return {
      ok: true,
      billingCycle: payload.data.billingCycle,
      lockedExpenseCount: payload.data.lockedExpenseCount ?? 0,
    };
  } catch (err) {
    console.error("[expenses-actions] Close billing cycle request failed:", err);
    return { ok: false, error: "Network error while closing billing cycle." };
  }
}

function toExportRow(report: ExpenseReportResource): ExpensesReportExportRequest {
  return {
    id: report.expenseId,
    groupName: report.groupName,
    expenseDate: report.expenseDate,
    description: report.description,
    category: report.category,
    payer: report.payer,
    amountCents: report.amountCents,
    currency: report.currency,
    splitMethod: report.splitMethod,
    isLocked: report.isLocked,
  };
}

export async function exportExpensesReportCsv(params: {
  activeGroupId: string;
  scopeLabel: string;
  cycle: string;
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  currentUserId: string;
  searchQuery: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const query = new URLSearchParams({ cycleSlug: params.cycle });
  if (params.activeGroupId && params.activeGroupId !== ALL_GROUPS_VALUE) {
    query.set("groupId", params.activeGroupId);
  }
  if (params.selectedCategory && params.selectedCategory !== "all") {
    query.set("category", params.selectedCategory);
  }
  if (params.ownershipFilter === "paid-by-me" && params.currentUserId) {
    query.set("paidBy", params.currentUserId);
  }
  if (params.searchQuery.trim()) {
    query.set("searchQuery", params.searchQuery.trim());
  }

  try {
    const response = await fetch(`/api/expenses/report?${query.toString()}`);
    const payload = await parseJsonResponse<
      Partial<ListExpenseReportsResponse> & { error?: string }
    >(response);

    if (!response.ok || !Array.isArray(payload?.data)) {
      return {
        ok: false,
        error: payload?.error || "Unable to download expense report.",
      };
    }

    const rows = payload.data.map(toExportRow);
    downloadExpensesReport({
      scopeLabel: params.scopeLabel,
      cycleSlug: payload.meta?.cycleSlug || params.cycle,
      expenses: rows,
      format: "csv",
      filename: `ledgersplit-${params.scopeLabel}-${params.cycle}.csv`,
    });
    return { ok: true };
  } catch (err) {
    console.error("[expenses-actions] Export report request failed:", err);
    return { ok: false, error: "Network error while exporting expense report." };
  }
}
