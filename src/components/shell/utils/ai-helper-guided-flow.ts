import type { HelperChatResource, HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";

export type GuidedFlowAction =
  | "CREATE_EXPENSE"
  | "CREATE_EXPENSE_ADJUSTMENT"
  | "CREATE_GROUP"
  | "ADD_SETTLEMENT_HANDLE"
  | "UPDATE_USER_SETTINGS"
  | "CONFIRM_SETTLEMENT";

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
  inputKind: "text" | "amount" | "select";
  options?: GuidedFlowOption[];
  placeholder?: string;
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
  { label: "Percentage", value: "PERCENTAGE" },
  { label: "Shares", value: "SHARES" },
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

const BOOL_OPTIONS: readonly GuidedFlowOption[] = [
  { label: "Enable", value: "true" },
  { label: "Disable", value: "false" },
];

const FLOW_TITLE: Readonly<Record<GuidedFlowAction, string>> = {
  CREATE_EXPENSE: "Add shared expense",
  CREATE_EXPENSE_ADJUSTMENT: "Add expense adjustment",
  CREATE_GROUP: "Create split group",
  ADD_SETTLEMENT_HANDLE: "Add settlement handle",
  UPDATE_USER_SETTINGS: "Update user settings",
  CONFIRM_SETTLEMENT: "Confirm settlement",
};

const VALIDATOR_ACTION_TYPE: Readonly<Record<GuidedFlowAction, string>> = {
  CREATE_EXPENSE: "CREATE_EXPENSE",
  CREATE_EXPENSE_ADJUSTMENT: "ADD_EXPENSE_ADJUSTMENT",
  CREATE_GROUP: "CREATE_GROUP",
  ADD_SETTLEMENT_HANDLE: "ADD_SETTLEMENT_HANDLE",
  UPDATE_USER_SETTINGS: "UPDATE_USER_SETTINGS",
  CONFIRM_SETTLEMENT: "CONFIRM_SETTLEMENT",
};

function makeExplanation(
  pageId: HelperPageSnapshotRequest["pageId"],
  message: string,
  followUpChips?: string[],
): HelperChatResource {
  const entry = HELPER_PAGE_REGISTRY[pageId];
  return {
    kind: "EXPLANATION",
    message,
    capabilities: [...entry.capabilities],
    followUpChips: followUpChips ?? [...entry.quickChips],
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
  return (snapshot.expenses ?? []).slice(0, 8).map((exp, idx) => ({
    label: `${idx + 1}. ${exp.description} (${formatMinorUnits(exp.amountCents, snapshot.currency)})`,
    value: exp.id,
  }));
}

function buildPendingSettlementOptions(snapshot: HelperPageSnapshotRequest): GuidedFlowOption[] {
  return (snapshot.settlements ?? [])
    .filter((s) => s.status === "PENDING_CONFIRMATION")
    .slice(0, 8)
    .map((s, idx) => ({
      label: `${idx + 1}. ${formatMinorUnits(s.amountCents, snapshot.currency)} (${s.id.slice(0, 8)})`,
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
    inputKind: GuidedFlowPromptMeta["inputKind"],
    message: string,
    options?: readonly GuidedFlowOption[],
    placeholder?: string,
  ) => ({
    meta: { action, flowTitle, stepIndex, totalSteps, fieldLabel, inputKind, ...(options ? { options: [...options] } : {}), ...(placeholder ? { placeholder } : {}) },
    message,
  });

  if (action === "CREATE_EXPENSE") {
    if (stepIndex === 0) return make(3, "Merchant / Description *", "text", "Let's add a shared expense. Step 1 of 3 — What is the Merchant / Description*?", undefined, "e.g. Trader Joe's groceries");
    if (stepIndex === 1) return make(3, "Amount *", "amount", `Step 2 of 3 — What is the total Amount* (${snapshot.currency ?? "USD"})?`, undefined, "e.g. 42.50");
    return make(3, "Category *", "select", "Step 3 of 3 — Choose a Category* for this expense.", EXPENSE_CATEGORY_OPTIONS, "Select or type a category");
  }
  if (action === "CREATE_EXPENSE_ADJUSTMENT") {
    if (stepIndex === 0) return make(3, "Target Expense *", "select", "Let's add an expense adjustment. Step 1 of 3 — Which expense should be adjusted*?", buildExpenseOptions(snapshot), "Select an expense");
    if (stepIndex === 1) return make(3, "Adjustment Amount *", "amount", "Step 2 of 3 — Enter the non-zero adjustment amount* (use - for a credit, e.g. -5.00 or 12.50).", undefined, "e.g. -5.00 or 12.50");
    return make(3, "Reason *", "text", "Step 3 of 3 — What is the Reason* for this adjustment?", undefined, "e.g. Returned damaged item");
  }
  if (action === "CREATE_GROUP") {
    if (stepIndex === 0) return make(5, "Group Name *", "text", "Let's create a split group. Step 1 of 5 — What is the Group Name*?", undefined, "e.g. Bali Trip");
    if (stepIndex === 1) return make(5, "Currency *", "select", "Step 2 of 5 — Choose a 3-letter Currency* code.", CURRENCY_OPTIONS, "e.g. USD");
    if (stepIndex === 2) return make(5, "Category *", "select", "Step 3 of 5 — Choose a group Category*.", GROUP_CATEGORY_OPTIONS, "Select a category");
    if (stepIndex === 3) return make(5, "Split Mode *", "select", "Step 4 of 5 — Choose the default Split Mode*.", SPLIT_MODE_OPTIONS, "Select a split mode");
    return make(5, "Billing Cycle Anchor Day *", "text", "Step 5 of 5 — Enter the billing cycle anchor day* (integer 1–28).", undefined, "e.g. 1");
  }
  if (action === "ADD_SETTLEMENT_HANDLE") {
    if (stepIndex === 0) return make(2, "Provider *", "select", "Let's add a settlement handle. Step 1 of 2 — Choose a Provider*.", HANDLE_PROVIDER_OPTIONS, "Select a provider");
    return make(2, "Handle / Account *", "text", "Step 2 of 2 — Enter your Handle / Account* value.", undefined, "e.g. @alex-smith");
  }
  if (action === "UPDATE_USER_SETTINGS") {
    if (stepIndex === 0) return make(2, "Setting *", "select", "Let's update your settings. Step 1 of 2 — Which Setting* would you like to change?", USER_SETTING_OPTIONS, "Select a setting");
    return make(2, "Value *", "select", "Step 2 of 2 — Choose Enable or Disable*.", BOOL_OPTIONS, "Enable or Disable");
  }
  return make(1, "Pending Settlement *", "select", "Let's confirm a settlement. Step 1 of 1 — Which pending settlement* did you receive?", buildPendingSettlementOptions(snapshot), "Select a pending settlement");
}

function invalidStepReply(session: GuidedFlowSession, snapshot: HelperPageSnapshotRequest, expected: string): GuidedFlowStepResult {
  const { meta } = stepPrompt(session.action, session.stepIndex, snapshot);
  return {
    reply: makeExplanation(snapshot.pageId, `I couldn't understand that input for ${meta.fieldLabel}. ${expected}. Or type 'cancel' to exit.`, ["Cancel"]),
    nextSession: session,
    promptMeta: meta,
  };
}

function abortReply(snapshot: HelperPageSnapshotRequest, message: string, chips?: string[]): GuidedFlowStepResult {
  return { reply: makeExplanation(snapshot.pageId, message, chips), nextSession: null, promptMeta: null };
}

function nextStep(session: GuidedFlowSession, updates: Record<string, string>, snapshot: HelperPageSnapshotRequest): GuidedFlowStepResult {
  const updated: GuidedFlowSession = { ...session, stepIndex: session.stepIndex + 1, values: { ...session.values, ...updates } };
  const { meta, message } = stepPrompt(updated.action, updated.stepIndex, snapshot);
  return { reply: makeExplanation(snapshot.pageId, message, ["Cancel"]), nextSession: updated, promptMeta: meta };
}

function finalizeProposal(
  session: GuidedFlowSession,
  snapshot: HelperPageSnapshotRequest,
  rawPayload: Record<string, unknown>,
  previewFields: Array<{ label: string; value: string }>,
  successMessage: string,
): GuidedFlowStepResult {
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: VALIDATOR_ACTION_TYPE[session.action],
    rawPayload,
    previewFields,
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  if (!validation.ok) return abortReply(snapshot, "I couldn't build a valid action proposal from those details. Please try again.");
  const entry = HELPER_PAGE_REGISTRY[snapshot.pageId];
  return {
    reply: {
      kind: "ACTION_PROPOSAL",
      message: successMessage,
      capabilities: [...entry.capabilities],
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
    return abortReply(snapshot, "This group is archived and read-only, so changes cannot be proposed while it is archived.");
  }
  if (needsGroup && (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId))) {
    return abortReply(snapshot, "Select a specific split group first so I know which group this action belongs to.");
  }
  if (action === "CREATE_EXPENSE" && snapshot.isCycleLocked) {
    return abortReply(snapshot, "This billing cycle is locked, so new expenses cannot be added directly. You can add an expense adjustment instead.", ["Add an expense adjustment", "Explain locked billing cycles"]);
  }
  if (action === "CREATE_EXPENSE_ADJUSTMENT" && (!snapshot.expenses || snapshot.expenses.length === 0)) {
    return abortReply(snapshot, "There are no expenses loaded in the current view to adjust yet.");
  }
  if (action === "CONFIRM_SETTLEMENT" && !(snapshot.settlements ?? []).some((s) => s.status === "PENDING_CONFIRMATION")) {
    return abortReply(snapshot, "There are no pending settlements in the current page snapshot to confirm.");
  }
  const nextSession: GuidedFlowSession = { action, pageId: snapshot.pageId, stepIndex: 0, values: {} };
  const { meta, message } = stepPrompt(action, 0, snapshot);
  return { reply: makeExplanation(snapshot.pageId, message, ["Cancel"]), nextSession, promptMeta: meta };
}

export function advanceGuidedFlow(session: GuidedFlowSession, input: string, snapshot: HelperPageSnapshotRequest): GuidedFlowStepResult {
  const trimmed = input.trim();
  if (/^(cancel|stop|exit)$/i.test(trimmed)) return abortReply(snapshot, "Cancelled. What would you like to do next?");

  if (session.action === "CREATE_EXPENSE") {
    if (session.stepIndex === 0) return trimmed.length < 2 || trimmed.length > 120 ? invalidStepReply(session, snapshot, "Enter a description between 2 and 120 characters") : nextStep(session, { description: trimmed }, snapshot);
    if (session.stepIndex === 1) {
      const amountCents = parseStrictMinorUnits(trimmed, snapshot.currency, false);
      return amountCents === null ? invalidStepReply(session, snapshot, "Enter a positive amount like 42.50 or $42.50") : nextStep(session, { amountCents: String(amountCents) }, snapshot);
    }
    const matched = matchOption(trimmed, EXPENSE_CATEGORY_OPTIONS);
    if (!matched) return invalidStepReply(session, snapshot, `Choose one of: ${EXPENSE_CATEGORY_OPTIONS.map((o) => o.label).join(", ")}`);
    const amountCents = Number(session.values.amountCents);
    const description = session.values.description ?? "";
    const groupId = snapshot.activeGroupId ?? "";
    return finalizeProposal(session, snapshot, { groupId, description, category: matched.value, amountCents }, [
      { label: "Group", value: snapshot.activeGroupName ?? groupId },
      { label: "Description", value: description },
      { label: "Category", value: matched.label },
      { label: "Amount", value: formatMinorUnits(amountCents, snapshot.currency) },
    ], "Review this expense proposal and confirm to save it.");
  }

  if (session.action === "CREATE_EXPENSE_ADJUSTMENT") {
    if (session.stepIndex === 0) {
      const matched = matchOption(trimmed, buildExpenseOptions(snapshot), true);
      return !matched ? invalidStepReply(session, snapshot, "Select one of the listed expenses (or enter its number/ID)") : nextStep(session, { expenseId: matched.value }, snapshot);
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
      return !ISO_CURRENCY_RE.test(code) ? invalidStepReply(session, snapshot, "Enter a 3-letter ISO currency code such as USD, IDR, EUR, GBP, or SGD") : nextStep(session, { baseCurrency: code }, snapshot);
    }
    if (session.stepIndex === 2) {
      const matched = matchOption(trimmed, GROUP_CATEGORY_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, `Choose one of: ${GROUP_CATEGORY_OPTIONS.map((o) => o.label).join(", ")}`) : nextStep(session, { category: matched.value }, snapshot);
    }
    if (session.stepIndex === 3) {
      const matched = matchOption(trimmed, SPLIT_MODE_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, `Choose one of: ${SPLIT_MODE_OPTIONS.map((o) => o.label).join(", ")}`) : nextStep(session, { splitMode: matched.value }, snapshot);
    }
    const anchor = /^\d{1,2}$/.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isInteger(anchor) || anchor < 1 || anchor > 28) return invalidStepReply(session, snapshot, "Enter an integer day between 1 and 28");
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
      return !matched ? invalidStepReply(session, snapshot, `Choose one of: ${HANDLE_PROVIDER_OPTIONS.map((o) => o.label).join(", ")}`) : nextStep(session, { provider: matched.value, providerLabel: matched.label }, snapshot);
    }
    if (trimmed.length < 1 || trimmed.length > 120) return invalidStepReply(session, snapshot, "Enter a non-empty handle or account (1–120 characters)");
    return finalizeProposal(session, snapshot, { provider: session.values.provider, handle: trimmed }, [
      { label: "Provider", value: session.values.providerLabel ?? session.values.provider ?? "" },
      { label: "Handle", value: trimmed },
    ], "Review this payout handle proposal and confirm to save it.");
  }

  if (session.action === "UPDATE_USER_SETTINGS") {
    if (session.stepIndex === 0) {
      const matched = matchOption(trimmed, USER_SETTING_OPTIONS);
      return !matched ? invalidStepReply(session, snapshot, `Choose one of: ${USER_SETTING_OPTIONS.map((o) => o.label).join(", ")}`) : nextStep(session, { settingKey: matched.value, settingLabel: matched.label }, snapshot);
    }
    const matchedBool = matchOption(trimmed, BOOL_OPTIONS);
    if (!matchedBool) return invalidStepReply(session, snapshot, "Choose Enable or Disable");
    const enabled = matchedBool.value === "true";
    const key = session.values.settingKey ?? "";
    const rawPayload = key === "autoIncludeInExpenses" ? { autoIncludeInExpenses: enabled } : { notificationPrefs: { [key]: enabled } };
    return finalizeProposal(session, snapshot, rawPayload, [
      { label: session.values.settingLabel ?? key, value: enabled ? "Enabled" : "Disabled" },
    ], "Review your settings update and confirm to apply it.");
  }

  const matched = matchOption(trimmed, buildPendingSettlementOptions(snapshot), true);
  if (!matched) return invalidStepReply(session, snapshot, "Select one of the listed pending settlements (or enter its number/ID)");
  const target = (snapshot.settlements ?? []).find((s) => s.id === matched.value);
  const groupId = target?.groupId ?? snapshot.activeGroupId ?? "";
  return finalizeProposal(session, snapshot, { groupId, settlementId: matched.value }, [
    { label: "Group", value: snapshot.activeGroupName ?? groupId },
    { label: "Settlement ID", value: matched.value },
    { label: "Amount", value: target ? formatMinorUnits(target.amountCents, snapshot.currency) : "" },
    { label: "Current Status", value: target?.status ?? "PENDING_CONFIRMATION" },
  ], "Review this pending settlement and confirm receipt.");
}
