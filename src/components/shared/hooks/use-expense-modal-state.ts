"use client";

import * as React from "react";
import type { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";
import type {
  ExpenseResource,
  ExpenseSplitItemRequest,
  ExpenseSplitItemResource,
} from "@/dto/expenses";
import type { ShellMembershipResource, ShellUserResource } from "@/dto/shell";
import type { UserSettingResource } from "@/dto/user-settings";
import type { GroupResource } from "@/dto/groups";
import {
  convertMinorUnitsToCurrency,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
  formatMinorUnitsDecimal,
} from "@/utils/money";
import { computeSplitPreview } from "@/utils/split-preview";
import {
  buildExpenseInitialSeed,
  buildExpenseSelectOptions,
} from "../utils/expense-initial-seed";
import {
  buildInitialEditState,
  buildInitialGroupState,
  computeEqualSharePercentages,
  generateIdempotencyKey,
  isValidIsoDateInput,
  RECEIPT_POLICY_THRESHOLD_CENTS,
} from "../utils/expense-modal-helpers";
import { executeExpenseModalSubmit } from "../utils/expense-modal-submit";
import { evaluateExpenseSplit } from "../utils/expense-split-eval";
import { useExpenseGroupData } from "./use-expense-group-data";
import { useExpenseReceiptState } from "./use-expense-receipt-state";
import { useFxRate } from "./use-fx-rates";

export function useExpenseModalState({
  open,
  onClose,
  mode,
  expense,
  groups,
  activeGroupId,
  currentUser,
  onCreated,
  onAdjustmentCreated,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  mode: "create" | "edit" | "adjustment";
  expense: ExpenseResource | null;
  groups: Array<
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
  activeGroupId: string;
  currentUser:
    | (ShellUserResource & {
        autoIncludeInExpenses?: boolean;
        receiptStorageUsedBytes?: number;
        defaultSplitMethod?: UserSettingResource["notificationPrefs"]["defaultSplitMethod"];
      })
    | null;
  onCreated?: (expense: ExpenseResource) => void;
  onAdjustmentCreated?: (adjustment: ExpenseAdjustmentResource) => void;
  onUpdated?: (payload: {
    expense: ExpenseResource;
    revisionId?: string | null;
    notificationCount?: number;
  }) => void;
}) {
  const isEditMode = mode === "edit" && expense !== null;
  const isAdjustmentMode = mode === "adjustment" && expense !== null;
  const isLockedExpense = isEditMode && Boolean(expense?.isLocked);

  const [inlineCreatedGroups, setInlineCreatedGroups] = React.useState<
    Array<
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
    >
  >([]);
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false);

  const nonArchivedGroups = React.useMemo(() => {
    const byId = new Map<
      string,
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
    >();
    for (const g of groups) if (g.status !== "ARCHIVED") byId.set(g.id, g);
    for (const g of inlineCreatedGroups)
      if (g.status !== "ARCHIVED" && !byId.has(g.id)) byId.set(g.id, g);
    return Array.from(byId.values());
  }, [groups, inlineCreatedGroups]);

  const initialGroupId =
    (isEditMode || isAdjustmentMode) && expense
      ? expense.groupId
      : activeGroupId &&
          activeGroupId !== "all" &&
          nonArchivedGroups.some((g) => g.id === activeGroupId)
        ? activeGroupId
        : nonArchivedGroups.length === 1
          ? nonArchivedGroups[0].id
          : "";

  const [selectedGroupId, setSelectedGroupId] =
    React.useState<string>(initialGroupId);
  if (!selectedGroupId && initialGroupId) {
    setSelectedGroupId(initialGroupId);
  }
  const selectedGroup = React.useMemo(
    () => nonArchivedGroups.find((g) => g.id === selectedGroupId) ?? null,
    [nonArchivedGroups, selectedGroupId],
  );

  const groupData = useExpenseGroupData(open, selectedGroup);
  const groupMembers = groupData.members;
  const isLoadingMembers = groupData.isLoadingMembers;
  const isFormerMemberInSelectedGroup =
    selectedGroup?.currentUserStatus === "FORMER_MEMBER";
  const isExpenseCreationBlockedByPolicy =
    !isEditMode &&
    !isFormerMemberInSelectedGroup &&
    selectedGroup !== null &&
    !groupData.allowAnyMemberAddExpense &&
    selectedGroup.currentUserRole !== "ADMIN";

  const initialSeed = React.useMemo(
    () =>
      buildExpenseInitialSeed({
        nonArchivedGroups,
        initialGroupId,
        expense,
        isEditMode,
        isAdjustmentMode,
        currentUser,
      }),
    [
      currentUser,
      expense,
      initialGroupId,
      isAdjustmentMode,
      isEditMode,
      nonArchivedGroups,
    ],
  );

  const [amountInput, setAmountInput] = React.useState(initialSeed.amountInput);
  const [description, setDescription] = React.useState(initialSeed.description);
  const [category, setCategory] = React.useState<string>(initialSeed.category);
  const [expenseDate, setExpenseDate] = React.useState<string>(
    initialSeed.expenseDate,
  );
  const [paidBy, setPaidBy] = React.useState<string>(initialSeed.paidBy);
  const [splitMethod, setSplitMethod] = React.useState<
    ExpenseResource["splitMethod"]
  >(initialSeed.splitMethod);
  const [includedMemberIds, setIncludedMemberIds] = React.useState<string[]>(
    initialSeed.includedMemberIds,
  );
  const [percentageInputs, setPercentageInputs] = React.useState<
    Record<string, string>
  >(initialSeed.percentageInputs);
  const [exactInputs, setExactInputs] = React.useState<Record<string, string>>(
    initialSeed.exactInputs,
  );
  const [shareInputs, setShareInputs] = React.useState<Record<string, string>>(
    initialSeed.shareInputs,
  );
  const [touched, setTouched] = React.useState<Record<string, boolean>>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const hasEditedPercentagesRef = React.useRef(false);
  const [hydratedGroupKey, setHydratedGroupKey] = React.useState("");
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [hasSubmitted, setHasSubmitted] = React.useState(false);
  const [idempotencyKey, setIdempotencyKey] = React.useState<string>(() =>
    generateIdempotencyKey(),
  );

  const receipt = useExpenseReceiptState(initialSeed.existingReceiptUrl, () =>
    setServerError(null),
  );

  const baseCurrency =
    selectedGroup?.baseCurrency ?? currentUser?.displayCurrency ?? "USD";
  const [entryCurrency, setEntryCurrency] =
    React.useState<string>(baseCurrency);
  const [taxTipOpen, setTaxTipOpen] = React.useState(false);
  const [taxInput, setTaxInput] = React.useState("");
  const [taxMode, setTaxMode] = React.useState<"percent" | "amount">("percent");
  const [tipInput, setTipInput] = React.useState("");
  const [tipMode, setTipMode] = React.useState<"percent" | "amount">("percent");

  if (selectedGroup && groupMembers.length > 0) {
    const key = `${selectedGroup.id}:${groupMembers.map((m) => m.id).join(",")}`;
    if (hydratedGroupKey !== key) {
      setHydratedGroupKey(key);
      const next =
        expense && (isEditMode || isAdjustmentMode)
          ? buildInitialEditState(
              selectedGroup,
              groupMembers,
              expense,
              currentUser,
            )
          : buildInitialGroupState(selectedGroup, groupMembers, currentUser);
      setPaidBy(next.paidBy);
      setSplitMethod(next.splitMethod);
      setIncludedMemberIds(next.includedMemberIds);
      setPercentageInputs(next.percentageInputs);
      setExactInputs(next.exactInputs);
      setShareInputs(next.shareInputs);
    }
  }

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && hasSubmitted) {
      setIdempotencyKey(generateIdempotencyKey());
      setHasSubmitted(false);
    }
  }

  const effectiveEntryCurrency = isAdjustmentMode
    ? baseCurrency
    : entryCurrency;
  const isForeignEntry = effectiveEntryCurrency !== baseCurrency;
  const { rate: activeFxRate, isLoading: isLoadingFx } = useFxRate({
    fromCurrency: effectiveEntryCurrency,
    toCurrency: baseCurrency,
    enabled: open,
  });

  const parsedInputAmountCents = React.useMemo(
    () =>
      isAdjustmentMode
        ? parseSignedCurrencyInputToMinorUnits(amountInput, baseCurrency)
        : parseCurrencyInputToMinorUnits(amountInput, effectiveEntryCurrency),
    [amountInput, baseCurrency, effectiveEntryCurrency, isAdjustmentMode],
  );

  const effectiveBaseAmountCents = React.useMemo(() => {
    if (
      parsedInputAmountCents === null ||
      parsedInputAmountCents === 0 ||
      (!isAdjustmentMode && parsedInputAmountCents < 0)
    ) {
      return null;
    }
    if (!isForeignEntry) return parsedInputAmountCents;
    const converted = convertMinorUnitsToCurrency(
      parsedInputAmountCents,
      effectiveEntryCurrency,
      baseCurrency,
      { [effectiveEntryCurrency]: activeFxRate },
    );
    return converted > 0 ? converted : null;
  }, [
    activeFxRate,
    baseCurrency,
    effectiveEntryCurrency,
    isAdjustmentMode,
    isForeignEntry,
    parsedInputAmountCents,
  ]);

  const includedSet = React.useMemo(
    () => new Set(includedMemberIds),
    [includedMemberIds],
  );
  const selectedMemberIds = React.useMemo(
    () => groupMembers.filter((m) => includedSet.has(m.id)).map((m) => m.id),
    [groupMembers, includedSet],
  );

  const splitEvaluation = React.useMemo(
    () =>
      evaluateExpenseSplit({
        selectedGroup,
        groupMembers,
        selectedMemberIds,
        effectiveBaseAmountCents,
        isAdjustmentMode,
        splitMethod,
        paidBy,
        baseCurrency,
        percentageInputs,
        shareInputs,
        exactInputs,
      }),
    [
      baseCurrency,
      effectiveBaseAmountCents,
      exactInputs,
      groupMembers,
      isAdjustmentMode,
      paidBy,
      percentageInputs,
      selectedGroup,
      selectedMemberIds,
      shareInputs,
      splitMethod,
    ],
  );

  const breakdownByUser = React.useMemo(() => {
    const map = new Map<string, ExpenseSplitItemResource>();
    for (const item of splitEvaluation.breakdown) map.set(item.userId, item);
    return map;
  }, [splitEvaluation.breakdown]);

  const isReceiptRequired =
    groupData.requireReceiptOver100 &&
    effectiveBaseAmountCents !== null &&
    effectiveBaseAmountCents > RECEIPT_POLICY_THRESHOLD_CENTS;
  const trimmedDescription = description.trim();
  const isDescriptionValid =
    trimmedDescription.length > 0 && trimmedDescription.length <= 200;
  const isDateValid = isValidIsoDateInput(expenseDate);
  const isPayerValid =
    Boolean(paidBy) && groupMembers.some((m) => m.id === paidBy);
  const isAmountValid =
    effectiveBaseAmountCents !== null &&
    (isAdjustmentMode
      ? effectiveBaseAmountCents !== 0
      : effectiveBaseAmountCents > 0);
  const isReadOnly = isLockedExpense || isExpenseCreationBlockedByPolicy;

  const isFormValid =
    !isReadOnly &&
    !isLoadingMembers &&
    !isFormerMemberInSelectedGroup &&
    !(isReceiptRequired && !receipt.hasReceipt) &&
    selectedGroup !== null &&
    selectedGroup.status !== "ARCHIVED" &&
    isDescriptionValid &&
    isDateValid &&
    isPayerValid &&
    isAmountValid &&
    splitEvaluation.ok;

  const handleGroupChange = (nextGroupId: string) => {
    setHydratedGroupKey("");
    setSelectedGroupId(nextGroupId);
    const nextGroup =
      nonArchivedGroups.find((g) => g.id === nextGroupId) ?? null;
    setEntryCurrency(
      nextGroup?.baseCurrency ?? currentUser?.displayCurrency ?? "USD",
    );
    setTaxTipOpen(false);
    setTaxInput("");
    setTipInput("");
    receipt.setReceiptError(null);
    setServerError(null);
  };

  const handleSplitMethodChange = (
    nextMethod: ExpenseResource["splitMethod"],
  ) => {
    const prevMethod = splitMethod;
    setSplitMethod(nextMethod);
    if (
      prevMethod === "EQUAL" &&
      nextMethod === "PERCENTAGE" &&
      !hasEditedPercentagesRef.current &&
      selectedMemberIds.length > 0
    ) {
      const equalMap = computeEqualSharePercentages(selectedMemberIds);
      setPercentageInputs(
        Object.fromEntries(
          groupMembers.map((m) => [
            m.id,
            equalMap.has(m.id) ? String(equalMap.get(m.id)) : "0",
          ]),
        ),
      );
    }
    if (
      nextMethod === "EXACT" &&
      effectiveBaseAmountCents &&
      effectiveBaseAmountCents > 0 &&
      groupMembers.every((m) => !(exactInputs[m.id] ?? "").trim())
    ) {
      const seeded = computeSplitPreview({
        method: "EQUAL",
        amountCents: effectiveBaseAmountCents,
        paidBy,
        participants: selectedMemberIds.map((userId) => ({ userId })),
      });
      const byId = new Map(
        seeded.lines.map((item) => [item.userId, item.shareCents]),
      );
      setExactInputs(
        Object.fromEntries(
          groupMembers.map((m) => {
            const cents = byId.get(m.id);
            return [
              m.id,
              cents !== undefined
                ? formatMinorUnitsDecimal(cents, baseCurrency)
                : "",
            ];
          }),
        ),
      );
    }
  };

  const handleDistributeEvenly = () => {
    if (selectedMemberIds.length === 0) return;
    hasEditedPercentagesRef.current = false;
    const equalMap = computeEqualSharePercentages(selectedMemberIds);
    setPercentageInputs(
      Object.fromEntries(
        groupMembers.map((m) => [
          m.id,
          equalMap.has(m.id) ? String(equalMap.get(m.id)) : "0",
        ]),
      ),
    );
  };

  const handlePercentageChange = (memberId: string, val: string) => {
    hasEditedPercentagesRef.current = true;
    setPercentageInputs((prev) => ({ ...prev, [memberId]: val }));
  };

  const handleGroupCreated = (
    shellGroup: (Pick<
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
    },
  ) => {
    setInlineCreatedGroups((prev) =>
      prev.some((g) => g.id === shellGroup.id) ? prev : [...prev, shellGroup],
    );
    setHydratedGroupKey("");
    setSelectedGroupId(shellGroup.id);
    setEntryCurrency(shellGroup.baseCurrency);
    setCreateGroupOpen(false);
    setServerError(null);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("ledgersplit:group-created", { detail: shellGroup }),
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting || submittingRef.current || isLoadingMembers) return;
    setServerError(null);
    receipt.setReceiptError(null);
    setTouched({
      group: true,
      amount: true,
      description: true,
      date: true,
      receipt: true,
    });
    if (!isFormValid || !selectedGroup || effectiveBaseAmountCents === null)
      return;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const splitBreakdown: ExpenseSplitItemRequest[] =
        splitEvaluation.breakdown.map((item) => ({
          userId: item.userId,
          shareCents: item.shareCents,
          percentage:
            "percentage" in item && item.percentage != null
              ? item.percentage
              : undefined,
          shares:
            "shares" in item && item.shares != null ? item.shares : undefined,
        }));
      const outcome = await executeExpenseModalSubmit({
        isEditMode,
        isAdjustmentMode,
        expense,
        groupId: selectedGroup.id,
        paidBy,
        trimmedDescription,
        category,
        expenseDate,
        effectiveBaseAmountCents,
        baseCurrency,
        parsedInputAmountCents,
        isForeignEntry,
        effectiveEntryCurrency,
        splitMethod,
        splitBreakdown,
        attachedFile: receipt.attachedFile,
        existingReceiptUrl: receipt.existingReceiptUrl,
        cachedUpload: receipt.getCachedUpload(),
        idempotencyKey,
      });
      if (outcome.kind === "receipt-error") {
        receipt.failReceiptUpload(outcome.error);
        return;
      }
      if (outcome.kind === "server-error") {
        if (outcome.uploaded) receipt.setCachedUpload(outcome.uploaded);
        setServerError(outcome.error);
        return;
      }
      if (outcome.kind === "adjustment-saved") {
        setHasSubmitted(true);
        setIdempotencyKey(generateIdempotencyKey());
        onAdjustmentCreated?.(outcome.adjustment);
        onClose();
        return;
      }
      if (isEditMode) {
        onUpdated?.({
          expense: outcome.expense,
          revisionId: outcome.revisionId,
          notificationCount: outcome.notificationCount,
        });
      } else {
        setHasSubmitted(true);
        setIdempotencyKey(generateIdempotencyKey());
        onCreated?.(outcome.expense);
      }
      onClose();
    } catch (err) {
      console.error("[add-edit-expense-modal] Submit failed:", err);
      setServerError("Network error while saving expense. Please try again.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const { groupOptions, categoryOptions, memberOptions } = React.useMemo(
    () =>
      buildExpenseSelectOptions({
        nonArchivedGroups,
        category,
        groupMembers,
        currentUserId: currentUser?.id,
      }),
    [category, currentUser?.id, groupMembers, nonArchivedGroups],
  );

  return {
    isEditMode,
    isAdjustmentMode,
    isLockedExpense,
    isFormerMemberInSelectedGroup,
    isExpenseCreationBlockedByPolicy,
    isReadOnly,
    createGroupOpen,
    setCreateGroupOpen,
    nonArchivedGroups,
    selectedGroupId,
    selectedGroup,
    groupMembers,
    isLoadingMembers,
    amountInput,
    setAmountInput,
    description,
    setDescription,
    category,
    setCategory,
    expenseDate,
    setExpenseDate,
    paidBy,
    setPaidBy,
    splitMethod,
    setIncludedMemberIds,
    percentageInputs,
    exactInputs,
    setExactInputs,
    shareInputs,
    setShareInputs,
    existingReceiptUrl: receipt.existingReceiptUrl,
    setExistingReceiptUrl: receipt.setExistingReceiptUrl,
    attachedFile: receipt.attachedFile,
    receiptError: receipt.receiptError,
    setReceiptError: receipt.setReceiptError,
    hasReceipt: receipt.hasReceipt,
    handleSelectReceiptFile: receipt.handleSelectReceiptFile,
    handleRemoveAttachedFile: receipt.handleRemoveAttachedFile,
    handleRemoveAllReceipts: receipt.handleRemoveAllReceipts,
    touched,
    setTouched,
    serverError,
    setServerError,
    isSubmitting,
    baseCurrency,
    setEntryCurrency,
    effectiveEntryCurrency,
    isForeignEntry,
    activeFxRate,
    isLoadingFx,
    parsedInputAmountCents,
    effectiveBaseAmountCents,
    includedSet,
    selectedMemberIds,
    splitEvaluation,
    breakdownByUser,
    isReceiptRequired,
    isDateValid,
    isAmountValid,
    trimmedDescription,
    taxTipOpen,
    setTaxTipOpen,
    taxInput,
    setTaxInput,
    taxMode,
    setTaxMode,
    tipInput,
    setTipInput,
    tipMode,
    setTipMode,
    groupOptions,
    categoryOptions,
    memberOptions,
    handleGroupChange,
    handleSplitMethodChange,
    handleDistributeEvenly,
    handlePercentageChange,
    handleGroupCreated,
    handleSubmit,
  };
}
