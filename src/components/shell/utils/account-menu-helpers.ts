import type { ToastItemProps } from "@/components/ui/toast";
import type { SignOutResource } from "@/dto/auth";
import type { ListExpenseReportsResponse } from "@/dto/expense-reports";
import { downloadExpensesReport, mapReportToExportRow } from "@/utils/export";
import { fetchJsonOrEmptyList } from "@/utils/http";
import {
  ALL_GROUPS_VALUE,
  formatCycleLabel,
  sanitizeRedirectPath,
} from "@/utils/url-state";

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  CAD: "CA$",
  AUD: "A$",
  JPY: "¥",
  CHF: "CHF",
  SGD: "S$",
  INR: "₹",
};

export function formatCurrencyBadge(currencyCode?: string | null): string {
  const code = (currencyCode || "USD").trim().toUpperCase();
  if (CURRENCY_SYMBOLS[code]) {
    return `${code} (${CURRENCY_SYMBOLS[code]})`;
  }
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    const symbol = parts.find((p) => p.type === "currency")?.value;
    if (symbol && symbol !== code) {
      return `${code} (${symbol})`;
    }
  } catch (err) {
    console.warn("[account-menu] Unsupported currency code:", code, err);
  }
  return code;
}

export async function signOutAccount(
  onPushToast: (toast: Omit<ToastItemProps, "id">) => void,
): Promise<void> {
  try {
    const res = await fetch("/api/auth/sign-out", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      onPushToast({
        tone: "error",
        title: "Sign out failed",
        description: "Unable to sign out right now. Please try again.",
      });
      return;
    }
    const payload = (await res.json()) as SignOutResource & {
      data?: SignOutResource;
    };
    const target = sanitizeRedirectPath(
      payload.redirectUrl ?? payload.data?.redirectUrl,
      "/login",
    );
    window.location.assign(target);
  } catch (err) {
    console.error("[account-menu] Sign out failed:", err);
    onPushToast({
      tone: "error",
      title: "Sign out failed",
      description: "Network error while signing out. Please try again.",
    });
  }
}

export async function exportMonthlyLedger(params: {
  activeGroupId: string;
  activeGroupName?: string;
  groupNameById?: ReadonlyMap<string, string>;
  cycle: string;
  onPushToast: (toast: Omit<ToastItemProps, "id">) => void;
}): Promise<void> {
  const { activeGroupId, activeGroupName, groupNameById, cycle, onPushToast } =
    params;
  const searchParams = new URLSearchParams({ cycleSlug: cycle });
  if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
    searchParams.set("groupId", activeGroupId);
  }
  const reportUrl = `/api/expenses/report?${searchParams.toString()}`;
  onPushToast({
    tone: "info",
    title: "Export started",
    description: `Preparing ${formatCycleLabel(cycle, "long")} ledger CSV.`,
  });
  try {
    const payload =
      await fetchJsonOrEmptyList<ListExpenseReportsResponse>(reportUrl);
    if (!Array.isArray(payload.data) || payload.data.length === 0) {
      onPushToast({
        tone: "info",
        title: "Nothing to export",
        description: "No matching expenses found for this period.",
      });
      return;
    }
    const resolvedGroupNameById = new Map<string, string>(
      groupNameById ?? [],
    );
    if (
      activeGroupId &&
      activeGroupId !== ALL_GROUPS_VALUE &&
      activeGroupName &&
      !resolvedGroupNameById.has(activeGroupId)
    ) {
      resolvedGroupNameById.set(activeGroupId, activeGroupName);
    }
    const expenses = payload.data.map((row) =>
      mapReportToExportRow(row, resolvedGroupNameById),
    );
    downloadExpensesReport({
      scopeLabel: activeGroupName ?? "All Groups",
      cycleSlug: cycle,
      expenses,
      format: "csv",
    });
  } catch (err) {
    console.error("[account-menu] Ledger export failed:", err);
    onPushToast({
      tone: "error",
      title: "Export failed",
      description: "Unable to download ledger CSV.",
    });
  }
}
