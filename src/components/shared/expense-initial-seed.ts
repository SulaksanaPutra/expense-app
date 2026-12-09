import type { SelectOption } from "@/components/ui/Select";
import type {
  ShellGroupMember,
  ShellGroupSummary,
  ShellUserSummary,
} from "@/components/shell/types";
import type { ExpenseResource } from "@/dto/expenses";
import {
  buildInitialEditState,
  buildInitialGroupState,
  CATEGORY_OPTIONS,
  EXPENSE_CATEGORIES,
  formatMinorUnitsPlain,
  getTodayIsoDate,
} from "./expense-modal-helpers";

export function buildExpenseInitialSeed(params: {
  nonArchivedGroups: readonly ShellGroupSummary[];
  initialGroupId: string;
  expense: ExpenseResource | null;
  isEditMode: boolean;
  isAdjustmentMode: boolean;
  currentUser: ShellUserSummary | null;
}) {
  const {
    nonArchivedGroups,
    initialGroupId,
    expense,
    isEditMode,
    isAdjustmentMode,
    currentUser,
  } = params;
  const initGroup = nonArchivedGroups.find((g) => g.id === initialGroupId) ?? null;
  const initMembers: readonly ShellGroupMember[] = initGroup?.members ?? [];

  if (expense && (isEditMode || isAdjustmentMode)) {
    const base = buildInitialEditState(initGroup, initMembers, expense, currentUser);
    if (!isAdjustmentMode) return base;
    const bc = initGroup?.baseCurrency ?? expense.currency;
    const negatedExact: Record<string, string> = {};
    for (const [uid, val] of Object.entries(base.exactInputs)) {
      negatedExact[uid] = !val ? "" : val.startsWith("-") ? val : `-${val}`;
    }
    return {
      ...base,
      amountInput: `-${formatMinorUnitsPlain(expense.amountCents, bc)}`,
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
  nonArchivedGroups: readonly ShellGroupSummary[];
  category: string;
  groupMembers: readonly ShellGroupMember[];
  currentUserId?: string;
}): {
  groupOptions: SelectOption[];
  categoryOptions: SelectOption[];
  memberOptions: SelectOption[];
} {
  const { nonArchivedGroups, category, groupMembers, currentUserId } = params;
  const groupOptions: SelectOption[] = nonArchivedGroups.map((g) => ({
    value: g.id,
    label: g.name,
    description: `${g.baseCurrency} · ${g.activeSplitCount} ${g.activeSplitCount === 1 ? "split" : "splits"}`,
  }));
  const categoryOptions: SelectOption[] =
    !category || CATEGORY_OPTIONS.some((opt) => opt.value === category)
      ? CATEGORY_OPTIONS
      : [{ value: category, label: category }, ...CATEGORY_OPTIONS];
  const memberOptions: SelectOption[] = groupMembers.map((m) => ({
    value: m.id,
    label: m.id === currentUserId ? `${m.fullName} (You)` : m.fullName,
  }));
  return { groupOptions, categoryOptions, memberOptions };
}
