import type {
  BillingCycleResource,
  CloseBillingCycleResponse,
} from "@/dto/billing-cycles";
import type { ListExpenseReportsResponse } from "@/dto/expense-reports";
import type {
  DeleteExpenseResponse,
  ListExpensesRequest,
} from "@/dto/expenses";
import { downloadExpensesReport, mapReportToExportRow } from "@/utils/export";
import { fetchJsonOrEmptyList, fetchResponse} from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

async function parseJsonResponse<T>(res: Response): Promise<T | null> {
  const raw = await res.text();
  if (!raw) return null;
  let parsed: T | null = null;
  try {
    parsed = JSON.parse(raw) as T;
  } catch (err) {
    console.warn("[expenses-actions] Non-JSON response payload:", err);
  }
  return parsed;
}

export async function deleteExpenseApi(
  expenseId: string,
  groupId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchResponse(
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
    const response = await fetchResponse("/api/billing-cycles/close", {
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
        error: payload?.error || "Unable to close and lock this billing cycle.",
      };
    }
    return {
      ok: true,
      billingCycle: payload.data.billingCycle,
      lockedExpenseCount: payload.data.lockedExpenseCount ?? 0,
    };
  } catch (err) {
    console.error(
      "[expenses-actions] Close billing cycle request failed:",
      err,
    );
    return { ok: false, error: "Network error while closing billing cycle." };
  }
}

export async function exportExpensesReportCsv(params: {
  activeGroupId: string;
  scopeLabel: string;
  cycle: string;
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  currentUserId: string;
  searchQuery: string;
  groupNameById?: ReadonlyMap<string, string>;
}): Promise<{ ok: true; empty?: boolean } | { ok: false; error: string }> {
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
    const payload = await fetchJsonOrEmptyList<ListExpenseReportsResponse>(
      `/api/expenses/report?${query.toString()}`,
    );
    if (payload.data.length === 0) {
      return { ok: true, empty: true };
    }

    const rows = payload.data.map((report) =>
      mapReportToExportRow(report, params.groupNameById),
    );
    downloadExpensesReport({
      scopeLabel: params.scopeLabel,
      cycleSlug: payload.meta?.cycleSlug || params.cycle,
      expenses: rows,
      format: "csv",
      filename: `ledgersplit-${params.scopeLabel}-${params.cycle}.csv`,
    });
    return { ok: true, empty: false };
  } catch (err) {
    console.error("[expenses-actions] Export report request failed:", err);
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : "Network error while exporting expense report.",
    };
  }
}
