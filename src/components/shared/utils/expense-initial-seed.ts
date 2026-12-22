import { formatMinorUnitsDecimal } from "@/utils/money";
import type { SelectOptionProps } from "@/components/ui/select";
import type { ShellMembershipResource, ShellUserResource } from "@/dto/shell";
import type { UserSettingResource } from "@/dto/user-settings";
import type { GroupResource } from "@/dto/groups";
import type { ExpenseResource } from "@/dto/expenses";
import {
  buildInitialEditState,
  buildInitialGroupState,
  CATEGORY_OPTIONS,
  EXPENSE_CATEGORIES,
  getTodayIsoDate,
} from "./expense-modal-helpers";

export function buildExpenseInitialSeed(params: {
  nonArchivedGroups: ReadonlyArray<
    (Pick<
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
    }
  >;
  initialGroupId: string;
  expense: ExpenseResource | null;
  isEditMode: boolean;
  isAdjustmentMode: boolean;
  currentUser:
    | (ShellUserResource & {
        autoIncludeInExpenses?: boolean;
        receiptStorageUsedBytes?: number;
        defaultSplitMethod?: UserSettingResource["notificationPrefs"]["defaultSplitMethod"];
      })
    | null;
}) {
  const {
    nonArchivedGroups,
    initialGroupId,
    expense,
    isEditMode,
    isAdjustmentMode,
    currentUser,
  } = params;
  const initGroup =
    nonArchivedGroups.find((g) => g.id === initialGroupId) ?? null;
  const initMembers: ReadonlyArray<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }> = initGroup?.members ?? [];

  if (expense && (isEditMode || isAdjustmentMode)) {
    const base = buildInitialEditState(
      initGroup,
      initMembers,
      expense,
      currentUser,
    );
    if (!isAdjustmentMode) return base;
    const bc = initGroup?.baseCurrency ?? expense.currency;
    const negatedExact: Record<string, string> = {};
    for (const [uid, val] of Object.entries(base.exactInputs)) {
      negatedExact[uid] = !val ? "" : val.startsWith("-") ? val : `-${val}`;
    }
    return {
      ...base,
      amountInput: `-${formatMinorUnitsDecimal(expense.amountCents, bc)}`,
      description: `Adjustment: ${expense.description}`.slice(0, 200),
      expenseDate: getTodayIsoDate(),
      exactInputs: negatedExact,
      existingReceiptUrl: null,
    };
  }

  return {
    ...buildInitialGroupState(initGroup, initMembers, currentUser),
    amountInput: "",
    description: "",
    category: EXPENSE_CATEGORIES[0] as string,
    expenseDate: getTodayIsoDate(),
    existingReceiptUrl: null as string | null,
  };
}

export function buildExpenseSelectOptions(params: {
  nonArchivedGroups: ReadonlyArray<
    (Pick<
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
    }
  >;
  category: string;
  groupMembers: ReadonlyArray<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>;
  currentUserId?: string;
}): {
  groupOptions: SelectOptionProps[];
  categoryOptions: SelectOptionProps[];
  memberOptions: SelectOptionProps[];
} {
  const { nonArchivedGroups, category, groupMembers, currentUserId } = params;
  const groupOptions: SelectOptionProps[] = nonArchivedGroups.map((g) => ({
    value: g.id,
    label: g.name,
    description: `${g.baseCurrency} · ${g.activeSplitCount} ${g.activeSplitCount === 1 ? "split" : "splits"}`,
  }));
  const categoryOptions: SelectOptionProps[] =
    !category || CATEGORY_OPTIONS.some((opt) => opt.value === category)
      ? CATEGORY_OPTIONS
      : [{ value: category, label: category }, ...CATEGORY_OPTIONS];
  const memberOptions: SelectOptionProps[] = groupMembers.map((m) => ({
    value: m.id,
    label: m.id === currentUserId ? `${m.fullName} (You)` : m.fullName,
  }));
  return { groupOptions, categoryOptions, memberOptions };
}
