"use client";

import * as React from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Paperclip,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  AlertBanner,
  Avatar,
  Badge,
  Button,
  Card,
  DateInput,
  Dialog,
  Input,
  SegmentedControl,
  Select,
  TabPanel,
  useModalInstanceKey,
} from "@/components/ui";
import type { SegmentedOption, SelectOption } from "@/components/ui";
import { InfoNote } from "@/components/ui/InfoNote";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import {
  ModalGuideReplayButton,
  ModalSpotlightOverlay,
} from "@/components/onboarding";
import type { ShellGroupSummary, ShellUserSummary } from "@/components/shell/types";
import { cn } from "@/utils/cn";
import {
  EXPENSE_CATEGORIES,
  computeEqualSplit,
  computeExactSplit,
  computePercentageSplit,
  computeSharesSplit,
  validateSplitBreakdown,
} from "@/lib/expenses/split-engine";
import { computeEqualSharePercentages } from "@/lib/groups/invite-utils";
import { CreateGroupModal } from "@/components/split-groups/CreateGroupModal";
import {
  SUPPORTED_CURRENCIES,
  convertMinorUnitsToCurrency,
  formatMinorUnits,
  getCurrencyMinorDigits,
  getCurrencySymbol,
  getFallbackFxRate,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";
import type { ExpenseLedgerRecord } from "@/lib/expenses/ledger";
import type {
  Database,
  ExpenseSplitMethod,
  SplitBreakdownItem,
} from "@/types/database";

export interface AddEditExpenseModalProps {
  open: boolean;
  onClose: () => void;
  mode?: "create" | "edit" | "adjustment";
  expense?: ExpenseLedgerRecord | null;
  onSwitchToAdjustment?: () => void;
  groups: ShellGroupSummary[];
  activeGroupId: string;
  currentUser: ShellUserSummary | null;
  cycle?: string;
  onReceiptStorageUsedBytesChange?: (usedBytes: number) => void;
  onCreated?: (expense: Database["public"]["Tables"]["expenses"]["Row"]) => void;
  onUpdated?: (payload: {
    expense: Database["public"]["Tables"]["expenses"]["Row"];
    revision?: Database["public"]["Tables"]["expense_revisions"]["Row"];
    notifications?: Database["public"]["Tables"]["notifications"]["Row"][];
  }) => void;
}

const SPLIT_METHOD_OPTIONS: Array<SegmentedOption<ExpenseSplitMethod>> = [
  { value: "EQUAL", label: "Equal", panelId: "expense-modal-split-panel-EQUAL" },
  { value: "PERCENTAGE", label: "Percentage", panelId: "expense-modal-split-panel-PERCENTAGE" },
  { value: "EXACT", label: "Exact", panelId: "expense-modal-split-panel-EXACT" },
  { value: "SHARES", label: "Shares", panelId: "expense-modal-split-panel-SHARES" },
];

const CATEGORY_OPTIONS: SelectOption[] = EXPENSE_CATEGORIES.map((cat) => ({
  value: cat,
  label: cat,
}));

const RECEIPT_POLICY_THRESHOLD_CENTS = 10_000;

function generateIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}-${Math.random().toString(36).slice(2, 11)}`;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isValidIsoDateInput(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function formatMinorUnitsPlain(minorUnits: number, currency: string): string {
  const digits = getCurrencyMinorDigits(currency);
  const divisor = 10 ** digits;
  return (minorUnits / divisor).toFixed(digits);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildInitialGroupState(
  group: ShellGroupSummary | null,
  currentUser: ShellUserSummary | null,
): {
  paidBy: string;
  splitMethod: ExpenseSplitMethod;
  includedMemberIds: string[];
  percentageInputs: Record<string, string>;
  exactInputs: Record<string, string>;
  shareInputs: Record<string, string>;
} {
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

  const members = group.members ?? [];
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
    (group.defaultSplitMode === "PERCENTAGE" ||
      group.defaultSplitMode === "CUSTOM" ||
      group.defaultSplitMode === "CUSTOM_RATIOS") &&
    group.status !== "NEEDS_RATIO_UPDATE" &&
    members.some((m) => typeof m.sharePercentage === "number");

  const resolvedSplitMethod: ExpenseSplitMethod =
    group.defaultSplitMode === "SHARES"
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

function buildInitialEditState(
  group: ShellGroupSummary | null,
  expense: ExpenseLedgerRecord,
  currentUser: ShellUserSummary | null,
): {
  amountInput: string;
  description: string;
  category: string;
  expenseDate: string;
  paidBy: string;
  splitMethod: ExpenseSplitMethod;
  includedMemberIds: string[];
  percentageInputs: Record<string, string>;
  exactInputs: Record<string, string>;
  shareInputs: Record<string, string>;
  existingReceiptUrl: string | null;
} {
  const baseDefaults = buildInitialGroupState(group, currentUser);
  const members = group?.members ?? [];
  const activeMemberSet = new Set(members.map((m) => m.id));
  const baseCurrency = group?.baseCurrency ?? expense.currency;

  const amountInput = formatMinorUnitsPlain(expense.amountCents, baseCurrency);

  const breakdownByUserId = new Map(
    expense.splitBreakdown.map((item) => [item.user_id, item]),
  );
  const matchingActiveIds = expense.splitBreakdown
    .map((item) => item.user_id)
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
            ? Math.round((entry.share_cents / expense.amountCents) * 10_000) /
              100
            : (equalMap.get(m.id) ?? 0);
      percentageInputs[m.id] = String(derivedPct);
      exactInputs[m.id] = formatMinorUnitsPlain(entry.share_cents, baseCurrency);
      shareInputs[m.id] = String(
        entry.shares !== undefined
          ? entry.shares
          : (m.shareUnits ?? 1),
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

export function AddEditExpenseModal(props: AddEditExpenseModalProps) {
  const isEditMode = props.mode === "edit" && Boolean(props.expense);
  const isAdjustmentMode = props.mode === "adjustment" && Boolean(props.expense);
  const activeKey =
    isEditMode && props.expense
      ? `edit-${props.expense.id}`
      : isAdjustmentMode && props.expense
        ? `adjustment-${props.expense.id}`
        : `create-${props.activeGroupId}-${String(props.currentUser?.autoIncludeInExpenses ?? true)}`;

  const modalKey = useModalInstanceKey(props.open, activeKey);
  return <AddEditExpenseModalInner key={modalKey} {...props} />;
}

function AddEditExpenseModalInner({
  open,
  onClose,
  mode = "create",
  expense = null,
  onSwitchToAdjustment,
  groups,
  activeGroupId,
  currentUser,
  onCreated,
  onUpdated,
}: AddEditExpenseModalProps) {
  const isEditMode = mode === "edit" && expense !== null;
  const isAdjustmentMode = mode === "adjustment" && expense !== null;
  const isLockedExpense = isEditMode && Boolean(expense?.isLocked);

  const formId = React.useId();
  const [guideReplayEpoch, setGuideReplayEpoch] = React.useState(0);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const uploadedReceiptRef = React.useRef<{
    file: File;
    receiptUrl: string;
  } | null>(null);

  const [inlineCreatedGroups, setInlineCreatedGroups] = React.useState<
    ShellGroupSummary[]
  >([]);
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false);

  const nonArchivedGroups = React.useMemo(() => {
    const byId = new Map<string, ShellGroupSummary>();
    for (const g of groups) {
      if (g.status !== "ARCHIVED") byId.set(g.id, g);
    }
    for (const g of inlineCreatedGroups) {
      if (g.status !== "ARCHIVED" && !byId.has(g.id)) {
        byId.set(g.id, g);
      }
    }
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

  const selectedGroup = React.useMemo(
    () => nonArchivedGroups.find((g) => g.id === selectedGroupId) ?? null,
    [nonArchivedGroups, selectedGroupId],
  );

  const isFormerMemberInSelectedGroup =
    selectedGroup?.currentUserStatus === "FORMER_MEMBER";

  const isExpenseCreationBlockedByPolicy =
    !isEditMode &&
    !isFormerMemberInSelectedGroup &&
    selectedGroup !== null &&
    selectedGroup.allowAnyMemberAddExpense === false &&
    selectedGroup.currentUserRole !== "ADMIN";

  const initialGroup = React.useMemo(
    () => nonArchivedGroups.find((g) => g.id === initialGroupId) ?? null,
    [initialGroupId, nonArchivedGroups],
  );

  const initialEditSeed = React.useMemo(() => {
    if (!expense || (!isEditMode && !isAdjustmentMode)) return null;
    const base = buildInitialEditState(initialGroup, expense, currentUser);
    if (!isAdjustmentMode) return base;

    const baseCurrency = initialGroup?.baseCurrency ?? expense.currency;
    const negatedExactInputs: Record<string, string> = {};
    for (const [uid, val] of Object.entries(base.exactInputs)) {
      if (!val) {
        negatedExactInputs[uid] = "";
      } else {
        negatedExactInputs[uid] = val.startsWith("-") ? val : `-${val}`;
      }
    }

    return {
      ...base,
      amountInput: `-${formatMinorUnitsPlain(expense.amountCents, baseCurrency)}`,
      description: `Adjustment: ${expense.description}`.slice(0, 200),
      expenseDate: getTodayIsoDate(),
      exactInputs: negatedExactInputs,
      existingReceiptUrl: null,
    };
  }, [currentUser, expense, initialGroup, isAdjustmentMode, isEditMode]);

  const initialSeed = React.useMemo(
    () => buildInitialGroupState(initialGroup, currentUser),
    [currentUser, initialGroup],
  );

  const [amountInput, setAmountInput] = React.useState(
    initialEditSeed?.amountInput ?? "",
  );
  const [description, setDescription] = React.useState(
    initialEditSeed?.description ?? "",
  );
  const [category, setCategory] = React.useState<string>(
    initialEditSeed?.category ?? EXPENSE_CATEGORIES[0],
  );
  const [expenseDate, setExpenseDate] = React.useState<string>(
    initialEditSeed?.expenseDate ?? getTodayIsoDate(),
  );
  const [paidBy, setPaidBy] = React.useState<string>(
    initialEditSeed?.paidBy ?? initialSeed.paidBy,
  );
  const [splitMethod, setSplitMethod] = React.useState<ExpenseSplitMethod>(
    initialEditSeed?.splitMethod ?? initialSeed.splitMethod,
  );
  const [includedMemberIds, setIncludedMemberIds] = React.useState<string[]>(
    initialEditSeed?.includedMemberIds ?? initialSeed.includedMemberIds,
  );
  const [percentageInputs, setPercentageInputs] = React.useState<
    Record<string, string>
  >(initialEditSeed?.percentageInputs ?? initialSeed.percentageInputs);
  const [exactInputs, setExactInputs] = React.useState<Record<string, string>>(
    initialEditSeed?.exactInputs ?? initialSeed.exactInputs,
  );
  const [shareInputs, setShareInputs] = React.useState<Record<string, string>>(
    initialEditSeed?.shareInputs ?? initialSeed.shareInputs,
  );
  const [existingReceiptUrl, setExistingReceiptUrl] = React.useState<
    string | null
  >(initialEditSeed?.existingReceiptUrl ?? null);

  const [attachedFile, setAttachedFile] = React.useState<File | null>(null);
  const [receiptError, setReceiptError] = React.useState<string | null>(null);
  const [touched, setTouched] = React.useState<Record<string, boolean>>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const idempotencyKeyRef = React.useRef<string>(generateIdempotencyKey());
  const hasSubmittedRef = React.useRef(false);
  const hasEditedPercentagesRef = React.useRef(false);

  const baseCurrency = selectedGroup?.baseCurrency ?? currentUser?.displayCurrency ?? "USD";

  const [entryCurrency, setEntryCurrency] = React.useState<string>(baseCurrency);
  const [fxRatesByPair, setFxRatesByPair] = React.useState<
    Record<string, number>
  >({});
  const inFlightFxPairsRef = React.useRef<Set<string>>(new Set());
  const [taxTipOpen, setTaxTipOpen] = React.useState(false);
  const [taxInput, setTaxInput] = React.useState("");
  const [taxMode, setTaxMode] = React.useState<"percent" | "amount">("percent");
  const [tipInput, setTipInput] = React.useState("");
  const [tipMode, setTipMode] = React.useState<"percent" | "amount">("percent");

  React.useEffect(() => {
    if (open && hasSubmittedRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
      hasSubmittedRef.current = false;
    }
  }, [open]);

  const applyGroupDefaults = React.useCallback(
    (group: ShellGroupSummary | null) => {
      const next = buildInitialGroupState(group, currentUser);
      setPaidBy(next.paidBy);
      setSplitMethod(next.splitMethod);
      setIncludedMemberIds(next.includedMemberIds);
      setPercentageInputs(next.percentageInputs);
      setExactInputs(next.exactInputs);
      setShareInputs(next.shareInputs);
      hasEditedPercentagesRef.current = false;
    },
    [currentUser],
  );

  const resetAllState = React.useCallback(
    (targetGroupId: string) => {
      const targetGroup =
        nonArchivedGroups.find((g) => g.id === targetGroupId) ?? null;
      setSelectedGroupId(targetGroupId);
      setAmountInput("");
      setDescription("");
      setCategory(EXPENSE_CATEGORIES[0]);
      setExpenseDate(getTodayIsoDate());
      setAttachedFile(null);
      uploadedReceiptRef.current = null;
      setReceiptError(null);
      setTouched({});
      setServerError(null);
      setIsSubmitting(false);
      setEntryCurrency(
        targetGroup?.baseCurrency ?? currentUser?.displayCurrency ?? "USD",
      );
      setTaxTipOpen(false);
      setTaxInput("");
      setTipInput("");
      idempotencyKeyRef.current = generateIdempotencyKey();
      hasSubmittedRef.current = false;
      applyGroupDefaults(targetGroup);
    },
    [applyGroupDefaults, currentUser?.displayCurrency, nonArchivedGroups],
  );

  const handleGroupChange = (nextGroupId: string) => {
    setSelectedGroupId(nextGroupId);
    const nextGroup =
      nonArchivedGroups.find((g) => g.id === nextGroupId) ?? null;
    applyGroupDefaults(nextGroup);
    setEntryCurrency(
      nextGroup?.baseCurrency ?? currentUser?.displayCurrency ?? "USD",
    );
    setTaxTipOpen(false);
    setTaxInput("");
    setTipInput("");
    setReceiptError(null);
    setServerError(null);
  };

  const effectiveEntryCurrency = isAdjustmentMode ? baseCurrency : entryCurrency;
  const isForeignEntry = effectiveEntryCurrency !== baseCurrency;
  const fxPairKey = `${effectiveEntryCurrency}->${baseCurrency}`;

  React.useEffect(() => {
    if (!open || !isForeignEntry || typeof fetch !== "function") return;
    if (fxRatesByPair[fxPairKey] !== undefined) return;
    if (inFlightFxPairsRef.current.has(fxPairKey)) return;

    let cancelled = false;
    inFlightFxPairsRef.current.add(fxPairKey);

    void fetch(
      `/api/fx?from=${encodeURIComponent(effectiveEntryCurrency)}&to=${encodeURIComponent(baseCurrency)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { rate?: number } | null) => {
        if (cancelled) return;
        const rate =
          typeof data?.rate === "number" &&
          Number.isFinite(data.rate) &&
          data.rate > 0
            ? data.rate
            : getFallbackFxRate(effectiveEntryCurrency, baseCurrency);
        setFxRatesByPair((prev) => ({
          ...prev,
          [fxPairKey]: rate,
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setFxRatesByPair((prev) => ({
          ...prev,
          [fxPairKey]: getFallbackFxRate(effectiveEntryCurrency, baseCurrency),
        }));
      })
      .finally(() => {
        inFlightFxPairsRef.current.delete(fxPairKey);
      });

    return () => {
      cancelled = true;
    };
  }, [baseCurrency, effectiveEntryCurrency, fxPairKey, fxRatesByPair, isForeignEntry, open]);

  const isLoadingFx =
    open &&
    isForeignEntry &&
    typeof fetch === "function" &&
    fxRatesByPair[fxPairKey] === undefined;
  const activeFxRate =
    fxRatesByPair[fxPairKey] ??
    getFallbackFxRate(effectiveEntryCurrency, baseCurrency);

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
    if (!isForeignEntry) {
      return parsedInputAmountCents;
    }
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

  const groupMembers = React.useMemo(
    () => selectedGroup?.members ?? [],
    [selectedGroup],
  );

  const includedSet = React.useMemo(
    () => new Set(includedMemberIds),
    [includedMemberIds],
  );

  const selectedMemberIds = React.useMemo(
    () => groupMembers.filter((m) => includedSet.has(m.id)).map((m) => m.id),
    [groupMembers, includedSet],
  );

  // Live split calculation (strictly integer minor units)
  const splitEvaluation = React.useMemo((): {
    ok: boolean;
    breakdown: SplitBreakdownItem[];
    assignedCents: number;
    totalBps: number;
    totalShares: number;
    errorMessage: string | null;
  } => {
    const activeIds = groupMembers.map((m) => m.id);
    if (!selectedGroup || activeIds.length === 0) {
      return {
        ok: false,
        breakdown: [],
        assignedCents: 0,
        totalBps: 0,
        totalShares: 0,
        errorMessage: "Select a split group with active members.",
      };
    }

    if (selectedMemberIds.length === 0) {
      return {
        ok: false,
        breakdown: [],
        assignedCents: 0,
        totalBps: 0,
        totalShares: 0,
        errorMessage: "Select at least one member to split this expense.",
      };
    }

    const totalCents = effectiveBaseAmountCents ?? 0;
    const hasValidNonZeroTotal = isAdjustmentMode ? totalCents !== 0 : totalCents > 0;

    if (splitMethod === "EQUAL") {
      const breakdown = hasValidNonZeroTotal
        ? computeEqualSplit({
            amountCents: totalCents,
            paidBy,
            participantIds: selectedMemberIds,
          })
        : selectedMemberIds.map((id) => ({
            user_id: id,
            share_cents: 0,
            percentage: 0,
          }));

      if (!hasValidNonZeroTotal) {
        return {
          ok: false,
          breakdown,
          assignedCents: 0,
          totalBps: 0,
          totalShares: 0,
          errorMessage: isAdjustmentMode
            ? "Enter a non-zero adjustment amount."
            : "Enter an expense amount greater than zero.",
        };
      }

      const check = validateSplitBreakdown({
        amountCents: totalCents,
        splitMethod: "EQUAL",
        splitBreakdown: breakdown,
        activeMemberIds: activeIds,
        allowNegative: isAdjustmentMode,
      });

      return {
        ok: check.ok,
        breakdown: check.ok ? check.breakdown : breakdown,
        assignedCents: breakdown.reduce((s, i) => s + i.share_cents, 0),
        totalBps: 10_000,
        totalShares: selectedMemberIds.length,
        errorMessage: check.ok ? null : check.message,
      };
    }

    if (splitMethod === "PERCENTAGE") {
      const participants: Array<{ userId: string; percentage: number }> = [];
      let totalBps = 0;
      let hasInvalidPct = false;

      for (const id of selectedMemberIds) {
        const raw = (percentageInputs[id] ?? "").trim();
        const num = raw === "" ? 0 : Number(raw);
        if (!Number.isFinite(num) || num < 0 || num > 100) {
          hasInvalidPct = true;
          participants.push({ userId: id, percentage: 0 });
        } else {
          const bps = Math.round(num * 100);
          totalBps += bps;
          participants.push({ userId: id, percentage: bps / 100 });
        }
      }

      if (!hasValidNonZeroTotal) {
        return {
          ok: false,
          breakdown: participants.map((p) => ({
            user_id: p.userId,
            share_cents: 0,
            percentage: p.percentage,
          })),
          assignedCents: 0,
          totalBps,
          totalShares: 0,
          errorMessage: isAdjustmentMode
            ? "Enter a non-zero adjustment amount."
            : "Enter an expense amount greater than zero.",
        };
      }

      if (hasInvalidPct) {
        return {
          ok: false,
          breakdown: participants.map((p) => ({
            user_id: p.userId,
            share_cents: 0,
            percentage: p.percentage,
          })),
          assignedCents: 0,
          totalBps,
          totalShares: 0,
          errorMessage: "Each percentage must be between 0% and 100%.",
        };
      }

      const result = computePercentageSplit({
        amountCents: totalCents,
        paidBy,
        participants,
        allowNegative: isAdjustmentMode,
      });

      if (!result.ok) {
        const previewBreakdown: SplitBreakdownItem[] = participants.map((p) => {
          const bps = Math.round(p.percentage * 100);
          const floored = Number(
            (BigInt(totalCents) * BigInt(bps)) / BigInt(10_000),
          );
          return {
            user_id: p.userId,
            share_cents: floored,
            percentage: p.percentage,
          };
        });
        return {
          ok: false,
          breakdown: previewBreakdown,
          assignedCents: previewBreakdown.reduce((s, i) => s + i.share_cents, 0),
          totalBps,
          totalShares: 0,
          errorMessage: result.message,
        };
      }

      return {
        ok: true,
        breakdown: result.breakdown,
        assignedCents: result.breakdown.reduce((s, i) => s + i.share_cents, 0),
        totalBps,
        totalShares: 0,
        errorMessage: null,
      };
    }

    if (splitMethod === "SHARES") {
      const participants: Array<{ userId: string; shares: number }> = [];
      let totalShares = 0;
      let hasInvalidShares = false;

      for (const id of selectedMemberIds) {
        const raw = (shareInputs[id] ?? "").trim();
        const num = raw === "" ? 0 : Number(raw);
        if (!Number.isFinite(num) || num < 0) {
          hasInvalidShares = true;
          participants.push({ userId: id, shares: 0 });
        } else {
          const clean = Math.round(num * 10_000) / 10_000;
          totalShares += clean;
          participants.push({ userId: id, shares: clean });
        }
      }

      totalShares = Math.round(totalShares * 10_000) / 10_000;

      if (!hasValidNonZeroTotal) {
        return {
          ok: false,
          breakdown: participants.map((p) => ({
            user_id: p.userId,
            share_cents: 0,
            shares: p.shares,
            percentage:
              totalShares > 0
                ? Math.round((p.shares / totalShares) * 10_000) / 100
                : 0,
          })),
          assignedCents: 0,
          totalBps: totalShares > 0 ? 10_000 : 0,
          totalShares,
          errorMessage: isAdjustmentMode
            ? "Enter a non-zero adjustment amount."
            : "Enter an expense amount greater than zero.",
        };
      }

      if (hasInvalidShares) {
        return {
          ok: false,
          breakdown: participants.map((p) => ({
            user_id: p.userId,
            share_cents: 0,
            shares: p.shares,
            percentage: 0,
          })),
          assignedCents: 0,
          totalBps: 0,
          totalShares,
          errorMessage: "Share weights must be non-negative numbers.",
        };
      }

      const sharesResult = computeSharesSplit({
        amountCents: totalCents,
        paidBy,
        participants,
        allowNegative: isAdjustmentMode,
      });

      if (!sharesResult.ok) {
        return {
          ok: false,
          breakdown: participants.map((p) => ({
            user_id: p.userId,
            share_cents: 0,
            shares: p.shares,
            percentage: 0,
          })),
          assignedCents: 0,
          totalBps: 0,
          totalShares,
          errorMessage: sharesResult.message,
        };
      }

      return {
        ok: true,
        breakdown: sharesResult.breakdown,
        assignedCents: sharesResult.breakdown.reduce((s, i) => s + i.share_cents, 0),
        totalBps: 10_000,
        totalShares,
        errorMessage: null,
      };
    }

    // EXACT mode
    const exactParticipants: Array<{ userId: string; shareCents: number }> = [];
    let hasInvalidExact = false;
    let sumCents = 0;

    for (const id of selectedMemberIds) {
      const raw = (exactInputs[id] ?? "").trim();
      const parsed =
        raw === ""
          ? 0
          : isAdjustmentMode
            ? parseSignedCurrencyInputToMinorUnits(raw, baseCurrency)
            : parseCurrencyInputToMinorUnits(raw, baseCurrency);
      const invalidSign =
        parsed === null || (totalCents < 0 ? parsed > 0 : parsed < 0);
      if (invalidSign) {
        hasInvalidExact = true;
        exactParticipants.push({ userId: id, shareCents: 0 });
      } else {
        sumCents += parsed;
        exactParticipants.push({ userId: id, shareCents: parsed });
      }
    }

    if (!hasValidNonZeroTotal) {
      return {
        ok: false,
        breakdown: exactParticipants.map((p) => ({
          user_id: p.userId,
          share_cents: p.shareCents,
        })),
        assignedCents: sumCents,
        totalBps: 0,
        totalShares: 0,
        errorMessage: isAdjustmentMode
          ? "Enter a non-zero adjustment amount."
          : "Enter an expense amount greater than zero.",
      };
    }

    if (hasInvalidExact) {
      return {
        ok: false,
        breakdown: exactParticipants.map((p) => ({
          user_id: p.userId,
          share_cents: p.shareCents,
        })),
        assignedCents: sumCents,
        totalBps: 0,
        totalShares: 0,
        errorMessage:
          totalCents < 0
            ? "Enter valid zero or negative currency amounts."
            : "Enter valid non-negative currency amounts.",
      };
    }

    const exactResult = computeExactSplit({
      amountCents: totalCents,
      participants: exactParticipants,
      allowNegative: isAdjustmentMode,
    });

    if (!exactResult.ok) {
      return {
        ok: false,
        breakdown: exactParticipants.map((p) => ({
          user_id: p.userId,
          share_cents: p.shareCents,
        })),
        assignedCents: sumCents,
        totalBps: 0,
        totalShares: 0,
        errorMessage: exactResult.message,
      };
    }

    return {
      ok: true,
      breakdown: exactResult.breakdown,
      assignedCents: sumCents,
      totalBps: 10_000,
      totalShares: 0,
      errorMessage: null,
    };
  }, [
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
  ]);

  const breakdownByUser = React.useMemo(() => {
    const map = new Map<string, SplitBreakdownItem>();
    for (const item of splitEvaluation.breakdown) {
      map.set(item.user_id, item);
    }
    return map;
  }, [splitEvaluation.breakdown]);

  const handleToggleMember = (memberId: string) => {
    setIncludedMemberIds((prev) => {
      if (prev.includes(memberId)) {
        return prev.filter((id) => id !== memberId);
      }
      return [...prev, memberId];
    });
  };

  const handleDistributePercentagesEvenly = () => {
    const ids = selectedMemberIds;
    if (ids.length === 0) return;
    hasEditedPercentagesRef.current = false;
    const equalMap = computeEqualSharePercentages(ids);
    setPercentageInputs((prev) => {
      const next = { ...prev };
      for (const member of groupMembers) {
        next[member.id] = equalMap.has(member.id)
          ? String(equalMap.get(member.id))
          : "0";
      }
      return next;
    });
  };

  const handleSplitMethodChange = (nextMethod: ExpenseSplitMethod) => {
    const prevMethod = splitMethod;
    setSplitMethod(nextMethod);
    if (
      prevMethod === "EQUAL" &&
      nextMethod === "PERCENTAGE" &&
      !hasEditedPercentagesRef.current &&
      selectedMemberIds.length > 0
    ) {
      const equalMap = computeEqualSharePercentages(selectedMemberIds);
      setPercentageInputs((prev) => {
        const next = { ...prev };
        for (const member of groupMembers) {
          next[member.id] = equalMap.has(member.id)
            ? String(equalMap.get(member.id))
            : "0";
        }
        return next;
      });
    }
    if (
      nextMethod === "EXACT" &&
      effectiveBaseAmountCents &&
      effectiveBaseAmountCents > 0
    ) {
      const allBlank = groupMembers.every(
        (m) => !(exactInputs[m.id] ?? "").trim(),
      );
      if (allBlank) {
        const seeded = computeEqualSplit({
          amountCents: effectiveBaseAmountCents,
          paidBy,
          participantIds: selectedMemberIds,
        });
        const byId = new Map(
          seeded.map((item) => [item.user_id, item.share_cents]),
        );
        setExactInputs(
          Object.fromEntries(
            groupMembers.map((m) => {
              const cents = byId.get(m.id);
              return [
                m.id,
                cents !== undefined
                  ? formatMinorUnitsPlain(cents, baseCurrency)
                  : "",
              ];
            }),
          ),
        );
      }
    }
  };

  const handleAttachReceiptClick = () => {
    fileInputRef.current?.click();
  };

  const handleReceiptFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;

    setReceiptError(null);
    setServerError(null);
    uploadedReceiptRef.current = null;
    setAttachedFile(file);
  };

  const isReceiptRequired =
    Boolean(selectedGroup?.requireReceiptOver100) &&
    effectiveBaseAmountCents !== null &&
    effectiveBaseAmountCents > RECEIPT_POLICY_THRESHOLD_CENTS;
  const hasReceipt = Boolean(attachedFile || existingReceiptUrl);
  const isMissingRequiredReceipt = isReceiptRequired && !hasReceipt;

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

  const isFormValid =
    !isLockedExpense &&
    !isFormerMemberInSelectedGroup &&
    !isExpenseCreationBlockedByPolicy &&
    !isMissingRequiredReceipt &&
    selectedGroup !== null &&
    selectedGroup.status !== "ARCHIVED" &&
    isDescriptionValid &&
    isDateValid &&
    isPayerValid &&
    isAmountValid &&
    splitEvaluation.ok;

  const shouldIgnoreBlurForGuide = (e: React.FocusEvent<HTMLElement>) => {
    if (
      e.relatedTarget instanceof Element &&
      e.relatedTarget.closest(
        '[data-testid^="modal-inline-guide"], [data-testid^="modal-spotlight-overlay"], [role="region"]',
      )
    ) {
      return true;
    }
    if (
      typeof document !== "undefined" &&
      document.querySelector(
        '[data-testid="modal-inline-guide-add-expense"], [data-testid="modal-inline-guide"]',
      ) !== null
    ) {
      return true;
    }
    return false;
  };

  const handleClose = () => {
    if (isSubmitting) return;
    if (!isEditMode) {
      resetAllState(initialGroupId);
    }
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting || submittingRef.current) return;

    setServerError(null);
    setReceiptError(null);
    setTouched({
      group: true,
      amount: true,
      description: true,
      date: true,
      receipt: true,
    });

    if (!isFormValid || !selectedGroup || effectiveBaseAmountCents === null) {
      if (typeof document !== "undefined") {
        let targetId: string | null = null;
        if (!isDescriptionValid) {
          targetId = "expense-modal-description-input";
        } else if (!isAmountValid) {
          targetId = "expense-modal-amount-input";
        } else if (!isDateValid) {
          targetId = "expense-modal-date-input";
        } else if (!selectedGroup || selectedGroup.status === "ARCHIVED") {
          targetId = "expense-modal-group-select";
        } else if (isMissingRequiredReceipt) {
          targetId = "expense-modal-upload-required-receipt-btn";
        } else if (!splitEvaluation.ok) {
          if (selectedMemberIds.length === 0 && groupMembers.length > 0) {
            targetId = `expense-modal-member-include-${groupMembers[0].id}`;
          } else if (splitMethod === "PERCENTAGE" && selectedMemberIds.length > 0) {
            targetId = `expense-modal-member-pct-${selectedMemberIds[0]}`;
          } else if (splitMethod === "EXACT" && selectedMemberIds.length > 0) {
            targetId = `expense-modal-member-exact-${selectedMemberIds[0]}`;
          } else if (splitMethod === "SHARES" && selectedMemberIds.length > 0) {
            targetId = `expense-modal-member-shares-${selectedMemberIds[0]}`;
          } else if (groupMembers.length > 0) {
            targetId = `expense-modal-member-include-${groupMembers[0].id}`;
          }
        }
        if (targetId) {
          document.getElementById(targetId)?.focus();
        }
      }
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      let receiptUrl: string | null = existingReceiptUrl;
      if (attachedFile) {
        if (uploadedReceiptRef.current?.file === attachedFile) {
          receiptUrl = uploadedReceiptRef.current.receiptUrl;
        } else {
          const formData = new FormData();
          formData.append("file", attachedFile);
          formData.append("groupId", selectedGroup.id);

          let uploadOk = false;
          let uploadPayload: {
            ok?: boolean;
            code?: string;
            receiptUrl?: string;
            error?: string;
          } | null = null;

          try {
            const uploadRes = await fetch("/api/receipts", {
              method: "POST",
              body: formData,
            });
            uploadOk = uploadRes.ok;
            uploadPayload = (await uploadRes.json().catch(() => null)) as {
              ok?: boolean;
              code?: string;
              receiptUrl?: string;
              error?: string;
            } | null;
          } catch {
            uploadOk = false;
          }

          if (uploadOk && uploadPayload?.receiptUrl) {
            receiptUrl = uploadPayload.receiptUrl;
            uploadedReceiptRef.current = {
              file: attachedFile,
              receiptUrl,
            };
          } else {
            uploadedReceiptRef.current = null;
            setAttachedFile(null);
            setReceiptError(
              uploadPayload?.error ||
                "Unable to upload receipt file. Please try again.",
            );
            return;
          }
        }
      }

      const endpoint =
        isEditMode && expense
          ? `/api/groups/${encodeURIComponent(selectedGroup.id)}/expenses/${encodeURIComponent(expense.id)}`
          : `/api/groups/${encodeURIComponent(selectedGroup.id)}/expenses`;

      const resolvedExpenseDate =
        isEditMode &&
        expense &&
        expense.expenseDate.slice(0, 10) === expenseDate
          ? expense.expenseDate
          : `${expenseDate}T12:00:00.000Z`;

      const requestHeaders: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (!isEditMode) {
        requestHeaders["Idempotency-Key"] = idempotencyKeyRef.current;
      }

      const response = await fetch(endpoint, {
        method: isEditMode ? "PATCH" : "POST",
        headers: requestHeaders,
        body: JSON.stringify({
          paid_by: paidBy,
          description:
            isForeignEntry && parsedInputAmountCents && parsedInputAmountCents > 0
              ? `${trimmedDescription} (Paid ${formatMinorUnits(parsedInputAmountCents, effectiveEntryCurrency)})`.slice(0, 200)
              : trimmedDescription,
          category,
          amount_cents: effectiveBaseAmountCents,
          expense_date: resolvedExpenseDate,
          split_method: splitMethod,
          split_breakdown: splitEvaluation.breakdown,
          receipt_url: receiptUrl,
          ...(isAdjustmentMode && expense
            ? { adjustment_for_expense_id: expense.id }
            : {}),
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        error?: string;
        expense?: Database["public"]["Tables"]["expenses"]["Row"];
        revision?: Database["public"]["Tables"]["expense_revisions"]["Row"];
        notifications?: Database["public"]["Tables"]["notifications"]["Row"][];
      };

      if (!response.ok || !payload.expense) {
        setServerError(
          payload.error || "Unable to save expense. Please try again.",
        );
        return;
      }

      if (isEditMode) {
        onUpdated?.({
          expense: payload.expense,
          revision: payload.revision,
          notifications: payload.notifications,
        });
      } else {
        hasSubmittedRef.current = true;
        idempotencyKeyRef.current = generateIdempotencyKey();
        onCreated?.(payload.expense);
        resetAllState(initialGroupId);
      }
      onClose();
    } catch {
      setServerError("Network error while saving expense. Please try again.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const groupOptions = React.useMemo<SelectOption[]>(
    () =>
      nonArchivedGroups.map((g) => ({
        value: g.id,
        label: g.name,
        description: `${g.baseCurrency} · ${g.members.length} ${g.members.length === 1 ? "member" : "members"}`,
      })),
    [nonArchivedGroups],
  );

  const categoryOptions = React.useMemo<SelectOption[]>(() => {
    if (!category || CATEGORY_OPTIONS.some((opt) => opt.value === category)) {
      return CATEGORY_OPTIONS;
    }
    return [{ value: category, label: category }, ...CATEGORY_OPTIONS];
  }, [category]);

  const memberOptions = React.useMemo<SelectOption[]>(
    () =>
      groupMembers.map((m) => ({
        value: m.id,
        label: m.id === currentUser?.id ? `${m.name} (You)` : m.name,
      })),
    [currentUser?.id, groupMembers],
  );

  const baseCurrencySymbol = getCurrencySymbol(baseCurrency);

  const amountError = React.useMemo(() => {
    if (!touched.amount) return undefined;
    if (
      parsedInputAmountCents !== null &&
      (isAdjustmentMode ? parsedInputAmountCents !== 0 : parsedInputAmountCents > 0)
    ) {
      return undefined;
    }
    const digits = getCurrencyMinorDigits(effectiveEntryCurrency);
    const trimmed = amountInput.trim();
    if (digits === 0 && trimmed.includes(".")) {
      return `${effectiveEntryCurrency} does not use decimal places. Enter a whole number.`;
    }
    if (digits > 0 && /^\d+\.\d+$/.test(trimmed)) {
      const frac = trimmed.split(".")[1] ?? "";
      if (frac.length > digits) {
        return `Use up to ${digits} decimal places for ${effectiveEntryCurrency}.`;
      }
    }
    return isAdjustmentMode
      ? "Enter a non-zero adjustment amount (e.g. -25.00)."
      : "Enter an amount greater than 0.";
  }, [
    amountInput,
    effectiveEntryCurrency,
    isAdjustmentMode,
    parsedInputAmountCents,
    touched.amount,
  ]);

  const descriptionError =
    trimmedDescription.length > 200
      ? "Merchant or description must be 200 characters or fewer."
      : touched.description && trimmedDescription.length === 0
        ? "Please enter a merchant or description."
        : undefined;
  const dateError =
    touched.date && !isDateValid ? "Enter a valid YYYY-MM-DD date." : undefined;

  const saveBaseLabel = isAdjustmentMode
    ? "Save Adjustment"
    : isEditMode
      ? "Save Changes"
      : "Add Expense";
  const saveLabel = saveBaseLabel;

  const remainingCents =
    effectiveBaseAmountCents !== null
      ? effectiveBaseAmountCents - splitEvaluation.assignedCents
      : 0;

  const distributionSummary = React.useMemo(() => {
    if (selectedMemberIds.length === 0) return "No members selected";
    if (splitMethod === "EQUAL") {
      const pct = (100 / selectedMemberIds.length).toFixed(1);
      return `${selectedMemberIds.length}-Way Equal (${pct}%)`;
    }
    if (splitMethod === "PERCENTAGE") {
      return `${(splitEvaluation.totalBps / 100).toFixed(2)}% of 100%`;
    }
    if (splitMethod === "SHARES") {
      return `${splitEvaluation.totalShares} Total ${splitEvaluation.totalShares === 1 ? "Share" : "Shares"}`;
    }
    return `${formatMinorUnits(splitEvaluation.assignedCents, baseCurrency)} Assigned`;
  }, [
    baseCurrency,
    selectedMemberIds.length,
    splitEvaluation.assignedCents,
    splitEvaluation.totalBps,
    splitEvaluation.totalShares,
    splitMethod,
  ]);

  return (
    <>
    <Dialog
      open={open}
      onClose={handleClose}
      title={
        isAdjustmentMode
          ? "Log Offsetting Adjustment"
          : isEditMode
            ? "Edit Expense"
            : "Add Expense"
      }
      description={
        isAdjustmentMode && expense
          ? `Creating an offsetting adjustment for "${expense.description}" (${formatMinorUnits(expense.amountCents, expense.currency)})`
          : isEditMode
            ? selectedGroup
              ? `Editing expense in ${selectedGroup.name} · keeps an edit history`
              : "Editing shared expense"
            : "Log a shared expense and split it with group members."
      }
      size="md"
      closeOnBackdropClick={!isSubmitting}
      closeOnEscape={!isSubmitting}
      headerActions={
        <ModalGuideReplayButton onClick={() => setGuideReplayEpoch((n) => n + 1)} />
      }
      overlay={
        <ModalSpotlightOverlay
          scope="add-expense"
          open={open}
          replayEpoch={guideReplayEpoch}
        />
      }
      footer={
        <div className="flex w-full flex-col gap-3">
          <input
            id="expense-modal-receipt-file-input"
            ref={fileInputRef}
            type="file"
            accept="image/*,application/pdf"
            aria-label="Upload receipt file"
            tabIndex={-1}
            className="sr-only"
            onChange={handleReceiptFileChange}
          />
          {receiptError && (
            <AlertBanner
              tone="error"
              title="Receipt upload failed"
              description={receiptError}
              onDismiss={() => setReceiptError(null)}
            />
          )}
          <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            {!isReceiptRequired && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  id="expense-modal-attach-receipt-btn"
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={
                    isSubmitting ||
                    isLockedExpense ||
                    isExpenseCreationBlockedByPolicy ||
                    isFormerMemberInSelectedGroup
                  }
                  leftIcon={<Paperclip className="h-4 w-4" aria-hidden="true" />}
                  onClick={handleAttachReceiptClick}
                >
                  Attach Receipt
                </Button>
                {attachedFile && (
                  <span className="inline-flex max-w-48 items-center gap-1.5 rounded-pill border border-hairline bg-canvas-parchment py-0.5 pr-1 pl-2.5 text-label-sm font-medium text-ink">
                    <span className="truncate">{attachedFile.name}</span>
                    <span className="shrink-0 text-ink-muted-48 tabular-nums">
                      ({formatFileSize(attachedFile.size)})
                    </span>
                    <Button
                      id="expense-modal-remove-attached-receipt-btn"
                      type="button"
                      variant="icon-circle"
                      size="sm"
                      aria-label="Remove attached receipt"
                      onClick={() => {
                        uploadedReceiptRef.current = null;
                        setAttachedFile(null);
                      }}
                      className="h-8 w-8 border-transparent bg-transparent text-ink-muted-48 hover:bg-canvas hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </span>
                )}
                {!attachedFile && existingReceiptUrl && (
                  <span className="inline-flex max-w-48 items-center gap-1.5 rounded-pill border border-hairline bg-canvas-parchment py-0.5 pr-1 pl-2.5 text-label-sm font-medium text-ink">
                    <span className="truncate">Existing receipt</span>
                    <Button
                      id="expense-modal-remove-existing-receipt-btn"
                      type="button"
                      variant="icon-circle"
                      size="sm"
                      aria-label="Remove existing receipt"
                      onClick={() => setExistingReceiptUrl(null)}
                      className="h-8 w-8 border-transparent bg-transparent text-ink-muted-48 hover:bg-canvas hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </span>
                )}
              </div>
            )}

            <div className="flex w-full flex-col-reverse gap-2 sm:ml-auto sm:w-auto sm:flex-row sm:items-center sm:gap-2.5">
              <Button
                id="expense-modal-cancel-btn"
                type="button"
                variant="secondary"
                size="md"
                disabled={isSubmitting}
                onClick={handleClose}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                id="expense-modal-submit-btn"
                type="submit"
                form={formId}
                variant="primary"
                size="md"
                loading={isSubmitting}
                disabled={
                  isSubmitting ||
                  isLockedExpense ||
                  isFormerMemberInSelectedGroup ||
                  isExpenseCreationBlockedByPolicy
                }
                className="w-full sm:w-auto"
              >
                {saveLabel}
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-4 tabular-nums"
      >
        {isLockedExpense && (
          <AlertBanner
            tone="warning"
            title="Expense is locked"
            description="This expense is covered by a closed billing cycle or pairwise settlement watermark and cannot be edited."
            action={
              onSwitchToAdjustment ? (
                <Button
                  id="expense-modal-log-adjustment-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onSwitchToAdjustment}
                >
                  Log Adjustment
                </Button>
              ) : undefined
            }
          />
        )}

        {isAdjustmentMode && expense && (
          <AlertBanner
            tone="info"
            title="Offsetting Adjustment Mode"
            description={`This entry is linked to locked expense "${expense.description}" (${formatMinorUnits(expense.amountCents, expense.currency)}). Enter a negative amount to reverse or reduce it, or a positive amount to add a correction.`}
          />
        )}

        {isFormerMemberInSelectedGroup && (
          <AlertBanner
            tone="warning"
            title="Former members cannot log expenses"
            description="You have FORMER_MEMBER status in this group and are excluded from new splits. You can still record settlements on the Expenses page."
          />
        )}

        {isExpenseCreationBlockedByPolicy && (
          <AlertBanner
            tone="warning"
            title="Only group admins can add expenses"
            description="This group's policy restricts adding new expenses to Group Owners/Admins. Ask an admin to log this expense or update Split Rules."
          />
        )}

        {serverError && (
          <AlertBanner
            tone="error"
            title="Could not save expense"
            description={serverError}
          />
        )}

        {nonArchivedGroups.length === 0 && (
          <AlertBanner
            tone="warning"
            title="No active split groups"
            description="Create a group right here to start splitting this expense."
            action={
              <Button
                id="expense-modal-create-group-btn"
                type="button"
                size="sm"
                variant="primary"
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => setCreateGroupOpen(true)}
              >
                Create a group first
              </Button>
            }
          />
        )}

        {selectedGroup?.status === "NEEDS_RATIO_UPDATE" && (
          <AlertBanner
            tone="warning"
            title="Custom ratios need admin review"
            description="A newly joined member has a 0% default ratio. Equal, Exact, Shares, or percentages summing to 100.00% can still be logged."
          />
        )}

        {isEditMode && (
          <InfoNote tone="info" className="mb-3">
            Saving changes recalculates member balances and records a revision in the group&apos;s Audit Log.
          </InfoNote>
        )}

        {/* 1-4. Basics Section */}
        <div data-modal-tour="basics" className="flex flex-col gap-4">
        {/* 1. Merchant / Description */}
        <Input
          id="expense-modal-description-input"
          label="Merchant / Description"
          name="description"
          required
          autoFocus
          data-autofocus="true"
          placeholder="e.g., Whole Foods Market"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            setServerError(null);
            if (hasSubmittedRef.current) {
              idempotencyKeyRef.current = generateIdempotencyKey();
              hasSubmittedRef.current = false;
            }
          }}
          onBlur={(e) => {
            if (shouldIgnoreBlurForGuide(e)) return;
            setTouched((prev) => ({ ...prev, description: true }));
          }}
          error={descriptionError}
          disabled={isLockedExpense || isExpenseCreationBlockedByPolicy}
        />

        {/* 2. Amount, Currency & Date */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  id="expense-modal-amount-input"
                  label="Amount"
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  required
                  prefix={getCurrencySymbol(effectiveEntryCurrency)}
                  suffix={isAdjustmentMode ? baseCurrency : undefined}
                  placeholder={
                    getCurrencyMinorDigits(effectiveEntryCurrency) === 0
                      ? "0"
                      : "0.00"
                  }
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setServerError(null);
                    if (hasSubmittedRef.current) {
                      idempotencyKeyRef.current = generateIdempotencyKey();
                      hasSubmittedRef.current = false;
                    }
                  }}
                  onBlur={(e) => {
                    if (shouldIgnoreBlurForGuide(e)) return;
                    setTouched((prev) => ({ ...prev, amount: true }));
                  }}
                  error={amountError}
                  disabled={isLockedExpense || isExpenseCreationBlockedByPolicy}
                  className="font-semibold tabular-nums"
                />
              </div>
              {!isAdjustmentMode && (
                <div className="w-24 shrink-0">
                  <Select
                    id="expense-modal-currency-select"
                    label="Currency"
                    aria-label="Paid currency"
                    options={SUPPORTED_CURRENCIES.map((c) => ({
                      value: c.code,
                      label: c.code,
                      description: c.label,
                    }))}
                    value={effectiveEntryCurrency}
                    onChange={(nextCode) => {
                      setEntryCurrency(nextCode);
                      setServerError(null);
                    }}
                    disabled={
                      isLockedExpense ||
                      isExpenseCreationBlockedByPolicy ||
                      !selectedGroup
                    }
                    className="h-11 px-2.5 text-xs font-semibold"
                  />
                </div>
              )}
            </div>

            <DateInput
              id="expense-modal-date-input"
              label="Date"
              name="expense_date"
              required
              value={expenseDate}
              onChange={setExpenseDate}
              onBlur={() => setTouched((prev) => ({ ...prev, date: true }))}
              error={dateError}
              disabled={isLockedExpense || isExpenseCreationBlockedByPolicy}
            />
          </div>

          {isForeignEntry && (
            <div
              data-testid="expense-modal-fx-preview"
              className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-hairline bg-surface-container-low px-3 py-2 text-xs"
            >
              <span className="text-outline">
                Converted to group currency ({baseCurrency}):{" "}
                <span className="font-semibold text-on-surface tabular-nums">
                  {effectiveBaseAmountCents !== null
                    ? formatMinorUnits(effectiveBaseAmountCents, baseCurrency)
                    : formatMinorUnits(0, baseCurrency)}
                </span>
              </span>
              <span className="font-mono text-label-sm text-outline tabular-nums">
                {isLoadingFx
                  ? "Fetching rate..."
                  : `1 ${effectiveEntryCurrency} = ${activeFxRate} ${baseCurrency}`}
              </span>
            </div>
          )}
        </div>

        {/* 3. Split Group & Category */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Select
            id="expense-modal-group-select"
            label="Split Group"
            aria-label="Split Group"
            placeholder="Select a split group..."
            options={groupOptions}
            value={selectedGroupId}
            onChange={handleGroupChange}
            disabled={
              isEditMode || isAdjustmentMode || nonArchivedGroups.length === 0
            }
            error={
              touched.group && !selectedGroup
                ? "Select a split group."
                : undefined
            }
          />

          <Select
            id="expense-modal-category-select"
            label="Category"
            aria-label="Category"
            options={categoryOptions}
            value={category}
            onChange={setCategory}
            disabled={isLockedExpense || isExpenseCreationBlockedByPolicy}
          />
        </div>

        {/* 4. Paid By */}
        <Select
          id="expense-modal-paid-by-select"
          label="Paid By"
          aria-label="Paid By"
          options={memberOptions}
          value={paidBy}
          onChange={setPaidBy}
          disabled={
            memberOptions.length === 0 ||
            isLockedExpense ||
            isExpenseCreationBlockedByPolicy
          }
        />
        </div>

        {/* 5. Conditional Receipt Upload when Group.require_receipt_over_100 is active and amount > $100 */}
        {isReceiptRequired && (
          <Card
            variant="sub-card"
            padding="sm"
            data-testid="required-receipt-section"
            className={cn(
              "flex flex-col gap-2.5 border",
              hasReceipt
                ? "border-emerald-200 bg-emerald-50/40"
                : "border-amber-300 bg-amber-50/60",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-ink">
                  Receipt Required (Over {formatMinorUnits(RECEIPT_POLICY_THRESHOLD_CENTS, baseCurrency)})
                </span>
                <Badge tone={hasReceipt ? "success" : "warning"} size="sm">
                  {hasReceipt ? "Attached" : "Required"}
                </Badge>
              </div>
              <Button
                id="expense-modal-upload-required-receipt-btn"
                type="button"
                variant="secondary"
                size="sm"
                disabled={
                  isSubmitting ||
                  isLockedExpense ||
                  isExpenseCreationBlockedByPolicy
                }
                aria-invalid={touched.receipt && !hasReceipt ? true : undefined}
                aria-describedby={!hasReceipt ? "expense-modal-required-receipt-error" : undefined}
                leftIcon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={handleAttachReceiptClick}
              >
                {hasReceipt ? "Replace Receipt" : "Upload Receipt"}
              </Button>
            </div>

            {!hasReceipt ? (
              <p
                id="expense-modal-required-receipt-error"
                role={touched.receipt ? "alert" : undefined}
                className="text-xs text-amber-900"
              >
                This group requires a receipt attachment for expenses over{" "}
                {formatMinorUnits(RECEIPT_POLICY_THRESHOLD_CENTS, baseCurrency)}.
              </p>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-pill border border-hairline bg-canvas px-3.5 py-1.5 text-xs">
                <span className="truncate font-medium text-ink tabular-nums">
                  {attachedFile
                    ? `${attachedFile.name} (${formatFileSize(attachedFile.size)})`
                    : "Existing receipt attached"}
                </span>
                <Button
                  id="expense-modal-remove-required-receipt-btn"
                  type="button"
                  variant="icon-circle"
                  size="sm"
                  aria-label="Remove required receipt"
                  onClick={() => {
                    uploadedReceiptRef.current = null;
                    setAttachedFile(null);
                    setExistingReceiptUrl(null);
                  }}
                  className="h-8 w-8 border-transparent bg-transparent text-ink-muted-48 hover:bg-surface-pearl hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            )}
          </Card>
        )}

        {/* 6. Split Method SegmentedControl */}
        <div data-modal-tour="split-method" className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <span className="text-xs font-semibold text-on-surface-variant">
                Split Method
              </span>
              <InfoTooltip
                label="About Split Methods"
                content="Choose Equal, Percentage, Exact amounts, or Shares. Any leftover pennies are assigned automatically using deterministic rounding."
              />
            </span>
            <span className="text-label-sm font-semibold text-primary tabular-nums">
              {distributionSummary}
            </span>
          </div>
          <SegmentedControl
            id="expense-modal-split-method"
            idPrefix="expense-modal-split-method"
            ariaLabel="Split Method"
            variant="split-method"
            fullWidth
            options={SPLIT_METHOD_OPTIONS.map((opt) => ({
              ...opt,
              disabled: isLockedExpense || isExpenseCreationBlockedByPolicy,
            }))}
            value={splitMethod}
            onChange={handleSplitMethodChange}
          />
        </div>

        {/* 7. Split Distribution Sub-Card */}
        <div data-modal-tour="allocation">
        <TabPanel
          id={`expense-modal-split-panel-${splitMethod}`}
          tabId={`expense-modal-split-method-tab-${splitMethod}`}
          active
        >
        <Card variant="sub-card" padding="sm" className="flex flex-col gap-3">
          {groupMembers.length === 0 ? (
            <p className="py-2 text-center text-body-sm text-ink-muted-48">
              {selectedGroup
                ? "No active members in this group."
                : "Choose a split group above to configure member shares."}
            </p>
          ) : splitMethod === "EQUAL" ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  {selectedMemberIds.length} of {groupMembers.length} members included
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {groupMembers.map((member) => {
                  const isIncluded = includedSet.has(member.id);
                  const isPayer = member.id === paidBy;
                  const item = breakdownByUser.get(member.id);
                  const shareCents = isIncluded ? (item?.share_cents ?? 0) : 0;
                  const sharePct = isIncluded ? (item?.percentage ?? 0) : 0;
                  const isToggleDisabled =
                    isLockedExpense || isExpenseCreationBlockedByPolicy;

                  return (
                    <label
                      key={member.id}
                      data-testid={`split-member-row-${member.id}`}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-pill border py-1.5 pr-3 pl-2.5 text-xs font-medium motion-transition-interactive motion-press select-none focus-within:outline-2 focus-within:outline-primary-focus focus-within:outline-offset-2",
                        isToggleDisabled ? "cursor-not-allowed" : "cursor-pointer",
                        isIncluded
                          ? "motion-pill-pop border-primary/50 bg-primary/5 text-on-surface shadow-2xs ring-1 ring-primary/20"
                          : "border-hairline bg-surface-container-low/60 text-outline opacity-65",
                      )}
                    >
                      <input
                        id={`expense-modal-member-include-${member.id}`}
                        type="checkbox"
                        checked={isIncluded}
                        disabled={isToggleDisabled}
                        onChange={() => handleToggleMember(member.id)}
                        aria-label={`Include ${member.name} in split`}
                        aria-invalid={selectedMemberIds.length === 0 ? true : undefined}
                        aria-describedby={selectedGroup ? "split-balance-bar" : undefined}
                        className="h-4 w-4 shrink-0 cursor-pointer rounded-sm border border-hairline accent-primary focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed"
                      />
                      <Avatar name={member.name} size="sm" className="h-6 w-6 text-label-sm" />
                      <span className={cn("max-w-35 truncate", !isIncluded && "line-through")}>
                        {member.name}
                        {member.id === currentUser?.id && (
                          <span className="font-normal text-outline"> (You)</span>
                        )}
                      </span>
                      {isPayer && (
                        <Badge tone="info" size="sm" className="shrink-0">
                          Payer
                        </Badge>
                      )}
                      <Badge
                        tone={isIncluded ? "success" : "neutral"}
                        size="sm"
                        className="shrink-0"
                      >
                        {isIncluded ? "Included" : "Excluded"}
                      </Badge>
                      <span
                        data-testid={`split-share-${member.id}`}
                        className="text-label-sm font-semibold text-on-surface tabular-nums"
                      >
                        {formatMinorUnits(shareCents, baseCurrency)}{" "}
                        <span className="font-normal text-outline">
                          ({sharePct}%)
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Custom Allocation · {selectedMemberIds.length} of {groupMembers.length} members included
                </span>
                {splitMethod === "PERCENTAGE" && selectedMemberIds.length > 0 && (
                  <Button
                    id="expense-modal-distribute-evenly-btn"
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isLockedExpense || isExpenseCreationBlockedByPolicy}
                    onClick={handleDistributePercentagesEvenly}
                    className="h-6 px-2.5 text-label-sm font-semibold text-primary"
                  >
                    Distribute evenly
                  </Button>
                )}
                {splitMethod === "EXACT" &&
                  selectedMemberIds.length > 0 &&
                  !isAdjustmentMode && (
                    <Button
                      id="expense-modal-tax-tip-toggle-btn"
                      type="button"
                      variant={taxTipOpen ? "primary" : "secondary"}
                      size="sm"
                      disabled={isLockedExpense || isExpenseCreationBlockedByPolicy}
                      leftIcon={<Calculator className="h-3 w-3" aria-hidden="true" />}
                      onClick={() => setTaxTipOpen((prev) => !prev)}
                      className="h-6 px-2.5 text-label-sm font-semibold"
                    >
                      Tax &amp; tip helper
                    </Button>
                  )}
              </div>

              {splitMethod === "EXACT" &&
                taxTipOpen &&
                selectedMemberIds.length > 0 &&
                !isAdjustmentMode && (
                  <div
                    data-testid="expense-modal-tax-tip-helper"
                    className="flex flex-col gap-2.5 rounded-panel border border-hairline bg-canvas p-3"
                  >
                    <p className="text-label-sm text-outline">
                      Enter each person&apos;s pre-tax dish below, then add shared tax and tip to distribute proportionally.
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="flex items-center gap-1.5">
                        <div className="min-w-0 flex-1">
                          <Input
                            id="expense-modal-tax-input"
                            label="Tax"
                            type="text"
                            inputMode="decimal"
                            placeholder={taxMode === "percent" ? "e.g. 10" : "0.00"}
                            value={taxInput}
                            onChange={(e) => setTaxInput(e.target.value)}
                            className="h-9 text-xs tabular-nums"
                          />
                        </div>
                        <Button
                          id="expense-modal-tax-mode-btn"
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setTaxMode((m) => (m === "percent" ? "amount" : "percent"))
                          }
                          className="mt-5 h-9 w-10 shrink-0 px-0 text-xs font-semibold"
                        >
                          {taxMode === "percent" ? "%" : baseCurrencySymbol}
                        </Button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <div className="min-w-0 flex-1">
                          <Input
                            id="expense-modal-tip-input"
                            label="Tip / Service"
                            type="text"
                            inputMode="decimal"
                            placeholder={tipMode === "percent" ? "e.g. 15" : "0.00"}
                            value={tipInput}
                            onChange={(e) => setTipInput(e.target.value)}
                            className="h-9 text-xs tabular-nums"
                          />
                        </div>
                        <Button
                          id="expense-modal-tip-mode-btn"
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setTipMode((m) => (m === "percent" ? "amount" : "percent"))
                          }
                          className="mt-5 h-9 w-10 shrink-0 px-0 text-xs font-semibold"
                        >
                          {tipMode === "percent" ? "%" : baseCurrencySymbol}
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <Button
                        id="expense-modal-apply-tax-tip-btn"
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          const dishById = new Map<string, number>();
                          let subtotalCents = 0;
                          for (const id of selectedMemberIds) {
                            const parsed = parseCurrencyInputToMinorUnits(
                              exactInputs[id] ?? "",
                              baseCurrency,
                            );
                            const dishCents = parsed !== null && parsed > 0 ? parsed : 0;
                            dishById.set(id, dishCents);
                            subtotalCents += dishCents;
                          }
                          if (subtotalCents <= 0) {
                            setServerError(
                              "Enter each member's dish amount first before applying tax & tip.",
                            );
                            return;
                          }

                          const validateExtra = (
                            raw: string,
                            modeVal: "percent" | "amount",
                            label: string,
                          ):
                            | { ok: true; cents: number }
                            | { ok: false; error: string } => {
                            const trimmed = raw.trim();
                            if (!trimmed) return { ok: true, cents: 0 };
                            if (modeVal === "percent") {
                              const pct = Number(trimmed);
                              if (!Number.isFinite(pct) || pct < 0 || pct > 1000) {
                                return {
                                  ok: false,
                                  error: `${label} percentage must be a valid number between 0% and 1000%.`,
                                };
                              }
                              const cents = Math.round((subtotalCents * pct) / 100);
                              if (!Number.isSafeInteger(cents) || cents < 0) {
                                return {
                                  ok: false,
                                  error: `${label} amount exceeds safe currency limits.`,
                                };
                              }
                              return { ok: true, cents };
                            }
                            const cents = parseCurrencyInputToMinorUnits(
                              trimmed,
                              baseCurrency,
                            );
                            if (
                              cents === null ||
                              !Number.isSafeInteger(cents) ||
                              cents < 0
                            ) {
                              return {
                                ok: false,
                                error: `${label} amount must be a valid non-negative number.`,
                              };
                            }
                            return { ok: true, cents };
                          };

                          const taxResult = validateExtra(taxInput, taxMode, "Tax");
                          if (!taxResult.ok) {
                            setServerError(taxResult.error);
                            return;
                          }
                          const tipResult = validateExtra(tipInput, tipMode, "Tip");
                          if (!tipResult.ok) {
                            setServerError(tipResult.error);
                            return;
                          }

                          const extrasCents = taxResult.cents + tipResult.cents;
                          const newTotalCents = subtotalCents + extrasCents;
                          if (
                            !Number.isSafeInteger(extrasCents) ||
                            !Number.isSafeInteger(newTotalCents) ||
                            newTotalCents <= 0
                          ) {
                            setServerError(
                              "Calculated total with tax & tip exceeds safe currency limits.",
                            );
                            return;
                          }

                          // Distribute extras proportionally with exact largest-remainder cent allocation
                          const allocations = selectedMemberIds.map((id, idx) => {
                            const dish = dishById.get(id) ?? 0;
                            const exactExtra = (extrasCents * dish) / subtotalCents;
                            const floorExtra = Math.floor(exactExtra);
                            return {
                              id,
                              idx,
                              dish,
                              floorExtra,
                              rem: exactExtra - floorExtra,
                            };
                          });
                          let leftover =
                            extrasCents -
                            allocations.reduce((s, a) => s + a.floorExtra, 0);
                          const sorted = [...allocations].sort(
                            (a, b) => b.rem - a.rem || a.idx - b.idx,
                          );
                          for (const item of sorted) {
                            if (leftover <= 0) break;
                            item.floorExtra += 1;
                            leftover -= 1;
                          }

                          const nextExact: Record<string, string> = { ...exactInputs };
                          for (const item of allocations) {
                            nextExact[item.id] = formatMinorUnitsPlain(
                              item.dish + item.floorExtra,
                              baseCurrency,
                            );
                          }
                          setExactInputs(nextExact);
                          setEntryCurrency(baseCurrency);
                          setAmountInput(
                            formatMinorUnitsPlain(newTotalCents, baseCurrency),
                          );
                          setServerError(null);
                          setTaxTipOpen(false);
                        }}
                      >
                        Apply to Exact Split
                      </Button>
                    </div>
                  </div>
                )}

              <div className="divide-y divide-divider-soft overflow-hidden rounded-panel border border-hairline bg-canvas">
                {groupMembers.map((member) => {
                  const isIncluded = includedSet.has(member.id);
                  const isPayer = member.id === paidBy;
                  const item = breakdownByUser.get(member.id);
                  const shareCents = isIncluded ? (item?.share_cents ?? 0) : 0;
                  const sharePct = isIncluded ? (item?.percentage ?? 0) : 0;
                  const isFieldDisabled =
                    !isIncluded ||
                    isLockedExpense ||
                    isExpenseCreationBlockedByPolicy;
                  const isAllocationInvalid =
                    isAmountValid && !splitEvaluation.ok && isIncluded;

                  return (
                    <div
                      key={member.id}
                      data-testid={`split-member-row-${member.id}`}
                      className={cn(
                        "flex items-center justify-between gap-3 border-l-2 px-3 py-2.5 transition-colors",
                        isIncluded
                          ? "border-l-primary bg-primary/5"
                          : "border-l-transparent bg-surface-container-low/60 opacity-65",
                      )}
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md focus-within:outline-2 focus-within:outline-primary-focus focus-within:outline-offset-2">
                        <input
                          id={`expense-modal-member-include-${member.id}`}
                          type="checkbox"
                          checked={isIncluded}
                          disabled={
                            isLockedExpense || isExpenseCreationBlockedByPolicy
                          }
                          onChange={() => handleToggleMember(member.id)}
                          aria-label={`Include ${member.name} in split`}
                          aria-invalid={selectedMemberIds.length === 0 ? true : undefined}
                          aria-describedby={selectedGroup ? "split-balance-bar" : undefined}
                          className="h-4 w-4 shrink-0 cursor-pointer rounded-sm border border-hairline accent-primary focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed"
                        />
                        <Avatar name={member.name} size="sm" className="h-7 w-7 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "truncate text-xs font-semibold text-on-surface",
                                !isIncluded && "line-through",
                              )}
                            >
                              {member.name}
                              {member.id === currentUser?.id && (
                                <span className="font-normal text-outline"> (You)</span>
                              )}
                            </span>
                            {isPayer && (
                              <Badge tone="info" size="sm" className="shrink-0">
                                Payer
                              </Badge>
                            )}
                            <Badge
                              tone={isIncluded ? "success" : "neutral"}
                              size="sm"
                              className="shrink-0"
                            >
                              {isIncluded ? "Included" : "Excluded"}
                            </Badge>
                          </span>
                          <span
                            data-testid={`split-share-${member.id}`}
                            className="mt-0.5 block text-label-sm font-medium text-outline tabular-nums"
                          >
                            {formatMinorUnits(shareCents, baseCurrency)} ({sharePct}%)
                          </span>
                        </span>
                      </label>

                      <div className="shrink-0">
                        {splitMethod === "PERCENTAGE" && (
                          <div className="flex h-8 w-24 items-center rounded-pill border border-hairline bg-surface-container-low px-2.5 focus-within:border-primary-focus focus-within:bg-canvas">
                            <input
                              id={`expense-modal-member-pct-${member.id}`}
                              aria-label={`${member.name} percentage`}
                              aria-invalid={isAllocationInvalid ? true : undefined}
                              aria-describedby={selectedGroup ? "split-balance-bar" : undefined}
                              type="text"
                              inputMode="decimal"
                              disabled={isFieldDisabled}
                              value={
                                isIncluded
                                  ? (percentageInputs[member.id] ?? "0")
                                  : "0"
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                hasEditedPercentagesRef.current = true;
                                setPercentageInputs((prev) => ({
                                  ...prev,
                                  [member.id]: val,
                                }));
                              }}
                              className="w-full min-w-0 bg-transparent text-right text-xs font-semibold text-on-surface tabular-nums focus:outline-none disabled:cursor-not-allowed"
                            />
                            <span className="ml-1 text-label-sm text-outline">%</span>
                          </div>
                        )}

                        {splitMethod === "EXACT" && (
                          <div className="flex h-8 w-28 items-center rounded-pill border border-hairline bg-surface-container-low px-2.5 focus-within:border-primary-focus focus-within:bg-canvas">
                            <span className="mr-1 text-label-sm text-outline">
                              {baseCurrencySymbol}
                            </span>
                            <input
                              id={`expense-modal-member-exact-${member.id}`}
                              aria-label={`${member.name} exact amount`}
                              aria-invalid={isAllocationInvalid ? true : undefined}
                              aria-describedby={selectedGroup ? "split-balance-bar" : undefined}
                              type="text"
                              inputMode="decimal"
                              placeholder={
                                getCurrencyMinorDigits(baseCurrency) === 0
                                  ? "0"
                                  : "0.00"
                              }
                              disabled={isFieldDisabled}
                              value={
                                isIncluded ? (exactInputs[member.id] ?? "") : ""
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                setExactInputs((prev) => ({
                                  ...prev,
                                  [member.id]: val,
                                }));
                              }}
                              className="w-full min-w-0 bg-transparent text-right text-xs font-semibold text-on-surface tabular-nums focus:outline-none disabled:cursor-not-allowed"
                            />
                          </div>
                        )}

                        {splitMethod === "SHARES" && (
                          <div className="inline-flex h-9 items-center rounded-pill border border-hairline bg-surface-container-low p-0.5 focus-within:border-primary-focus focus-within:bg-canvas">
                            <Button
                              id={`expense-modal-member-shares-dec-${member.id}`}
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Decrease ${member.name} shares`}
                              disabled={isFieldDisabled}
                              onClick={() => {
                                const current = Number(shareInputs[member.id] ?? "1") || 0;
                                const next = Math.max(0, current - 1);
                                setShareInputs((prev) => ({
                                  ...prev,
                                  [member.id]: String(next),
                                }));
                              }}
                              className="h-8 w-8 rounded-full bg-canvas p-0 text-xs font-bold text-on-surface hover:bg-surface-container-high disabled:opacity-40"
                            >
                              −
                            </Button>
                            <input
                              id={`expense-modal-member-shares-${member.id}`}
                              aria-label={`${member.name} shares`}
                              aria-invalid={isAllocationInvalid ? true : undefined}
                              aria-describedby={selectedGroup ? "split-balance-bar" : undefined}
                              type="text"
                              inputMode="decimal"
                              disabled={isFieldDisabled}
                              value={
                                isIncluded
                                  ? (shareInputs[member.id] ?? "1")
                                  : "0"
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                setShareInputs((prev) => ({
                                  ...prev,
                                  [member.id]: val,
                                }));
                              }}
                              className="w-9 bg-transparent text-center text-xs font-semibold text-on-surface tabular-nums focus:outline-none disabled:cursor-not-allowed"
                            />
                            <Button
                              id={`expense-modal-member-shares-inc-${member.id}`}
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Increase ${member.name} shares`}
                              disabled={isFieldDisabled}
                              onClick={() => {
                                const current = Number(shareInputs[member.id] ?? "1") || 0;
                                const next = current + 1;
                                setShareInputs((prev) => ({
                                  ...prev,
                                  [member.id]: String(next),
                                }));
                              }}
                              className="h-8 w-8 rounded-full bg-canvas p-0 text-xs font-bold text-on-surface hover:bg-surface-container-high disabled:opacity-40"
                            >
                              +
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Live Allocation Balance Bar */}
          {selectedGroup && (() => {
            const isZeroMembers = selectedMemberIds.length === 0;
            const isSplitError = isZeroMembers || (isAmountValid && !splitEvaluation.ok);
            return (
              <div
                id="split-balance-bar"
                role={isSplitError ? "alert" : "status"}
                aria-live={isSplitError ? undefined : "polite"}
                data-testid="split-balance-bar"
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 rounded-pill border px-3.5 py-2 text-xs font-medium",
                  splitEvaluation.ok && isAmountValid
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : isSplitError
                      ? "border-red-200 bg-red-50 text-danger"
                      : "border-hairline bg-canvas text-outline",
                )}
              >
                <span className="inline-flex items-center gap-1.5">
                  {splitEvaluation.ok && isAmountValid ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  ) : isSplitError ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                  ) : (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-outline/60" aria-hidden="true" />
                  )}
                  <span>
                    {isZeroMembers
                      ? (splitEvaluation.errorMessage ?? "Select at least one member to split this expense.")
                      : !isAmountValid
                        ? "Enter an amount above to calculate splits"
                        : splitEvaluation.ok
                          ? "Fully Balanced"
                          : splitEvaluation.errorMessage}
                  </span>
                </span>
                {isAmountValid && !isZeroMembers && (
                  <span className="font-semibold tabular-nums">
                    {splitMethod === "PERCENTAGE"
                      ? `${(splitEvaluation.totalBps / 100).toFixed(2)}% of 100.00%`
                      : splitMethod === "EXACT" && remainingCents < 0
                        ? `Over by ${formatMinorUnits(Math.abs(remainingCents), baseCurrency)}`
                        : splitMethod === "EXACT" && remainingCents > 0
                          ? `Remaining: ${formatMinorUnits(remainingCents, baseCurrency)}`
                        : `${formatMinorUnits(
                            splitEvaluation.ok
                              ? (effectiveBaseAmountCents ?? 0)
                              : splitEvaluation.assignedCents,
                            baseCurrency,
                          )} / ${formatMinorUnits(effectiveBaseAmountCents ?? 0, baseCurrency)}`}
                  </span>
                )}
              </div>
            );
          })()}
        </Card>
        </TabPanel>
        </div>

      </form>
    </Dialog>

    <CreateGroupModal
      open={createGroupOpen}
      mode="create"
      currentUserName={currentUser?.fullName ?? "You"}
      currentUserEmail={currentUser?.email ?? ""}
      defaultCurrency={currentUser?.displayCurrency ?? "USD"}
      onClose={() => setCreateGroupOpen(false)}
      onCreated={({ shellGroup }) => {
        setInlineCreatedGroups((prev) =>
          prev.some((g) => g.id === shellGroup.id) ? prev : [...prev, shellGroup],
        );
        setSelectedGroupId(shellGroup.id);
        applyGroupDefaults(shellGroup);
        setEntryCurrency(shellGroup.baseCurrency);
        setCreateGroupOpen(false);
        setServerError(null);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("ledgersplit:group-created", { detail: shellGroup }),
          );
        }
      }}
    />
    </>
  );
}
