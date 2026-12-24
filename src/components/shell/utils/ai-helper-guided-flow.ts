import type {
  HelperActionProposalResource,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import {
  formatHelperMinorUnits,
  isValidHelperIsoDate,
  makeHelperExplanation,
  matchHelperFlowOption,
  parseHelperMinorUnits,
} from "@/utils/ai-helper-shared";
import type {
  EditFlowAction,
  GuidedFlowAction,
  GuidedFlowOption,
  GuidedFlowPromptMeta,
  GuidedFlowSession,
  GuidedFlowStepResult,
  GuidedInputKind,
} from "@/utils/ai-helper-ui-types";
import { hydrateEditFlow } from "./ai-helper-edit-flow";

export type {
  GuidedFlowAction,
  GuidedFlowOption,
  GuidedFlowPromptMeta,
  GuidedFlowSession,
  GuidedFlowStepResult,
  GuidedInputKind,
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_CURRENCY_RE = /^[A-Za-z]{3}$/;
const INTEGER_STRING_RE = /^[+-]?\d+$/;
const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "IDR"]);

const EXPENSE_CATEGORY_OPTIONS: readonly GuidedFlowOption[] = [
  { label: "Groceries", value: "Groceries" },
  { label: "Housing & Utilities", value: "Housing & Utilities" },
  { label: "Dining & Social", value: "Dining & Social" },
  { label: "Travel & Fuel", value: "Travel & Fuel" },
  { label: "Supplies & Misc", value: "Supplies & Misc" },
  { label: "Entertainment", value: "Entertainment" },
  { label: "General", value: "General" },
];

const CURRENCY_OPTIONS: readonly GuidedFlowOption[] = [
  { label: "USD", value: "USD" },
  { label: "IDR", value: "IDR" },
  { label: "EUR", value: "EUR" },
  { label: "GBP", value: "GBP" },
  { label: "SGD", value: "SGD" },
];

const GROUP_CATEGORY_OPTIONS: readonly GuidedFlowOption[] = [
  { label: "Home", value: "HOME" },
  { label: "Trip", value: "TRIP" },
  { label: "Dining", value: "DINING" },
  { label: "Utilities", value: "UTILITIES" },
  { label: "Other", value: "OTHER" },
];

const SPLIT_MODE_OPTIONS: readonly GuidedFlowOption[] = [
  { label: "Equal", value: "EQUAL" },
  { label: "Custom", value: "CUSTOM" },
];

const HANDLE_PROVIDER_OPTIONS: readonly GuidedFlowOption[] = [
  { label: "Venmo", value: "VENMO" },
  { label: "Zelle", value: "ZELLE" },
  { label: "Cash App", value: "CASH_APP" },
  { label: "PayPal", value: "PAYPAL" },
  { label: "Wise", value: "WISE" },
  { label: "Revolut", value: "REVOLUT" },
  { label: "Bank Transfer", value: "BANK_TRANSFER" },
];

const USER_SETTING_OPTIONS: readonly GuidedFlowOption[] = [
  { label: "Auto-include in expenses", value: "autoIncludeInExpenses" },
  { label: "SMS nudges", value: "smsNudgesOptIn" },
  { label: "Monthly summary digest", value: "monthlySummaryDigest" },
  { label: "Auto settlement reminders", value: "autoSettlementReminders" },
];

const FLOW_TITLE: Readonly<Record<GuidedFlowAction, string>> = {
  CREATE_EXPENSE: "Add shared expense",
  CREATE_EXPENSE_ADJUSTMENT: "Add expense adjustment",
  CREATE_GROUP: "Create split group",
  ADD_SETTLEMENT_HANDLE: "Add settlement handle",
  UPDATE_USER_SETTINGS: "Update user settings",
  CONFIRM_SETTLEMENT: "Confirm settlement",
  EDIT_EXPENSE: "Edit expense",
  EDIT_GROUP: "Edit split group",
  EDIT_SETTLEMENT_HANDLE: "Edit settlement handle",
};

const VALIDATOR_ACTION_TYPE: Partial<Record<GuidedFlowAction, string>> = {
  CREATE_EXPENSE: "CREATE_EXPENSE",
  CREATE_EXPENSE_ADJUSTMENT: "ADD_EXPENSE_ADJUSTMENT",
  CREATE_GROUP: "CREATE_GROUP",
  ADD_SETTLEMENT_HANDLE: "ADD_SETTLEMENT_HANDLE",
  UPDATE_USER_SETTINGS: "UPDATE_USER_SETTINGS",
  CONFIRM_SETTLEMENT: "CONFIRM_SETTLEMENT",
};

const PROPOSAL_TO_FLOW_ACTION: Readonly<Record<string, GuidedFlowAction>> = {
  CREATE_EXPENSE: "CREATE_EXPENSE",
  ADD_EXPENSE_ADJUSTMENT: "CREATE_EXPENSE_ADJUSTMENT",
  CREATE_GROUP: "CREATE_GROUP",
  ADD_SETTLEMENT_HANDLE: "ADD_SETTLEMENT_HANDLE",
  UPDATE_USER_SETTINGS: "UPDATE_USER_SETTINGS",
  CONFIRM_SETTLEMENT: "CONFIRM_SETTLEMENT",
  UPDATE_EXPENSE: "EDIT_EXPENSE",
  UPDATE_GROUP: "EDIT_GROUP",
  UPDATE_SETTLEMENT_HANDLE: "EDIT_SETTLEMENT_HANDLE",
};

function isEditFlowAction(action: GuidedFlowAction): action is EditFlowAction {
  return (
    action === "EDIT_EXPENSE" ||
    action === "EDIT_GROUP" ||
    action === "EDIT_SETTLEMENT_HANDLE"
  );
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseStrictMinorUnits(
  raw: string,
  currency: string | null,
  allowSigned: boolean,
): number | null {
  return parseHelperMinorUnits(raw, currency, { allowSigned });
}

function formatMinorUnitsAsInput(
  minor: number,
  currency: string | null,
): string {
  const isZeroDec = currency
    ? ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())
    : false;
  if (isZeroDec) return String(minor);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}

function parseBooleanInput(raw: string): boolean | null {
  const trimmed = raw.trim();
  if (/^(true|yes|on|enable|enabled)$/i.test(trimmed)) return true;
  if (/^(false|no|off|disable|disabled)$/i.test(trimmed)) return false;
  return null;
}

function buildExpenseOptions(
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowOption[] {
  return (snapshot.expenses ?? []).slice(0, 8).map((exp) => ({
    label: `${exp.description} (${formatHelperMinorUnits(exp.amountCents, snapshot.currency)})`,
    value: exp.id,
  }));
}

function buildPendingSettlementOptions(
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowOption[] {
  return (snapshot.settlements ?? [])
    .filter((s) => s.status === "PENDING_CONFIRMATION")
    .slice(0, 8)
    .map((s) => ({
      label: `${formatHelperMinorUnits(s.amountCents, snapshot.currency)} (${s.id.slice(0, 8)})`,
      value: s.id,
    }));
}

function stepPrompt(
  action: GuidedFlowAction,
  stepIndex: number,
  snapshot: HelperPageSnapshotRequest,
  values?: Record<string, string>,
): { meta: GuidedFlowPromptMeta; message: string } {
  const flowTitle = FLOW_TITLE[action];
  const make = (
    totalSteps: number,
    fieldLabel: string,
    inputKind: GuidedInputKind,
    message: string,
    extra?: Partial<
      Pick<
        GuidedFlowPromptMeta,
        | "options"
        | "placeholder"
        | "min"
        | "max"
        | "step"
        | "switchLabel"
        | "defaultValue"
      >
    >,
  ) => ({
    meta: {
      action,
      flowTitle,
      stepIndex,
      totalSteps,
      fieldLabel,
      inputKind,
      ...extra,
    },
    message,
  });

  if (action === "CREATE_EXPENSE") {
    if (stepIndex === -1) {
      const groupOptions = (snapshot.groups ?? [])
        .filter((g) => g.status !== "ARCHIVED")
        .map((g) => ({ label: g.name, value: g.id }));
      return make(
        5,
        "Split group",
        "select",
        "Which split group should this expense belong to?",
        {
          options: groupOptions,
          placeholder: "Select a split group",
          ...(values?.groupId ? { defaultValue: values.groupId } : {}),
        },
      );
    }
    if (stepIndex === 0) {
      return make(
        4,
        "Merchant or description",
        "text",
        "What is the merchant or description for this expense?",
        {
          placeholder: "Trader Joe's groceries",
          ...(values?.description ? { defaultValue: values.description } : {}),
        },
      );
    }
    if (stepIndex === 1) {
      const minorNum =
        values?.amountCents && INTEGER_STRING_RE.test(values.amountCents)
          ? Number(values.amountCents)
          : NaN;
      return make(
        4,
        "Amount",
        "amount",
        `Enter the total amount in ${snapshot.currency ?? "USD"}.`,
        {
          placeholder: "42.50",
          step: "0.01",
          min: 0.01,
          ...(Number.isSafeInteger(minorNum) && minorNum > 0
            ? {
                defaultValue: formatMinorUnitsAsInput(
                  minorNum,
                  snapshot.currency,
                ),
              }
            : {}),
        },
      );
    }
    if (stepIndex === 2) {
      return make(
        4,
        "Category",
        "select",
        "Choose a category for this expense.",
        {
          options: [...EXPENSE_CATEGORY_OPTIONS],
          placeholder: "Select a category",
          ...(values?.category ? { defaultValue: values.category } : {}),
        },
      );
    }
    return make(
      4,
      "Expense date",
      "date",
      "Choose the date for this expense.",
      {
        defaultValue: values?.expenseDate ?? todayIso(),
      },
    );
  }
  if (action === "CREATE_EXPENSE_ADJUSTMENT") {
    if (stepIndex === 0) {
      return make(
        3,
        "Target expense",
        "select",
        "Which expense should be adjusted?",
        {
          options: buildExpenseOptions(snapshot),
          placeholder: "Select an expense",
          ...(values?.expenseId ? { defaultValue: values.expenseId } : {}),
        },
      );
    }
    if (stepIndex === 1) {
      const deltaNum =
        values?.deltaCents && INTEGER_STRING_RE.test(values.deltaCents)
          ? Number(values.deltaCents)
          : NaN;
      return make(
        3,
        "Adjustment amount",
        "amount",
        "Enter a non-zero adjustment amount (use a minus sign for a credit).",
        {
          placeholder: "-5.00 or 12.50",
          step: "0.01",
          ...(Number.isSafeInteger(deltaNum) && deltaNum !== 0
            ? {
                defaultValue: formatMinorUnitsAsInput(
                  deltaNum,
                  snapshot.currency,
                ),
              }
            : {}),
        },
      );
    }
    return make(
      3,
      "Reason",
      "text",
      "What is the reason for this adjustment?",
      {
        placeholder: "Returned damaged item",
        ...(values?.reason ? { defaultValue: values.reason } : {}),
      },
    );
  }
  if (action === "CREATE_GROUP") {
    if (stepIndex === 0) {
      return make(
        5,
        "Group name",
        "text",
        "What should we name this split group?",
        {
          placeholder: "Bali Trip",
          ...(values?.name ? { defaultValue: values.name } : {}),
        },
      );
    }
    if (stepIndex === 1) {
      return make(5, "Currency", "select", "Choose the group currency.", {
        options: [...CURRENCY_OPTIONS],
        placeholder: "Select a currency",
        defaultValue: values?.baseCurrency ?? "USD",
      });
    }
    if (stepIndex === 2) {
      return make(
        5,
        "Category",
        "select",
        "Choose a category for this group.",
        {
          options: [...GROUP_CATEGORY_OPTIONS],
          placeholder: "Select a category",
          ...(values?.category ? { defaultValue: values.category } : {}),
        },
      );
    }
    if (stepIndex === 3) {
      return make(
        5,
        "Split mode",
        "segmented",
        "Choose the default split mode.",
        {
          options: [...SPLIT_MODE_OPTIONS],
          defaultValue: values?.splitMode ?? "EQUAL",
        },
      );
    }
    return make(
      5,
      "Billing cycle day",
      "number",
      "Enter the billing cycle anchor day from 1 to 28.",
      {
        placeholder: "1",
        min: 1,
        max: 28,
        step: "1",
        defaultValue: values?.billingCycleAnchorDay ?? "1",
      },
    );
  }
  if (action === "ADD_SETTLEMENT_HANDLE") {
    if (stepIndex === 0) {
      return make(2, "Provider", "select", "Choose a payout provider.", {
        options: [...HANDLE_PROVIDER_OPTIONS],
        placeholder: "Select a provider",
        ...(values?.provider ? { defaultValue: values.provider } : {}),
      });
    }
    return make(
      2,
      "Handle or account",
      "text",
      "Enter your handle or account identifier.",
      {
        placeholder: "@alex-smith",
        ...(values?.handle ? { defaultValue: values.handle } : {}),
      },
    );
  }
  if (action === "UPDATE_USER_SETTINGS") {
    if (stepIndex === 0) {
      return make(
        2,
        "Setting",
        "select",
        "Which setting would you like to change?",
        {
          options: [...USER_SETTING_OPTIONS],
          placeholder: "Select a setting",
          ...(values?.settingKey ? { defaultValue: values.settingKey } : {}),
        },
      );
    }
    return make(
      2,
      "Enabled",
      "switch",
      "Toggle whether this setting should be turned on or off.",
      {
        switchLabel: "Enable this setting",
        defaultValue: values?.enabled ?? "true",
      },
    );
  }
  return make(
    1,
    "Pending settlement",
    "select",
    "Which pending settlement did you receive?",
    {
      options: buildPendingSettlementOptions(snapshot),
      placeholder: "Select a pending settlement",
      ...(values?.settlementId ? { defaultValue: values.settlementId } : {}),
    },
  );
}

function invalidStepReply(
  session: GuidedFlowSession,
  snapshot: HelperPageSnapshotRequest,
  expected: string,
): GuidedFlowStepResult {
  const { meta } = stepPrompt(
    session.action,
    session.stepIndex,
    snapshot,
    session.values,
  );
  return {
    reply: makeHelperExplanation(
      `Please check ${meta.fieldLabel}. ${expected}. Would you like to exit this guided form? Click Cancel or type "exit" to return to chat.`,
    ),
    nextSession: session,
    promptMeta: meta,
  };
}

function abortReply(
  message: string,
  chips: string[] = [],
): GuidedFlowStepResult {
  return {
    reply: makeHelperExplanation(message, chips),
    nextSession: null,
    promptMeta: null,
  };
}

function nextStep(
  session: GuidedFlowSession,
  updates: Record<string, string>,
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowStepResult {
  const mergedValues = { ...session.values, ...updates };
  const updated: GuidedFlowSession = {
    ...session,
    stepIndex: session.stepIndex + 1,
    values: mergedValues,
  };
  const { meta, message } = stepPrompt(
    updated.action,
    updated.stepIndex,
    snapshot,
    mergedValues,
  );
  return {
    reply: makeHelperExplanation(message),
    nextSession: updated,
    promptMeta: meta,
  };
}

function finalizeProposal(
  session: GuidedFlowSession,
  snapshot: HelperPageSnapshotRequest,
  rawPayload: Record<string, unknown>,
  previewFields: Array<{ label: string; value: string }>,
  successMessage: string,
): GuidedFlowStepResult {
  const validatorAction = VALIDATOR_ACTION_TYPE[session.action];
  if (!validatorAction)
    return abortReply(
      "I couldn't build a valid action proposal from those details. Please try again.",
    );
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: validatorAction,
    rawPayload,
    previewFields,
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  if (!validation.ok)
    return abortReply(
      "I couldn't build a valid action proposal from those details. Please try again.",
    );
  const entry = HELPER_PAGE_REGISTRY[snapshot.pageId];
  return {
    reply: {
      kind: "ACTION_PROPOSAL",
      message: successMessage,
      capabilities: [],
      followUpChips: [...entry.quickChips],
      actionProposal: {
        actionType: validation.proposal.actionType,
        title: validation.proposal.title,
        targetMethod: validation.proposal.targetMethod,
        targetEndpoint: validation.proposal.targetEndpoint,
        confirmLabel: validation.proposal.confirmLabel,
        payloadJson: validation.proposal.payloadJson,
      },
      actionPreviewFields: validation.proposal.previewFields,
      redirectProposal: null,
    },
    nextSession: null,
    promptMeta: null,
  };
}

function checkPreconditions(
  action: GuidedFlowAction,
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowStepResult | null {
  const needsGroup =
    action === "CREATE_EXPENSE" ||
    action === "CREATE_EXPENSE_ADJUSTMENT" ||
    action === "CONFIRM_SETTLEMENT";
  if (needsGroup && snapshot.activeGroupStatus === "ARCHIVED") {
    return abortReply(
      "This group is archived and read-only, so changes cannot be proposed while it is archived.",
    );
  }
  if (
    needsGroup &&
    (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId))
  ) {
    const selectableGroups = (snapshot.groups ?? []).filter(
      (g) => g.status !== "ARCHIVED",
    );
    if (action === "CREATE_EXPENSE" && selectableGroups.length > 0) {
      return null;
    }
    return abortReply(
      "Select a specific split group first so I know which group this action belongs to.",
    );
  }
  if (action === "CREATE_EXPENSE" && snapshot.isCycleLocked) {
    return abortReply(
      "This billing cycle is locked, so new expenses cannot be added directly. You can add an expense adjustment instead.",
      ["Add an expense adjustment", "Explain locked billing cycles"],
    );
  }
  if (
    action === "CREATE_EXPENSE_ADJUSTMENT" &&
    (!snapshot.expenses || snapshot.expenses.length === 0)
  ) {
    return abortReply(
      "There are no expenses loaded in the current view to adjust yet.",
    );
  }
  if (
    action === "CONFIRM_SETTLEMENT" &&
    !(snapshot.settlements ?? []).some(
      (s) => s.status === "PENDING_CONFIRMATION",
    )
  ) {
    return abortReply(
      "There are no pending settlements in the current page snapshot to confirm.",
    );
  }
  return null;
}

export function detectGuidedFlowIntent(
  message: string,
  pageId: string,
): GuidedFlowAction | null {
  const trimmed = message.trim().toLowerCase();
  if (!trimmed) return null;
  if (pageId === "expenses") {
    if (
      /^(add\s+(?:a\s+shared\s+|an?\s+)?expense|new\s+expense)$/.test(trimmed)
    )
      return "CREATE_EXPENSE";
    if (
      /^(add\s+(?:an?\s+)?expense\s+adjustment|add\s+adjustment)$/.test(trimmed)
    )
      return "CREATE_EXPENSE_ADJUSTMENT";
  }
  if (
    pageId === "split-groups" &&
    /^(create\s+(?:a\s+new\s+|a\s+split\s+|a\s+)?group|new\s+group)$/.test(
      trimmed,
    )
  )
    return "CREATE_GROUP";
  if (pageId === "settings") {
    if (/^(add\s+(?:a\s+)?settlement\s+handle|add\s+handle)$/.test(trimmed))
      return "ADD_SETTLEMENT_HANDLE";
    if (
      /^(update\s+(?:user|notification)\s+settings?|user\s+settings?|notification\s+settings?|settings|digest|reminders?)$/.test(
        trimmed,
      )
    )
      return "UPDATE_USER_SETTINGS";
  }
  if (pageId === "dashboard" && /^confirm\s+(?:a\s+)?settlement$/.test(trimmed))
    return "CONFIRM_SETTLEMENT";
  return null;
}

export function startGuidedFlow(
  action: GuidedFlowAction,
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowStepResult {
  const preconditionError = checkPreconditions(action, snapshot);
  if (preconditionError) return preconditionError;
  const needsGroupStep =
    action === "CREATE_EXPENSE" &&
    (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId));
  const initialStepIndex = needsGroupStep ? -1 : 0;
  const nextSession: GuidedFlowSession = {
    action,
    pageId: snapshot.pageId,
    stepIndex: initialStepIndex,
    values: {},
  };
  const { meta, message } = stepPrompt(action, initialStepIndex, snapshot);
  return {
    reply: makeHelperExplanation(message),
    nextSession,
    promptMeta: meta,
  };
}

function hydrateCreateFlowInternal(
  action: GuidedFlowAction,
  partialValues: Record<string, string>,
  snapshot: HelperPageSnapshotRequest,
  startAtStepZero: boolean,
): GuidedFlowStepResult {
  if (isEditFlowAction(action)) {
    return hydrateEditFlow(action, partialValues, snapshot);
  }
  const preconditionError = checkPreconditions(action, snapshot);
  if (preconditionError) return preconditionError;

  const normalized: Record<string, string> = {};
  let firstMissingStep: number | null = null;

  if (action === "CREATE_EXPENSE") {
    const hasValidActiveGroup = Boolean(
      snapshot.activeGroupId && UUID_RE.test(snapshot.activeGroupId),
    );
    const rawGroup = (
      [
        partialValues.groupId,
        partialValues.groupName,
        partialValues.group,
      ].find((v) => Boolean(v && v.trim())) ?? ""
    ).trim();
    const selectableGroups = (snapshot.groups ?? []).filter(
      (g) => g.status !== "ARCHIVED",
    );
    const matchedGroupOption = rawGroup
      ? matchHelperFlowOption(
          rawGroup,
          selectableGroups.map((g) => ({ label: g.name, value: g.id })),
          true,
        )
      : null;
    if (matchedGroupOption) {
      normalized.groupId = matchedGroupOption.value;
      normalized.groupName = matchedGroupOption.label;
    } else if (!hasValidActiveGroup) {
      firstMissingStep = -1;
    }

    const rawDesc = (
      [
        partialValues.description,
        partialValues.merchant,
        partialValues.merchantName,
        partialValues.merchant_name,
        partialValues.vendor,
        partialValues.store,
        partialValues.title,
      ].find((v) => Boolean(v && v.trim())) ?? ""
    ).trim();
    if (rawDesc.length >= 2 && rawDesc.length <= 120) {
      normalized.description = rawDesc;
    } else {
      firstMissingStep ??= 0;
    }

    let amountCents: number | null = null;
    if (
      partialValues.amountCents &&
      INTEGER_STRING_RE.test(partialValues.amountCents.trim())
    ) {
      const parsed = Number(partialValues.amountCents.trim());
      if (Number.isSafeInteger(parsed) && parsed > 0) amountCents = parsed;
    } else if (partialValues.amount) {
      amountCents = parseStrictMinorUnits(
        partialValues.amount,
        snapshot.currency,
        false,
      );
    }
    if (amountCents !== null) {
      normalized.amountCents = String(amountCents);
    } else {
      firstMissingStep ??= 1;
    }

    const catRaw = (partialValues.category ?? "").trim();
    const matchedCat = catRaw
      ? matchHelperFlowOption(catRaw, EXPENSE_CATEGORY_OPTIONS)
      : null;
    if (matchedCat) {
      normalized.category = matchedCat.value;
      normalized.categoryLabel = matchedCat.label;
    } else {
      firstMissingStep ??= 2;
    }

    const dateRaw = (
      [partialValues.expenseDate, partialValues.date].find((v) =>
        Boolean(v && v.trim()),
      ) ?? ""
    ).trim();
    if (dateRaw && isValidHelperIsoDate(dateRaw)) {
      normalized.expenseDate = dateRaw;
    } else {
      firstMissingStep ??= 3;
    }

    const initialStepIndex =
      firstMissingStep === -1
        ? -1
        : startAtStepZero
          ? 0
          : (firstMissingStep ?? 0);
    const session: GuidedFlowSession = {
      action,
      pageId: snapshot.pageId,
      stepIndex: initialStepIndex,
      values: normalized,
      ...(startAtStepZero ? { reviewAllSteps: true } : {}),
    };

    if (!startAtStepZero && firstMissingStep === null && amountCents !== null) {
      const groupId = normalized.groupId ?? snapshot.activeGroupId ?? "";
      const effectiveSnapshot =
        normalized.groupId && !snapshot.activeGroupId
          ? {
              ...snapshot,
              activeGroupId: normalized.groupId,
              activeGroupName: normalized.groupName ?? snapshot.activeGroupName,
            }
          : snapshot;
      return finalizeProposal(
        session,
        effectiveSnapshot,
        {
          groupId,
          description: normalized.description,
          category: normalized.category,
          amountCents,
          expenseDate: normalized.expenseDate,
        },
        [
          {
            label: "Group",
            value:
              normalized.groupName ?? snapshot.activeGroupName ?? groupId,
          },
          { label: "Description", value: normalized.description },
          {
            label: "Category",
            value: normalized.categoryLabel ?? normalized.category,
          },
          {
            label: "Amount",
            value: formatHelperMinorUnits(amountCents, snapshot.currency),
          },
          { label: "Date", value: normalized.expenseDate },
        ],
        "Review this expense proposal and confirm to save it.",
      );
    }

    const { meta, message } = stepPrompt(
      action,
      session.stepIndex,
      snapshot,
      normalized,
    );
    return {
      reply: makeHelperExplanation(message),
      nextSession: session,
      promptMeta: meta,
    };
  }

  if (action === "CREATE_EXPENSE_ADJUSTMENT") {
    const expOptions = buildExpenseOptions(snapshot);
    const expRaw = (partialValues.expenseId ?? "").trim();
    const matchedExp = expRaw
      ? matchHelperFlowOption(expRaw, expOptions, true)
      : null;
    if (matchedExp) {
      normalized.expenseId = matchedExp.value;
    } else {
      firstMissingStep ??= 0;
    }

    let deltaCents: number | null = null;
    if (
      partialValues.deltaCents &&
      INTEGER_STRING_RE.test(partialValues.deltaCents.trim())
    ) {
      const parsed = Number(partialValues.deltaCents.trim());
      if (Number.isSafeInteger(parsed) && parsed !== 0) deltaCents = parsed;
    } else if (partialValues.amount) {
      deltaCents = parseStrictMinorUnits(
        partialValues.amount,
        snapshot.currency,
        true,
      );
    }
    if (deltaCents !== null) {
      normalized.deltaCents = String(deltaCents);
    } else {
      firstMissingStep ??= 1;
    }

    const reasonRaw = (partialValues.reason ?? "").trim();
    if (reasonRaw.length >= 2 && reasonRaw.length <= 120) {
      normalized.reason = reasonRaw;
    } else {
      firstMissingStep ??= 2;
    }

    const session: GuidedFlowSession = {
      action,
      pageId: snapshot.pageId,
      stepIndex: startAtStepZero ? 0 : (firstMissingStep ?? 0),
      values: normalized,
    };

    if (!startAtStepZero && firstMissingStep === null && deltaCents !== null) {
      const groupId = snapshot.activeGroupId ?? "";
      const expense = (snapshot.expenses ?? []).find(
        (e) => e.id === normalized.expenseId,
      );
      return finalizeProposal(
        session,
        snapshot,
        {
          groupId,
          expenseId: normalized.expenseId,
          reason: normalized.reason,
          deltaCents,
        },
        [
          { label: "Group", value: snapshot.activeGroupName ?? groupId },
          {
            label: "Expense",
            value: expense?.description ?? normalized.expenseId,
          },
          {
            label: "Adjustment",
            value: formatHelperMinorUnits(deltaCents, snapshot.currency),
          },
          { label: "Reason", value: normalized.reason },
        ],
        "Review this expense adjustment and confirm to save it.",
      );
    }

    const { meta, message } = stepPrompt(
      action,
      session.stepIndex,
      snapshot,
      normalized,
    );
    return {
      reply: makeHelperExplanation(message),
      nextSession: session,
      promptMeta: meta,
    };
  }

  if (action === "CREATE_GROUP") {
    const nameRaw = (partialValues.name ?? "").trim();
    if (nameRaw.length >= 1 && nameRaw.length <= 120) {
      normalized.name = nameRaw;
    } else {
      firstMissingStep ??= 0;
    }

    const currRaw = (partialValues.baseCurrency ?? partialValues.currency ?? "")
      .trim()
      .toUpperCase();
    if (ISO_CURRENCY_RE.test(currRaw)) {
      normalized.baseCurrency = currRaw;
    } else {
      firstMissingStep ??= 1;
    }

    const catRaw = (partialValues.category ?? "").trim();
    const matchedCat = catRaw
      ? matchHelperFlowOption(catRaw, GROUP_CATEGORY_OPTIONS)
      : null;
    if (matchedCat) {
      normalized.category = matchedCat.value;
    } else {
      firstMissingStep ??= 2;
    }

    const splitRaw = (partialValues.splitMode ?? "").trim();
    const matchedSplit = splitRaw
      ? matchHelperFlowOption(splitRaw, SPLIT_MODE_OPTIONS)
      : null;
    if (matchedSplit) {
      normalized.splitMode = matchedSplit.value;
    } else {
      firstMissingStep ??= 3;
    }

    const anchorRaw = (
      partialValues.billingCycleAnchorDay ??
      partialValues.cycleAnchorDay ??
      partialValues.cycleResetDay ??
      ""
    ).trim();
    const anchor = /^\d{1,2}$/.test(anchorRaw) ? Number(anchorRaw) : NaN;
    if (Number.isInteger(anchor) && anchor >= 1 && anchor <= 28) {
      normalized.billingCycleAnchorDay = String(anchor);
    } else {
      firstMissingStep ??= 4;
    }

    const session: GuidedFlowSession = {
      action,
      pageId: snapshot.pageId,
      stepIndex: startAtStepZero ? 0 : (firstMissingStep ?? 0),
      values: normalized,
    };

    if (
      !startAtStepZero &&
      firstMissingStep === null &&
      Number.isInteger(anchor)
    ) {
      return finalizeProposal(
        session,
        snapshot,
        {
          name: normalized.name,
          baseCurrency: normalized.baseCurrency,
          category: normalized.category,
          splitMode: normalized.splitMode,
          billingCycleAnchorDay: anchor,
        },
        [
          { label: "Name", value: normalized.name },
          { label: "Currency", value: normalized.baseCurrency },
          { label: "Category", value: normalized.category },
          { label: "Split Mode", value: normalized.splitMode },
          { label: "Cycle Anchor Day", value: String(anchor) },
        ],
        "Review this split group proposal and confirm to create it.",
      );
    }

    const { meta, message } = stepPrompt(
      action,
      session.stepIndex,
      snapshot,
      normalized,
    );
    return {
      reply: makeHelperExplanation(message),
      nextSession: session,
      promptMeta: meta,
    };
  }

  if (action === "ADD_SETTLEMENT_HANDLE") {
    const providerRaw = (partialValues.provider ?? "").trim();
    const matchedProvider = providerRaw
      ? matchHelperFlowOption(providerRaw, HANDLE_PROVIDER_OPTIONS)
      : null;
    if (matchedProvider) {
      normalized.provider = matchedProvider.value;
      normalized.providerLabel = matchedProvider.label;
    } else {
      firstMissingStep ??= 0;
    }

    const handleRaw = (partialValues.handle ?? "").trim();
    if (handleRaw.length >= 1 && handleRaw.length <= 120) {
      normalized.handle = handleRaw;
    } else {
      firstMissingStep ??= 1;
    }

    const session: GuidedFlowSession = {
      action,
      pageId: snapshot.pageId,
      stepIndex: startAtStepZero ? 0 : (firstMissingStep ?? 0),
      values: normalized,
    };

    if (!startAtStepZero && firstMissingStep === null) {
      return finalizeProposal(
        session,
        snapshot,
        { provider: normalized.provider, handle: normalized.handle },
        [
          {
            label: "Provider",
            value: normalized.providerLabel ?? normalized.provider,
          },
          { label: "Handle", value: normalized.handle },
        ],
        "Review this payout handle proposal and confirm to save it.",
      );
    }

    const { meta, message } = stepPrompt(
      action,
      session.stepIndex,
      snapshot,
      normalized,
    );
    return {
      reply: makeHelperExplanation(message),
      nextSession: session,
      promptMeta: meta,
    };
  }

  if (action === "UPDATE_USER_SETTINGS") {
    let settingRaw = (
      partialValues.settingKey ??
      partialValues.setting ??
      ""
    ).trim();
    let enabledRaw = partialValues.enabled;
    if (!settingRaw) {
      for (const opt of USER_SETTING_OPTIONS) {
        if (partialValues[opt.value] !== undefined) {
          settingRaw = opt.value;
          enabledRaw ??= partialValues[opt.value];
          break;
        }
      }
    }
    const matchedSetting = settingRaw
      ? matchHelperFlowOption(settingRaw, USER_SETTING_OPTIONS)
      : null;
    if (matchedSetting) {
      normalized.settingKey = matchedSetting.value;
      normalized.settingLabel = matchedSetting.label;
    } else {
      firstMissingStep ??= 0;
    }

    const parsedEnabled =
      enabledRaw !== undefined ? parseBooleanInput(enabledRaw) : null;
    if (parsedEnabled !== null) {
      normalized.enabled = String(parsedEnabled);
    } else {
      firstMissingStep ??= 1;
    }

    const session: GuidedFlowSession = {
      action,
      pageId: snapshot.pageId,
      stepIndex: startAtStepZero ? 0 : (firstMissingStep ?? 0),
      values: normalized,
    };

    if (
      !startAtStepZero &&
      firstMissingStep === null &&
      parsedEnabled !== null
    ) {
      const key = normalized.settingKey;
      const rawPayload =
        key === "autoIncludeInExpenses"
          ? { autoIncludeInExpenses: parsedEnabled }
          : { notificationPrefs: { [key]: parsedEnabled } };
      return finalizeProposal(
        session,
        snapshot,
        rawPayload,
        [
          {
            label: normalized.settingLabel ?? key,
            value: parsedEnabled ? "Enabled" : "Disabled",
          },
        ],
        "Review your settings update and confirm to apply it.",
      );
    }

    const { meta, message } = stepPrompt(
      action,
      session.stepIndex,
      snapshot,
      normalized,
    );
    return {
      reply: makeHelperExplanation(message),
      nextSession: session,
      promptMeta: meta,
    };
  }

  const settlementRaw = (partialValues.settlementId ?? "").trim();
  const settlementOptions = buildPendingSettlementOptions(snapshot);
  const matchedSettlement = settlementRaw
    ? matchHelperFlowOption(settlementRaw, settlementOptions, true)
    : null;
  if (matchedSettlement) {
    normalized.settlementId = matchedSettlement.value;
  } else {
    firstMissingStep ??= 0;
  }

  const session: GuidedFlowSession = {
    action,
    pageId: snapshot.pageId,
    stepIndex: 0,
    values: normalized,
  };

  if (!startAtStepZero && firstMissingStep === null && matchedSettlement) {
    const target = (snapshot.settlements ?? []).find(
      (s) => s.id === matchedSettlement.value,
    );
    const groupId = target?.groupId ?? snapshot.activeGroupId ?? "";
    return finalizeProposal(
      session,
      snapshot,
      { groupId, settlementId: matchedSettlement.value },
      [
        { label: "Group", value: snapshot.activeGroupName ?? groupId },
        { label: "Settlement ID", value: matchedSettlement.value },
        {
          label: "Amount",
          value: target
            ? formatHelperMinorUnits(target.amountCents, snapshot.currency)
            : "",
        },
        {
          label: "Current Status",
          value: target?.status ?? "PENDING_CONFIRMATION",
        },
      ],
      "Review this pending settlement and confirm receipt.",
    );
  }

  const { meta, message } = stepPrompt(action, 0, snapshot, normalized);
  return {
    reply: makeHelperExplanation(message),
    nextSession: session,
    promptMeta: meta,
  };
}

export function hydrateGuidedFlow(
  action: GuidedFlowAction,
  partialValues: Record<string, string>,
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowStepResult {
  return hydrateCreateFlowInternal(action, partialValues, snapshot, false);
}

function toStringRecord(
  payload: Record<string, unknown>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      result[key] = String(value);
    }
  }
  return result;
}

export function hydrateFlowFromProposal(
  proposal: HelperActionProposalResource,
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowStepResult | null {
  const flowAction = PROPOSAL_TO_FLOW_ACTION[proposal.actionType];
  if (!flowAction) return null;

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(proposal.payloadJson);
  } catch (parseErr) {
    console.warn("Failed to parse action proposal payloadJson", parseErr);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const payload = parsed as Record<string, unknown>;

  if (isEditFlowAction(flowAction)) {
    const editValues = toStringRecord(payload);
    if (flowAction === "EDIT_EXPENSE") {
      const candidates = [
        "description",
        "amountCents",
        "category",
        "expenseDate",
      ] as const;
      for (const field of candidates) {
        if (payload[field] !== undefined) {
          editValues.field = field;
          if (field !== "amountCents") {
            editValues.value = String(payload[field]);
          }
          break;
        }
      }
    } else if (flowAction === "EDIT_GROUP") {
      const candidates = ["name", "splitMode", "cycleResetDay"] as const;
      for (const field of candidates) {
        if (payload[field] !== undefined) {
          editValues.field = field;
          editValues.value = String(payload[field]);
          break;
        }
      }
    } else if (flowAction === "EDIT_SETTLEMENT_HANDLE") {
      const candidates = ["handle", "displayNote", "isDefault"] as const;
      for (const field of candidates) {
        if (payload[field] !== undefined) {
          editValues.field = field;
          editValues.value = String(payload[field]);
          break;
        }
      }
    }
    return hydrateEditFlow(flowAction, editValues, snapshot);
  }

  const values = toStringRecord(payload);
  if (flowAction === "UPDATE_USER_SETTINGS") {
    if (typeof payload.autoIncludeInExpenses === "boolean") {
      values.settingKey = "autoIncludeInExpenses";
      values.enabled = String(payload.autoIncludeInExpenses);
    } else if (
      payload.notificationPrefs &&
      typeof payload.notificationPrefs === "object" &&
      !Array.isArray(payload.notificationPrefs)
    ) {
      const entries = Object.entries(
        payload.notificationPrefs as Record<string, unknown>,
      );
      if (entries.length > 0 && typeof entries[0][1] === "boolean") {
        values.settingKey = entries[0][0];
        values.enabled = String(entries[0][1]);
      }
    }
  }

  return hydrateCreateFlowInternal(flowAction, values, snapshot, true);
}

export function advanceGuidedFlow(
  session: GuidedFlowSession,
  input: string,
  snapshot: HelperPageSnapshotRequest,
): GuidedFlowStepResult {
  const trimmed = input.trim();
  if (/^(cancel|stop|exit)$/i.test(trimmed))
    return abortReply("Cancelled. What would you like to do next?");

  if (session.action === "CREATE_EXPENSE") {
    const advanceExpense = (
      updates: Record<string, string>,
    ): GuidedFlowStepResult => {
      const mergedValues = { ...session.values, ...updates };
      let targetStep = session.stepIndex + 1;
      if (!session.reviewAllSteps) {
        while (targetStep <= 3) {
          if (targetStep === 0 && mergedValues.description) {
            targetStep += 1;
            continue;
          }
          if (targetStep === 1 && mergedValues.amountCents) {
            targetStep += 1;
            continue;
          }
          if (targetStep === 2 && mergedValues.category) {
            targetStep += 1;
            continue;
          }
          if (targetStep === 3 && mergedValues.expenseDate) {
            targetStep += 1;
            continue;
          }
          break;
        }
      }
      if (targetStep > 3) {
        const amountCents = Number(mergedValues.amountCents);
        const description = mergedValues.description ?? "";
        const category = mergedValues.category ?? "General";
        const chosenDate = mergedValues.expenseDate ?? todayIso();
        const groupId = mergedValues.groupId ?? snapshot.activeGroupId ?? "";
        const effectiveSnapshot =
          mergedValues.groupId && !snapshot.activeGroupId
            ? {
                ...snapshot,
                activeGroupId: mergedValues.groupId,
                activeGroupName:
                  mergedValues.groupName ?? snapshot.activeGroupName,
              }
            : snapshot;
        return finalizeProposal(
          { ...session, values: mergedValues },
          effectiveSnapshot,
          {
            groupId,
            description,
            category,
            amountCents,
            expenseDate: chosenDate,
          },
          [
            {
              label: "Group",
              value:
                mergedValues.groupName ?? snapshot.activeGroupName ?? groupId,
            },
            { label: "Description", value: description },
            {
              label: "Category",
              value: mergedValues.categoryLabel ?? category,
            },
            {
              label: "Amount",
              value: formatHelperMinorUnits(amountCents, snapshot.currency),
            },
            { label: "Date", value: chosenDate },
          ],
          "Review this expense proposal and confirm to save it.",
        );
      }
      const updated: GuidedFlowSession = {
        ...session,
        stepIndex: targetStep,
        values: mergedValues,
      };
      const { meta, message } = stepPrompt(
        updated.action,
        updated.stepIndex,
        snapshot,
        mergedValues,
      );
      return {
        reply: makeHelperExplanation(message),
        nextSession: updated,
        promptMeta: meta,
      };
    };

    if (session.stepIndex === -1) {
      const groupOptions = (snapshot.groups ?? [])
        .filter((g) => g.status !== "ARCHIVED")
        .map((g) => ({ label: g.name, value: g.id }));
      const matched = matchHelperFlowOption(trimmed, groupOptions, true);
      return !matched
        ? invalidStepReply(
            session,
            snapshot,
            "Choose one of the listed split groups",
          )
        : advanceExpense({ groupId: matched.value, groupName: matched.label });
    }
    if (session.stepIndex === 0)
      return trimmed.length < 2 || trimmed.length > 120
        ? invalidStepReply(
            session,
            snapshot,
            "Enter a description between 2 and 120 characters",
          )
        : advanceExpense({ description: trimmed });
    if (session.stepIndex === 1) {
      const amountCents = parseStrictMinorUnits(
        trimmed,
        snapshot.currency,
        false,
      );
      return amountCents === null
        ? invalidStepReply(
            session,
            snapshot,
            "Enter a positive amount like 42.50",
          )
        : advanceExpense({ amountCents: String(amountCents) });
    }
    if (session.stepIndex === 2) {
      const matched = matchHelperFlowOption(trimmed, EXPENSE_CATEGORY_OPTIONS);
      return !matched
        ? invalidStepReply(
            session,
            snapshot,
            "Choose one of the listed categories",
          )
        : advanceExpense({
            category: matched.value,
            categoryLabel: matched.label,
          });
    }
    const chosenDate = trimmed || todayIso();
    if (!isValidHelperIsoDate(chosenDate)) {
      return invalidStepReply(
        session,
        snapshot,
        "Choose a valid calendar date",
      );
    }
    return advanceExpense({ expenseDate: chosenDate });
  }

  if (session.action === "CREATE_EXPENSE_ADJUSTMENT") {
    if (session.stepIndex === 0) {
      const matched = matchHelperFlowOption(
        trimmed,
        buildExpenseOptions(snapshot),
        true,
      );
      return !matched
        ? invalidStepReply(
            session,
            snapshot,
            "Select one of the listed expenses",
          )
        : nextStep(session, { expenseId: matched.value }, snapshot);
    }
    if (session.stepIndex === 1) {
      const deltaCents = parseStrictMinorUnits(
        trimmed,
        snapshot.currency,
        true,
      );
      return deltaCents === null
        ? invalidStepReply(
            session,
            snapshot,
            "Enter a non-zero amount like -5.00 or 12.50",
          )
        : nextStep(session, { deltaCents: String(deltaCents) }, snapshot);
    }
    if (trimmed.length < 2 || trimmed.length > 120)
      return invalidStepReply(
        session,
        snapshot,
        "Enter a short reason between 2 and 120 characters",
      );
    const deltaCents = Number(session.values.deltaCents);
    const expenseId = session.values.expenseId ?? "";
    const groupId = snapshot.activeGroupId ?? "";
    const expense = (snapshot.expenses ?? []).find((e) => e.id === expenseId);
    return finalizeProposal(
      session,
      snapshot,
      { groupId, expenseId, reason: trimmed, deltaCents },
      [
        { label: "Group", value: snapshot.activeGroupName ?? groupId },
        { label: "Expense", value: expense?.description ?? expenseId },
        {
          label: "Adjustment",
          value: formatHelperMinorUnits(deltaCents, snapshot.currency),
        },
        { label: "Reason", value: trimmed },
      ],
      "Review this expense adjustment and confirm to save it.",
    );
  }

  if (session.action === "CREATE_GROUP") {
    if (session.stepIndex === 0)
      return trimmed.length < 1 || trimmed.length > 120
        ? invalidStepReply(
            session,
            snapshot,
            "Enter a group name between 1 and 120 characters",
          )
        : nextStep(session, { name: trimmed }, snapshot);
    if (session.stepIndex === 1) {
      const code = trimmed.toUpperCase();
      return !ISO_CURRENCY_RE.test(code)
        ? invalidStepReply(
            session,
            snapshot,
            "Choose a 3-letter currency code such as USD or IDR",
          )
        : nextStep(session, { baseCurrency: code }, snapshot);
    }
    if (session.stepIndex === 2) {
      const matched = matchHelperFlowOption(trimmed, GROUP_CATEGORY_OPTIONS);
      return !matched
        ? invalidStepReply(
            session,
            snapshot,
            "Choose one of the listed categories",
          )
        : nextStep(session, { category: matched.value }, snapshot);
    }
    if (session.stepIndex === 3) {
      const matched = matchHelperFlowOption(trimmed, SPLIT_MODE_OPTIONS);
      return !matched
        ? invalidStepReply(session, snapshot, "Choose Equal or Custom")
        : nextStep(session, { splitMode: matched.value }, snapshot);
    }
    const anchor = /^\d{1,2}$/.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isInteger(anchor) || anchor < 1 || anchor > 28)
      return invalidStepReply(
        session,
        snapshot,
        "Enter a whole number between 1 and 28",
      );
    return finalizeProposal(
      session,
      snapshot,
      {
        name: session.values.name,
        baseCurrency: session.values.baseCurrency,
        category: session.values.category,
        splitMode: session.values.splitMode,
        billingCycleAnchorDay: anchor,
      },
      [
        { label: "Name", value: session.values.name ?? "" },
        { label: "Currency", value: session.values.baseCurrency ?? "" },
        { label: "Category", value: session.values.category ?? "" },
        { label: "Split Mode", value: session.values.splitMode ?? "" },
        { label: "Cycle Anchor Day", value: String(anchor) },
      ],
      "Review this split group proposal and confirm to create it.",
    );
  }

  if (session.action === "ADD_SETTLEMENT_HANDLE") {
    if (session.stepIndex === 0) {
      const matched = matchHelperFlowOption(trimmed, HANDLE_PROVIDER_OPTIONS);
      return !matched
        ? invalidStepReply(
            session,
            snapshot,
            "Choose one of the listed providers",
          )
        : nextStep(
            session,
            { provider: matched.value, providerLabel: matched.label },
            snapshot,
          );
    }
    if (trimmed.length < 1 || trimmed.length > 120)
      return invalidStepReply(
        session,
        snapshot,
        "Enter a handle between 1 and 120 characters",
      );
    return finalizeProposal(
      session,
      snapshot,
      { provider: session.values.provider, handle: trimmed },
      [
        {
          label: "Provider",
          value: session.values.providerLabel ?? session.values.provider ?? "",
        },
        { label: "Handle", value: trimmed },
      ],
      "Review this payout handle proposal and confirm to save it.",
    );
  }

  if (session.action === "UPDATE_USER_SETTINGS") {
    if (session.stepIndex === 0) {
      const matched = matchHelperFlowOption(trimmed, USER_SETTING_OPTIONS);
      return !matched
        ? invalidStepReply(
            session,
            snapshot,
            "Choose one of the listed settings",
          )
        : nextStep(
            session,
            { settingKey: matched.value, settingLabel: matched.label },
            snapshot,
          );
    }
    const parsed = parseBooleanInput(trimmed);
    if (parsed === null)
      return invalidStepReply(
        session,
        snapshot,
        "Toggle the switch to On or Off",
      );
    const enabled = parsed;
    const key = session.values.settingKey ?? "";
    const rawPayload =
      key === "autoIncludeInExpenses"
        ? { autoIncludeInExpenses: enabled }
        : { notificationPrefs: { [key]: enabled } };
    return finalizeProposal(
      session,
      snapshot,
      rawPayload,
      [
        {
          label: session.values.settingLabel ?? key,
          value: enabled ? "Enabled" : "Disabled",
        },
      ],
      "Review your settings update and confirm to apply it.",
    );
  }

  const matched = matchHelperFlowOption(
    trimmed,
    buildPendingSettlementOptions(snapshot),
    true,
  );
  if (!matched)
    return invalidStepReply(
      session,
      snapshot,
      "Select one of the listed pending settlements",
    );
  const target = (snapshot.settlements ?? []).find(
    (s) => s.id === matched.value,
  );
  const groupId = target?.groupId ?? snapshot.activeGroupId ?? "";
  return finalizeProposal(
    session,
    snapshot,
    { groupId, settlementId: matched.value },
    [
      { label: "Group", value: snapshot.activeGroupName ?? groupId },
      { label: "Settlement ID", value: matched.value },
      {
        label: "Amount",
        value: target
          ? formatHelperMinorUnits(target.amountCents, snapshot.currency)
          : "",
      },
      {
        label: "Current Status",
        value: target?.status ?? "PENDING_CONFIRMATION",
      },
    ],
    "Review this pending settlement and confirm receipt.",
  );
}
