import type { HelperChatResource, HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";

export type GuidedInputKind =
  | "text"
  | "number"
  | "amount"
  | "date"
  | "select"
  | "switch"
  | "segmented";

export type GuidedFlowAction =
  | "CREATE_EXPENSE"
  | "CREATE_EXPENSE_ADJUSTMENT"
  | "CREATE_GROUP"
  | "ADD_SETTLEMENT_HANDLE"
  | "UPDATE_USER_SETTINGS"
  | "CONFIRM_SETTLEMENT"
  | "EDIT_EXPENSE"
  | "EDIT_GROUP"
  | "EDIT_SETTLEMENT_HANDLE";

export interface GuidedFlowOption {
  label: string;
  value: string;
}

export interface GuidedFlowPromptMeta {
  action: GuidedFlowAction;
  flowTitle: string;
  stepIndex: number;
  totalSteps: number;
  fieldLabel: string;
  inputKind: GuidedInputKind;
  options?: GuidedFlowOption[];
  placeholder?: string;
  min?: number;
  max?: number;
  step?: string;
  switchLabel?: string;
  defaultValue?: string;
}

export interface GuidedFlowSession {
  action: GuidedFlowAction;
  pageId: string;
  stepIndex: number;
  values: Record<string, string>;
}

export interface GuidedFlowStepResult {
  reply: HelperChatResource;
  nextSession: GuidedFlowSession | null;
  promptMeta: GuidedFlowPromptMeta | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSITIVE_AMOUNT_RE = /^\$?\s*(\d+)(?:\.(\d{1,2}))?$/;
const SIGNED_AMOUNT_RE = /^([+-])?\s*\$?\s*(\d+)(?:\.(\d{1,2}))?$/;
const ISO_CURRENCY_RE = /^[A-Za-z]{3}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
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

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isValidIsoDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function makeExplanation(
  message: string,
  followUpChips: string[] = [],
): HelperChatResource {
  return {
    kind: "EXPLANATION",
    message,
    capabilities: [],
    followUpChips,
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal: null,
  };
}

function formatMinorUnits(amountCents: number, currency: string | null): string {
  const upper = currency?.toUpperCase() ?? "USD";
  if (ZERO_DECIMAL_CURRENCIES.has(upper)) return `${upper} ${amountCents}`;
  const abs = Math.abs(amountCents);
  return `${amountCents < 0 ? "-" : ""}${upper} ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function parseStrictMinorUnits(raw: string, currency: string | null, allowSigned: boolean): number | null {
  const match = raw.trim().replace(/,/g, "").match(allowSigned ? SIGNED_AMOUNT_RE : POSITIVE_AMOUNT_RE);
  if (!match) return null;
  const sign = allowSigned && match[1] === "-" ? -1 : 1;
  const whole = Number(allowSigned ? match[2] : match[1]);
  const fracRaw = allowSigned ? match[3] : match[2];
  const isZeroDec = currency ? ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) : false;
  if (isZeroDec && fracRaw && Number(fracRaw) > 0) return null;
  const absMinor = isZeroDec ? whole : whole * 100 + Number((fracRaw ?? "").padEnd(2, "0").slice(0, 2));
  if (!Number.isSafeInteger(absMinor) || absMinor === 0) return null;
  return sign * absMinor;
}

function matchOption(input: string, options: readonly GuidedFlowOption[], allowIndex = false): GuidedFlowOption | null {
  const normalized = input.trim().toLowerCase();
  if (!normalized) return null;
  const direct = options.find((opt) => opt.value.toLowerCase() === normalized || opt.label.toLowerCase() === normalized);
  if (direct) return direct;
  if (allowIndex && /^\d+$/.test(normalized)) {
    const idx = Number(normalized) - 1;
    if (idx >= 0 && idx < options.length) return options[idx] ?? null;
  }
  return null;
}

function buildExpenseOptions(snapshot: HelperPageSnapshotRequest): GuidedFlowOption[] {
  return (snapshot.expenses ?? []).slice(0, 8).map((exp) => ({
    label: `${exp.description} (${formatMinorUnits(exp.amountCents, snapshot.currency)})`,
    value: exp.id,
  }));
}

function buildPendingSettlementOptions(snapshot: HelperPageSnapshotRequest): GuidedFlowOption[] {
  return (snapshot.settlements ?? [])
    .filter((s) => s.status === "PENDING_CONFIRMATION")
    .slice(0, 8)
    .map((s) => ({
      label: `${formatMinorUnits(s.amountCents, snapshot.currency)} (${s.id.slice(0, 8)})`,
      value: s.id,
    }));
}

function stepPrompt(
  action: GuidedFlowAction,
  stepIndex: number,
  snapshot: HelperPageSnapshotRequest,
): { meta: GuidedFlowPromptMeta; message: string } {
  const flowTitle = FLOW_TITLE[action];
  const make = (
    totalSteps: number,
    fieldLabel: string,
    inputKind: GuidedInputKind,
    message: string,
    extra?: Partial<Pick<GuidedFlowPromptMeta, "options" | "placeholder" | "min" | "max" | "step" | "switchLabel" | "defaultValue">>,
  ) => ({
    meta: { action, flowTitle, stepIndex, totalSteps, fieldLabel, inputKind, ...extra },
    message,
  });

  if (action === "CREATE_EXPENSE") {
    if (stepIndex === 0) return make(4, "Merchant or description", "text", "What is the merchant or description for this expense?", { placeholder: "Trader Joe's groceries" });
    if (stepIndex === 1) return make(4, "Amount", "amount", `Enter the total amount in ${snapshot.currency ?? "USD"}.`, { placeholder: "42.50", step: "0.01", min: 0.01 });
    if (stepIndex === 2) return make(4, "Category", "select", "Choose a category for this expense.", { options: [...EXPENSE_CATEGORY_OPTIONS], placeholder: "Select a category" });
    return make(4, "Expense date", "date", "Choose the date for this expense.", { defaultValue: todayIso() });
  }
  if (action === "CREATE_EXPENSE_ADJUSTMENT") {
    if (stepIndex === 0) return make(3, "Target expense", "select", "Which expense should be adjusted?", { options: buildExpenseOptions(snapshot), placeholder: "Select an expense" });
    if (stepIndex === 1) return make(3, "Adjustment amount", "amount", "Enter a non-zero adjustment amount (use a minus sign for a credit).", { placeholder: "-5.00 or 12.50", step: "0.01" });
    return make(3, "Reason", "text", "What is the reason for this adjustment?", { placeholder: "Returned damaged item" });
  }
  if (action === "CREATE_GROUP") {
    if (stepIndex === 0) return make(5, "Group name", "text", "What should we name this split group?", { placeholder: "Bali Trip" });
    if (stepIndex === 1) return make(5, "Currency", "select", "Choose the group currency.", { options: [...CURRENCY_OPTIONS], placeholder: "Select a currency", defaultValue: "USD" });
    if (stepIndex === 2) return make(5, "Category", "select", "Choose a category for this group.", { options: [...GROUP_CATEGORY_OPTIONS], placeholder: "Select a category" });
    if (stepIndex === 3) return make(5, "Split mode", "segmented", "Choose the default split mode.", { options: [...SPLIT_MODE_OPTIONS], defaultValue: "EQUAL" });
    return make(5, "Billing cycle day", "number", "Enter the billing cycle anchor day from 1 to 28.", { placeholder: "1", min: 1, max: 28, step: "1", defaultValue: "1" });
  }
  if (action === "ADD_SETTLEMENT_HANDLE") {
    if (stepIndex === 0) return make(2, "Provider", "select", "Choose a payout provider.", { options: [...HANDLE_PROVIDER_OPTIONS], placeholder: "Select a provider" });
    return make(2, "Handle or account", "text", "Enter your handle or account identifier.", { placeholder: "@alex-smith" });
  }
  if (action === "UPDATE_USER_SETTINGS") {
    if (stepIndex === 0) return make(2, "Setting", "select", "Which setting would you like to change?", { options: [...USER_SETTING_OPTIONS], placeholder: "Select a setting" });
    return make(2, "Enabled", "switch", "Toggle whether this setting should be turned on or off.", { switchLabel: "Enable this setting", defaultValue: "true" });
  }
  return make(1, "Pending settlement", "select", "Which pending settlement did you receive?", { options: buildPendingSettlementOptions(snapshot), placeholder: "Select a pending settlement" });
}

function invalidStepReply(session: GuidedFlowSession, snapshot: HelperPageSnapshotRequest, expected: string): GuidedFlowStepResult {
  const { meta } = stepPrompt(session.action, session.stepIndex, snapshot);
  return {
    reply: makeExplanation(`Please check ${meta.fieldLabel}. ${expected}.`),
    nextSession: session,
    promptMeta: meta,
  };
}

function abortReply(message: string, chips: string[] = []): GuidedFlowStepResult {
  return { reply: makeExplanation(message, chips), nextSession: null, promptMeta: null };
}

function nextStep(session: GuidedFlowSession, updates: Record<string, string>, snapshot: HelperPageSnapshotRequest): GuidedFlowStepResult {
  const updated: GuidedFlowSession = { ...session, stepIndex: session.stepIndex + 1, values: { ...session.values, ...updates } };
  const { meta, message } = stepPrompt(updated.action, updated.stepIndex, snapshot);
  return { reply: makeExplanation(message), nextSession: updated, promptMeta: meta };
}

function finalizeProposal(
  session: GuidedFlowSession,
  snapshot: HelperPageSnapshotRequest,
  rawPayload: Record<string, unknown>,
  previewFields: Array<{ label: string; value: string }>,
  successMessage: string,
): GuidedFlowStepResult {
  const validatorAction = VALIDATOR_ACTION_TYPE[session.action];
  if (!validatorAction) return abortReply("I couldn't build a valid action proposal from those details. Please try again.");
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: validatorAction,
    rawPayload,
    previewFields,
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  if (!validation.ok) return abortReply("I couldn't build a valid action proposal from those details. Please try again.");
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

export function detectGuidedFlowIntent(message: string, pageId: string): GuidedFlowAction | null {
  const trimmed = message.trim().toLowerCase();
  if (!trimmed) return null;
  if (pageId === "expenses") {
    if (/^(add\s+(?:a\s+shared\s+|an?\s+)?expense|new\s+expense)$/.test(trimmed)) return "CREATE_EXPENSE";
    if (/^(add\s+(?:an?\s+)?expense\s+adjustment|add\s+adjustment)$/.test(trimmed)) return "CREATE_EXPENSE_ADJUSTMENT";
  }
  if (pageId === "split-groups" && /^(create\s+(?:a\s+new\s+|a\s+split\s+|a\s+)?group|new\s+group)$/.test(trimmed)) return "CREATE_GROUP";
  if (pageId === "settings") {
    if (/^(add\s+(?:a\s+)?settlement\s+handle|add\s+handle)$/.test(trimmed)) return "ADD_SETTLEMENT_HANDLE";
    if (/^(update\s+(?:user|notification)\s+settings?|user\s+settings?|notification\s+settings?|settings|digest|reminders?)$/.test(trimmed)) return "UPDATE_USER_SETTINGS";
  }
  if (pageId === "dashboard" && /^confirm\s+(?:a\s+)?settlement$/.test(trimmed)) return "CONFIRM_SETTLEMENT";
  return null;
}

export function startGuidedFlow(action: GuidedFlowAction, snapshot: HelperPageSnapshotRequest): GuidedFlowStepResult {
  const needsGroup = action === "CREATE_EXPENSE" || action === "CREATE_EXPENSE_ADJUSTMENT" || action === "CONFIRM_SETTLEMENT";
  if (needsGroup && snapshot.activeGroupStatus === "ARCHIVED") {
    return abortReply("This group is archived and read-only, so changes cannot be proposed while it is archived.");
  }
  if (needsGroup && (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId))) {
    return abortReply("Select a specific split group first so I know which group this action belongs to.");
  }
  if (action === "CREATE_EXPENSE" && snapshot.isCycleLocked) {
    return abortReply("This billing cycle is locked, so new expenses cannot be added directly. You can add an expense adjustment instead.", ["Add an expense adjustment", "Explain locked billing cycles"]);
  }
  if (action === "CREATE_EXPENSE_ADJUSTMENT" && (!snapshot.expenses || snapshot.expenses.length === 0)) {
    return abortReply("There are no expenses loaded in the current view to adjust yet.");
  }
  if (action === "CONFIRM_SETTLEMENT" && !(snapshot.settlements ?? []).some((s) => s.status === "PENDING_CONFIRMATION")) {
    return abortReply("There are no pending settlements in the current page snapshot to confirm.");
  }
  const nextSession: GuidedFlowSession = { action, pageId: snapshot.pageId, stepIndex: 0, values: {} };
  const { meta, message } = stepPrompt(action, 0, snapshot);
  return { reply: makeExplanation(message), nextSession, promptMeta: meta };
}

export function advanceGuidedFlow(session: GuidedFlowSession, input: string, snapshot: HelperPageSnapshotRequest): GuidedFlowStepResult {
  const trimmed = input.trim();
  if (/^(cancel|stop|exit)$/i.test(trimmed)) return abortReply("Cancelled. What would you like to do next?");

  if (session.action === "CREATE_EXPENSE") {
    if (session.stepIndex === 0) return trimmed.length < 2 || trimmed.length > 120 ? invalidStepReply(session, snapshot, "Enter a description between 2 and 120 characters") : nextStep(session, { description: trimmed }, snapshot);
    if (session.stepIndex === 1) {
      const amountCents = parseStrictMinorUnits(trimmed, snapshot.currency, false);
      return amountCents === null ? invalidStepReply(session, snapshot, "Enter a positive amount like 42.50") : nextStep(session, { amountCents: String(amountCents) }, snapshot);
    }
    if (session.stepIndex === 2) {
      const matched = matchOption(trimmed, EXPENSE_CATEGORY_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, "Choose one of the listed categories") : nextStep(session, { category: matched.value, categoryLabel: matched.label }, snapshot);
    }
    const chosenDate = trimmed || todayIso();
    if (!isValidIsoDate(chosenDate)) {
      return invalidStepReply(session, snapshot, "Choose a valid calendar date");
    }
    const amountCents = Number(session.values.amountCents);
    const description = session.values.description ?? "";
    const category = session.values.category ?? "General";
    const groupId = snapshot.activeGroupId ?? "";
    return finalizeProposal(session, snapshot, { groupId, description, category, amountCents, expenseDate: chosenDate }, [
      { label: "Group", value: snapshot.activeGroupName ?? groupId },
      { label: "Description", value: description },
      { label: "Category", value: session.values.categoryLabel ?? category },
      { label: "Amount", value: formatMinorUnits(amountCents, snapshot.currency) },
      { label: "Date", value: chosenDate },
    ], "Review this expense proposal and confirm to save it.");
  }

  if (session.action === "CREATE_EXPENSE_ADJUSTMENT") {
    if (session.stepIndex === 0) {
      const matched = matchOption(trimmed, buildExpenseOptions(snapshot), true);
      return !matched ? invalidStepReply(session, snapshot, "Select one of the listed expenses") : nextStep(session, { expenseId: matched.value }, snapshot);
    }
    if (session.stepIndex === 1) {
      const deltaCents = parseStrictMinorUnits(trimmed, snapshot.currency, true);
      return deltaCents === null ? invalidStepReply(session, snapshot, "Enter a non-zero amount like -5.00 or 12.50") : nextStep(session, { deltaCents: String(deltaCents) }, snapshot);
    }
    if (trimmed.length < 2 || trimmed.length > 120) return invalidStepReply(session, snapshot, "Enter a short reason between 2 and 120 characters");
    const deltaCents = Number(session.values.deltaCents);
    const expenseId = session.values.expenseId ?? "";
    const groupId = snapshot.activeGroupId ?? "";
    const expense = (snapshot.expenses ?? []).find((e) => e.id === expenseId);
    return finalizeProposal(session, snapshot, { groupId, expenseId, reason: trimmed, deltaCents }, [
      { label: "Group", value: snapshot.activeGroupName ?? groupId },
      { label: "Expense", value: expense?.description ?? expenseId },
      { label: "Adjustment", value: formatMinorUnits(deltaCents, snapshot.currency) },
      { label: "Reason", value: trimmed },
    ], "Review this expense adjustment and confirm to save it.");
  }

  if (session.action === "CREATE_GROUP") {
    if (session.stepIndex === 0) return trimmed.length < 1 || trimmed.length > 120 ? invalidStepReply(session, snapshot, "Enter a group name between 1 and 120 characters") : nextStep(session, { name: trimmed }, snapshot);
    if (session.stepIndex === 1) {
      const code = trimmed.toUpperCase();
      return !ISO_CURRENCY_RE.test(code) ? invalidStepReply(session, snapshot, "Choose a 3-letter currency code such as USD or IDR") : nextStep(session, { baseCurrency: code }, snapshot);
    }
    if (session.stepIndex === 2) {
      const matched = matchOption(trimmed, GROUP_CATEGORY_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, "Choose one of the listed categories") : nextStep(session, { category: matched.value }, snapshot);
    }
    if (session.stepIndex === 3) {
      const matched = matchOption(trimmed, SPLIT_MODE_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, "Choose Equal or Custom") : nextStep(session, { splitMode: matched.value }, snapshot);
    }
    const anchor = /^\d{1,2}$/.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isInteger(anchor) || anchor < 1 || anchor > 28) return invalidStepReply(session, snapshot, "Enter a whole number between 1 and 28");
    return finalizeProposal(session, snapshot, {
      name: session.values.name,
      baseCurrency: session.values.baseCurrency,
      category: session.values.category,
      splitMode: session.values.splitMode,
      billingCycleAnchorDay: anchor,
    }, [
      { label: "Name", value: session.values.name ?? "" },
      { label: "Currency", value: session.values.baseCurrency ?? "" },
      { label: "Category", value: session.values.category ?? "" },
      { label: "Split Mode", value: session.values.splitMode ?? "" },
      { label: "Cycle Anchor Day", value: String(anchor) },
    ], "Review this split group proposal and confirm to create it.");
  }

  if (session.action === "ADD_SETTLEMENT_HANDLE") {
    if (session.stepIndex === 0) {
      const matched = matchOption(trimmed, HANDLE_PROVIDER_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, "Choose one of the listed providers") : nextStep(session, { provider: matched.value, providerLabel: matched.label }, snapshot);
    }
    if (trimmed.length < 1 || trimmed.length > 120) return invalidStepReply(session, snapshot, "Enter a handle between 1 and 120 characters");
    return finalizeProposal(session, snapshot, { provider: session.values.provider, handle: trimmed }, [
      { label: "Provider", value: session.values.providerLabel ?? session.values.provider ?? "" },
      { label: "Handle", value: trimmed },
    ], "Review this payout handle proposal and confirm to save it.");
  }

  if (session.action === "UPDATE_USER_SETTINGS") {
    if (session.stepIndex === 0) {
      const matched = matchOption(trimmed, USER_SETTING_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, "Choose one of the listed settings") : nextStep(session, { settingKey: matched.value, settingLabel: matched.label }, snapshot);
    }
    const isTrue = /^(true|yes|on|enable|enabled)$/i.test(trimmed);
    const isFalse = /^(false|no|off|disable|disabled)$/i.test(trimmed);
    if (!isTrue && !isFalse) return invalidStepReply(session, snapshot, "Toggle the switch to On or Off");
    const enabled = isTrue;
    const key = session.values.settingKey ?? "";
    const rawPayload = key === "autoIncludeInExpenses" ? { autoIncludeInExpenses: enabled } : { notificationPrefs: { [key]: enabled } };
    return finalizeProposal(session, snapshot, rawPayload, [
      { label: session.values.settingLabel ?? key, value: enabled ? "Enabled" : "Disabled" },
    ], "Review your settings update and confirm to apply it.");
  }

  const matched = matchOption(trimmed, buildPendingSettlementOptions(snapshot), true);
  if (!matched) return invalidStepReply(session, snapshot, "Select one of the listed pending settlements");
  const target = (snapshot.settlements ?? []).find((s) => s.id === matched.value);
  const groupId = target?.groupId ?? snapshot.activeGroupId ?? "";
  return finalizeProposal(session, snapshot, { groupId, settlementId: matched.value }, [
    { label: "Group", value: snapshot.activeGroupName ?? groupId },
    { label: "Settlement ID", value: matched.value },
    { label: "Amount", value: target ? formatMinorUnits(target.amountCents, snapshot.currency) : "" },
    { label: "Current Status", value: target?.status ?? "PENDING_CONFIRMATION" },
  ], "Review this pending settlement and confirm receipt.");
}
