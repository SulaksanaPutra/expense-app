import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource, ListExpensesRequest } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import { parseCycleParam } from "@/utils/cycles";

export type ExpenseOwnershipFilter = NonNullable<
  ListExpensesRequest["ownership"]
>;
export type ExpenseStatusFilter = NonNullable<ListExpensesRequest["status"]>;
export type ExpenseSortOption = NonNullable<ListExpensesRequest["sortBy"]>;

export interface LedgerGroupMemberSummary {
  userId: string;
  fullName: string;
  avatarUrl?: string | null;
  status: GroupMemberResource["status"];
}

export interface LedgerGroupSummary {
  id: string;
  name: string;
  slug: string;
  status: GroupResource["status"];
  baseCurrency: string;
  splitMode: GroupResource["splitMode"];
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay?: number;
  autoSettleOnReset?: boolean;
  currentUserRole?: GroupResource["currentUserRole"];
  currentUserStatus?: GroupMemberResource["status"] | null;
  members: LedgerGroupMemberSummary[];
}

export function getUserShareCents(
  expense: Pick<ExpenseResource, "splitBreakdown">,
  userId: string,
): number {
  const entry = expense.splitBreakdown.find((item) => item.userId === userId);
  return entry ? Math.trunc(entry.shareCents) : 0;
}

export function matchesExpenseCategory(
  expenseCategory: string,
  selectedCategory: string,
): boolean {
  if (!selectedCategory || selectedCategory === "all") return true;
  const expLower = expenseCategory.trim().toLowerCase();
  const selLower = selectedCategory.trim().toLowerCase();
  if (expLower === selLower) return true;
  if (selLower === "groceries") return expLower.includes("grocer");
  if (selLower === "utilities") return expLower.includes("utilit");
  if (selLower === "dining") {
    return expLower.includes("dining") || expLower.includes("food & drink");
  }
  if (selLower === "travel") {
    return (
      expLower.includes("travel") ||
      expLower.includes("transit") ||
      expLower.includes("transport")
    );
  }
  return false;
}

export function getExpensePermissions(params: {
  expense: ExpenseResource;
  group?: LedgerGroupSummary | null;
  currentUserId: string;
}): {
  canEdit: boolean;
  canDelete: boolean;
  canLogAdjustment: boolean;
} {
  const { expense, group, currentUserId } = params;
  const member = group?.members.find((m) => m.userId === currentUserId);
  const userStatus = group?.currentUserStatus ?? member?.status ?? null;
  const isActiveMember = userStatus === "ACTIVE";
  const isAdmin = isActiveMember && group?.currentUserRole === "ADMIN";
  const isCreator = isActiveMember && expense.createdBy === currentUserId;
  const isArchived = group?.status === "ARCHIVED";

  const canModify = !expense.isLocked && !isArchived && (isAdmin || isCreator);
  const canLogAdjustment =
    Boolean(expense.isLocked) && !isArchived && isActiveMember;

  return {
    canEdit: canModify,
    canDelete: canModify,
    canLogAdjustment,
  };
}

export function isGroupSettledForUser(
  groupId: string,
  currentUserId: string,
  balances: readonly GroupBalanceResource[],
  debts: readonly GroupDebtResource[],
): boolean {
  const myBalance = balances.find(
    (b) => b.groupId === groupId && b.userId === currentUserId,
  );
  if (myBalance) {
    return myBalance.balanceCents === 0 && myBalance.unsettledExpenseCount === 0;
  }
  const hasOpenDebt = debts.some(
    (d) =>
      d.groupId === groupId &&
      d.amountCents > 0 &&
      (d.payerId === currentUserId || d.recipientId === currentUserId),
  );
  return !hasOpenDebt;
}

export function stepCycleSlugSafe(
  cycleSlug: string,
  deltaMonths: number,
): string {
  const safe = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safe.split("-");
  const d = new Date(
    Date.UTC(
      Number.parseInt(yStr, 10),
      Number.parseInt(mStr, 10) - 1 + deltaMonths,
      1,
    ),
  );
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function isBillingCycleClosedForWindow(
  groupId: string,
  cycleSlug: string,
  anchorDay: number,
  billingCycles: readonly BillingCycleResource[],
): boolean {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
  const windowStartIso = new Date(
    Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0),
  )
    .toISOString()
    .slice(0, 10);
  const windowEndIso = new Date(
    Date.UTC(year, monthIdx + 1, clampedAnchor, 0, 0, 0, 0),
  )
    .toISOString()
    .slice(0, 10);

  return billingCycles.some((bc) => {
    if (bc.groupId !== groupId || bc.status !== "CLOSED") return false;
    const bcStart = bc.periodStart.slice(0, 10);
    const bcEnd = bc.periodEnd.slice(0, 10);
    return (
      (bcStart <= windowStartIso && bcEnd >= windowStartIso) ||
      (bcStart < windowEndIso && bcEnd >= windowEndIso) ||
      (bcStart >= windowStartIso && bcStart < windowEndIso)
    );
  });
}

export function parseOwnershipParam(raw: string | null): ExpenseOwnershipFilter {
  if (raw === "paid-by-me" || raw === "split-with-me") return raw;
  return "all";
}

export function parseStatusParam(raw: string | null): ExpenseStatusFilter {
  if (raw === "settled" || raw === "pending") return raw;
  return "all";
}

export function parseSortParam(raw: string | null): ExpenseSortOption {
  if (
    raw === "date-desc" ||
    raw === "date-asc" ||
    raw === "amount-desc" ||
    raw === "amount-asc" ||
    raw === "share-desc"
  ) {
    return raw;
  }
  return "date-desc";
}

export function parsePageParam(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export function parseCategoryParam(raw: string | null): string {
  if (!raw) return "all";
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .trim()
    .slice(0, 64)
    .trim();
  if (!cleaned || cleaned.toLowerCase() === "all") return "all";
  return cleaned;
}
