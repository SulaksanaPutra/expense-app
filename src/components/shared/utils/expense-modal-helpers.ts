import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { SelectOptionProps } from "@/components/ui/select";
import type { ShellMembershipResource, ShellUserResource } from "@/dto/shell";
import type { UserSettingResource } from "@/dto/user-settings";
import type { GroupResource } from "@/dto/groups";
import type { ExpenseResource } from "@/dto/expenses";
import { getCurrencyMinorDigits } from "@/utils/money";

export const EXPENSE_CATEGORIES = [
  "Groceries",
  "Housing & Utilities",
  "Dining & Social",
  "Travel & Fuel",
  "Supplies & Misc",
  "Entertainment",
  "General",
] as const;

export const SPLIT_METHOD_OPTIONS: Array<
  SegmentedOptionProps<ExpenseResource["splitMethod"]>
> = [
  {
    value: "EQUAL",
    label: "Equal",
    panelId: "expense-modal-split-panel-EQUAL",
  },
  {
    value: "PERCENTAGE",
    label: "Percentage",
    panelId: "expense-modal-split-panel-PERCENTAGE",
  },
  {
    value: "EXACT",
    label: "Exact",
    panelId: "expense-modal-split-panel-EXACT",
  },
  {
    value: "SHARES",
    label: "Shares",
    panelId: "expense-modal-split-panel-SHARES",
  },
];

export const CATEGORY_OPTIONS: SelectOptionProps[] = EXPENSE_CATEGORIES.map(
  (cat) => ({
    value: cat,
    label: cat,
  }),
);

export const RECEIPT_POLICY_THRESHOLD_CENTS = 10_000;

export function computeEqualSharePercentages(
  memberIds: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (memberIds.length === 0) return result;
  const count = memberIds.length;
  const totalBps = 10_000;
  const baseBps = Math.floor(totalBps / count);
  let remainder = totalBps - baseBps * count;
  for (const id of memberIds) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    result.set(id, (baseBps + extra) / 100);
  }
  return result;
}

export function generateIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}-${Math.random().toString(36).slice(2, 11)}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidIsoDateInput(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function formatMinorUnitsPlain(
  minorUnits: number,
  currency: string,
): string {
  const digits = getCurrencyMinorDigits(currency);
  const divisor = 10 ** digits;
  return (minorUnits / divisor).toFixed(digits);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildInitialGroupState(
  group:
    | ((Pick<
        GroupResource,
        "id" | "name" | "status" | "groupType" | "baseCurrency"
      > &
        Partial<
          Pick<
            GroupResource,
            "slug" | "category" | "splitMode" | "currentUserRole"
          >
        > & {
          currentUserStatus?: ShellMembershipResource["status"] | null;
          activeSplitCount: number;
        }) & {
        members?: Array<{
          id: string;
          fullName: string;
          email?: string;
          avatarUrl?: string | null;
          sharePercentage?: number;
          shareUnits?: number;
        }>;
        allowAnyMemberAddExpense?: boolean;
        requireReceiptOver100?: boolean;
      })
    | null,
  members: ReadonlyArray<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>,
  currentUser:
    | (ShellUserResource & {
        autoIncludeInExpenses?: boolean;
        receiptStorageUsedBytes?: number;
        defaultSplitMethod?: UserSettingResource["notificationPrefs"]["defaultSplitMethod"];
      })
    | null,
) {
  if (!group) {
    return {
      paidBy: currentUser?.id ?? "",
      splitMethod: currentUser?.defaultSplitMethod ?? "EQUAL",
      includedMemberIds: [],
      percentageInputs: {},
      exactInputs: {},
      shareInputs: {},
    };
  }

  const memberIds = members.map((m) => m.id);
  const defaultPayer =
    currentUser && memberIds.includes(currentUser.id)
      ? currentUser.id
      : (memberIds[0] ?? "");

  const includedMemberIds =
    currentUser &&
    currentUser.autoIncludeInExpenses === false &&
    memberIds.length > 1
      ? memberIds.filter((id) => id !== currentUser.id)
      : memberIds;

  const equalMap = computeEqualSharePercentages(includedMemberIds);
  const isRatioMode =
    (group.splitMode === "PERCENTAGE" || group.splitMode === "CUSTOM") &&
    group.status !== "NEEDS_RATIO_UPDATE" &&
    members.some((m) => typeof m.sharePercentage === "number");

  const resolvedSplitMethod: ExpenseResource["splitMethod"] =
    group.splitMode === "SHARES"
      ? "SHARES"
      : isRatioMode
        ? "PERCENTAGE"
        : (currentUser?.defaultSplitMethod ?? "EQUAL");

  const customRatioSum = members.reduce(
    (sum, m) => sum + Math.round((m.sharePercentage ?? 0) * 100),
    0,
  );
  const useMemberRatios =
    isRatioMode &&
    includedMemberIds.length === memberIds.length &&
    Math.abs(customRatioSum - 10_000) <= 1;

  return {
    paidBy: defaultPayer,
    splitMethod: resolvedSplitMethod,
    includedMemberIds,
    percentageInputs: Object.fromEntries(
      members.map((m) => [
        m.id,
        String(
          useMemberRatios
            ? (m.sharePercentage ?? equalMap.get(m.id) ?? 0)
            : (equalMap.get(m.id) ?? 0),
        ),
      ]),
    ),
    exactInputs: Object.fromEntries(members.map((m) => [m.id, ""])),
    shareInputs: Object.fromEntries(
      members.map((m) => [
        m.id,
        String(
          typeof m.shareUnits === "number" &&
            Number.isFinite(m.shareUnits) &&
            m.shareUnits >= 0
            ? m.shareUnits
            : 1,
        ),
      ]),
    ),
  };
}

export function buildInitialEditState(
  group:
    | ((Pick<
        GroupResource,
        "id" | "name" | "status" | "groupType" | "baseCurrency"
      > &
        Partial<
          Pick<
            GroupResource,
            "slug" | "category" | "splitMode" | "currentUserRole"
          >
        > & {
          currentUserStatus?: ShellMembershipResource["status"] | null;
          activeSplitCount: number;
        }) & {
        members?: Array<{
          id: string;
          fullName: string;
          email?: string;
          avatarUrl?: string | null;
          sharePercentage?: number;
          shareUnits?: number;
        }>;
        allowAnyMemberAddExpense?: boolean;
        requireReceiptOver100?: boolean;
      })
    | null,
  members: ReadonlyArray<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>,
  expense: ExpenseResource,
  currentUser:
    | (ShellUserResource & {
        autoIncludeInExpenses?: boolean;
        receiptStorageUsedBytes?: number;
        defaultSplitMethod?: UserSettingResource["notificationPrefs"]["defaultSplitMethod"];
      })
    | null,
) {
  const baseDefaults = buildInitialGroupState(group, members, currentUser);
  const activeMemberSet = new Set(members.map((m) => m.id));
  const baseCurrency = group?.baseCurrency ?? expense.currency;
  const amountInput = formatMinorUnitsPlain(expense.amountCents, baseCurrency);

  const breakdownByUserId = new Map(
    expense.splitBreakdown.map((item) => [item.userId, item]),
  );
  const matchingActiveIds = expense.splitBreakdown
    .map((item) => item.userId)
    .filter((id) => activeMemberSet.has(id));
  const includedMemberIds =
    matchingActiveIds.length > 0
      ? matchingActiveIds
      : baseDefaults.includedMemberIds;

  const equalMap = computeEqualSharePercentages(includedMemberIds);
  const percentageInputs: Record<string, string> = {};
  const exactInputs: Record<string, string> = {};
  const shareInputs: Record<string, string> = {};

  for (const m of members) {
    const entry = breakdownByUserId.get(m.id);
    if (entry) {
      const derivedPct =
        entry.percentage !== undefined
          ? entry.percentage
          : expense.amountCents > 0
            ? Math.round((entry.shareCents / expense.amountCents) * 10_000) /
              100
            : (equalMap.get(m.id) ?? 0);
      percentageInputs[m.id] = String(derivedPct);
      exactInputs[m.id] = formatMinorUnitsPlain(entry.shareCents, baseCurrency);
      shareInputs[m.id] = String(
        entry.shares !== undefined ? entry.shares : (m.shareUnits ?? 1),
      );
    } else {
      percentageInputs[m.id] = "0";
      exactInputs[m.id] = "";
      shareInputs[m.id] = String(m.shareUnits ?? 1);
    }
  }

  const paidBy = activeMemberSet.has(expense.paidBy)
    ? expense.paidBy
    : baseDefaults.paidBy;
  const parsedDate = expense.expenseDate.slice(0, 10);
  const expenseDate = isValidIsoDateInput(parsedDate)
    ? parsedDate
    : getTodayIsoDate();

  return {
    amountInput,
    description: expense.description,
    category: expense.category,
    expenseDate,
    paidBy,
    splitMethod: expense.splitMethod,
    includedMemberIds,
    percentageInputs,
    exactInputs,
    shareInputs,
    existingReceiptUrl: expense.receiptUrl ?? null,
  };
}
