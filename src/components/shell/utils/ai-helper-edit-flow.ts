import type { HelperChatResource, HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";

export type EditFlowAction =
  | "EDIT_EXPENSE"
  | "EDIT_GROUP"
  | "EDIT_SETTLEMENT_HANDLE";

export type EditInputKind =
  | "text"
  | "number"
  | "amount"
  | "date"
  | "select"
  | "switch"
  | "segmented";

export interface EditFlowOption {
  label: string;
  value: string;
}

export interface EditFlowPromptMeta {
  action: EditFlowAction;
  flowTitle: string;
  stepIndex: number;
  totalSteps: number;
  fieldLabel: string;
  inputKind: EditInputKind;
  options?: EditFlowOption[];
  placeholder?: string;
  min?: number;
  max?: number;
  step?: string;
  switchLabel?: string;
  defaultValue?: string;
}

export interface EditFlowSession {
  action: EditFlowAction;
  pageId: string;
  stepIndex: number;
  values: Record<string, string>;
}

export interface EditFlowStepResult {
  reply: HelperChatResource;
  nextSession: EditFlowSession | null;
  promptMeta: EditFlowPromptMeta | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSITIVE_AMOUNT_RE = /^\$?\s*(\d+)(?:\.(\d{1,2}))?$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "IDR"]);

const EXPENSE_FIELD_OPTIONS: readonly EditFlowOption[] = [
  { label: "Merchant / Description", value: "description" },
  { label: "Amount", value: "amountCents" },
  { label: "Category", value: "category" },
  { label: "Date", value: "expenseDate" },
];

const EXPENSE_CATEGORY_OPTIONS: readonly EditFlowOption[] = [
  { label: "Groceries", value: "Groceries" },
  { label: "Housing & Utilities", value: "Housing & Utilities" },
  { label: "Dining & Social", value: "Dining & Social" },
  { label: "Travel & Fuel", value: "Travel & Fuel" },
  { label: "Supplies & Misc", value: "Supplies & Misc" },
  { label: "Entertainment", value: "Entertainment" },
  { label: "General", value: "General" },
];

const GROUP_FIELD_OPTIONS: readonly EditFlowOption[] = [
  { label: "Group Name", value: "name" },
  { label: "Split Mode", value: "splitMode" },
  { label: "Cycle Reset Day", value: "cycleResetDay" },
];

const GROUP_SPLIT_OPTIONS: readonly EditFlowOption[] = [
  { label: "Equal", value: "EQUAL" },
  { label: "Custom", value: "CUSTOM" },
];

const HANDLE_FIELD_OPTIONS: readonly EditFlowOption[] = [
  { label: "Handle Value", value: "handle" },
  { label: "Display Note", value: "displayNote" },
  { label: "Set as Default", value: "isDefault" },
];

const FLOW_TITLE: Readonly<Record<EditFlowAction, string>> = {
  EDIT_EXPENSE: "Edit expense",
  EDIT_GROUP: "Edit split group",
  EDIT_SETTLEMENT_HANDLE: "Edit settlement handle",
};

function makeReply(
  pageId: HelperPageSnapshotRequest["pageId"],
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

function parsePositiveMinorUnits(raw: string, currency: string | null): number | null {
  const match = raw.trim().replace(/,/g, "").match(POSITIVE_AMOUNT_RE);
  if (!match) return null;
  const whole = Number(match[1]);
  const fracRaw = match[2];
  const isZeroDec = currency ? ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) : false;
  if (isZeroDec && fracRaw && Number(fracRaw) > 0) return null;
  const minor = isZeroDec ? whole : whole * 100 + Number((fracRaw ?? "").padEnd(2, "0").slice(0, 2));
  if (!Number.isSafeInteger(minor) || minor <= 0) return null;
  return minor;
}

function isValidIsoDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function matchOption(input: string, options: readonly EditFlowOption[]): EditFlowOption | null {
  const norm = input.trim().toLowerCase();
  if (!norm) return null;
  return options.find((opt) => opt.value.toLowerCase() === norm || opt.label.toLowerCase() === norm) ?? null;
}

function scoreMatch(haystack: string, query: string): number {
  const h = haystack.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  if (h === q) return 100;
  if (h.startsWith(q)) return 80;
  if (h.includes(q)) return 60;
  const tokens = q.split(/\s+/).filter(Boolean);
  let hits = 0;
  for (const token of tokens) {
    if (h.includes(token)) hits += 20;
  }
  return hits;
}

export function searchTopExpenses(
  query: string,
  snapshot: HelperPageSnapshotRequest,
): { matches: EditFlowOption[]; hadExactMatches: boolean } {
  const expenses = snapshot.expenses ?? [];
  const scored = expenses
    .map((exp) => {
      const amountStr = formatMinorUnits(exp.amountCents, snapshot.currency);
      const haystack = `${exp.description} ${amountStr} ${exp.amountCents / 100}`;
      return { exp, score: scoreMatch(haystack, query) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const chosen = scored.length > 0 ? scored.map((s) => s.exp) : expenses.slice(0, 3);
  return {
    hadExactMatches: scored.length > 0,
    matches: chosen.map((exp) => ({
      label: `${exp.description} (${formatMinorUnits(exp.amountCents, snapshot.currency)})`,
      value: exp.id,
    })),
  };
}

export function searchTopGroups(
  query: string,
  snapshot: HelperPageSnapshotRequest,
): { matches: EditFlowOption[]; hadExactMatches: boolean } {
  const groups = snapshot.groups ?? [];
  const scored = groups
    .map((group) => ({ group, score: scoreMatch(`${group.name} ${group.status}`, query) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const chosen = scored.length > 0 ? scored.map((s) => s.group) : groups.slice(0, 3);
  return {
    hadExactMatches: scored.length > 0,
    matches: chosen.map((group) => ({ label: group.name, value: group.id })),
  };
}

export function searchTopHandles(
  query: string,
  snapshot: HelperPageSnapshotRequest,
): { matches: EditFlowOption[]; hadExactMatches: boolean } {
  const handles = snapshot.settlementHandles ?? [];
  const scored = handles
    .map((item) => ({ item, score: scoreMatch(`${item.provider} ${item.handle}`, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const chosen = scored.length > 0 ? scored.map((s) => s.item) : handles.slice(0, 3);
  return {
    hadExactMatches: scored.length > 0,
    matches: chosen.map((item) => ({ label: `${item.provider} ${item.handle}`, value: item.id })),
  };
}

export function detectEditFlowIntent(message: string, pageId: string): EditFlowAction | null {
  const norm = message.trim().toLowerCase();
  if (!norm) return null;
  if (pageId === "expenses" && /^(edit|update|modify|change)\s+(?:an?\s+|existing\s+)?expense$/.test(norm)) {
    return "EDIT_EXPENSE";
  }
  if (pageId === "split-groups" && /^(edit|update|modify|change)\s+(?:a\s+|existing\s+)?(?:split\s+)?group$/.test(norm)) {
    return "EDIT_GROUP";
  }
  if (pageId === "settings" && /^(edit|update|modify|change)\s+(?:a\s+|existing\s+)?(?:settlement\s+|payout\s+)?handle$/.test(norm)) {
    return "EDIT_SETTLEMENT_HANDLE";
  }
  return null;
}

function makeStepMeta(
  action: EditFlowAction,
  stepIndex: number,
  totalSteps: number,
  fieldLabel: string,
  inputKind: EditInputKind,
  extra?: Partial<Pick<EditFlowPromptMeta, "options" | "placeholder" | "min" | "max" | "step" | "switchLabel" | "defaultValue">>,
): EditFlowPromptMeta {
  return { action, flowTitle: FLOW_TITLE[action], stepIndex, totalSteps, fieldLabel, inputKind, ...extra };
}

export function startEditFlow(action: EditFlowAction, snapshot: HelperPageSnapshotRequest): EditFlowStepResult {
  if (action === "EDIT_EXPENSE") {
    if (snapshot.activeGroupStatus === "ARCHIVED") {
      return { reply: makeReply(snapshot.pageId, "This group is archived and read-only, so expenses cannot be edited right now."), nextSession: null, promptMeta: null };
    }
    if (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId)) {
      return { reply: makeReply(snapshot.pageId, "Select a specific split group first so I know which expense to edit."), nextSession: null, promptMeta: null };
    }
    if (snapshot.isCycleLocked) {
      return { reply: makeReply(snapshot.pageId, "This billing cycle is locked, so existing expenses cannot be edited directly. Add an expense adjustment instead."), nextSession: null, promptMeta: null };
    }
    if (!snapshot.expenses || snapshot.expenses.length === 0) {
      return { reply: makeReply(snapshot.pageId, "There are no expenses in this view to edit yet."), nextSession: null, promptMeta: null };
    }
    const meta = makeStepMeta(action, 0, 4, "Search expense", "text", { placeholder: "Name, category, or amount" });
    return { reply: makeReply(snapshot.pageId, "Which expense would you like to edit? Type a name, category, or amount to search."), nextSession: { action, pageId: snapshot.pageId, stepIndex: 0, values: {} }, promptMeta: meta };
  }

  if (action === "EDIT_GROUP") {
    if (!snapshot.groups || snapshot.groups.length === 0) {
      return { reply: makeReply(snapshot.pageId, "There are no split groups available to edit yet."), nextSession: null, promptMeta: null };
    }
    const meta = makeStepMeta(action, 0, 4, "Search group", "text", { placeholder: "Type a group name" });
    return { reply: makeReply(snapshot.pageId, "Which split group would you like to edit? Type a group name to search."), nextSession: { action, pageId: snapshot.pageId, stepIndex: 0, values: {} }, promptMeta: meta };
  }

  if (!snapshot.settlementHandles || snapshot.settlementHandles.length === 0) {
    return { reply: makeReply(snapshot.pageId, "There are no settlement handles saved yet. Try adding one first."), nextSession: null, promptMeta: null };
  }
  const meta = makeStepMeta(action, 0, 4, "Search handle", "text", { placeholder: "Provider or handle" });
  return { reply: makeReply(snapshot.pageId, "Which settlement handle would you like to edit? Type a provider or handle to search."), nextSession: { action, pageId: snapshot.pageId, stepIndex: 0, values: {} }, promptMeta: meta };
}

function finalizeEditProposal(
  actionType: "UPDATE_EXPENSE" | "UPDATE_GROUP" | "UPDATE_SETTLEMENT_HANDLE",
  snapshot: HelperPageSnapshotRequest,
  rawPayload: Record<string, unknown>,
  previewFields: Array<{ label: string; value: string }>,
  message: string,
): EditFlowStepResult {
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType,
    rawPayload,
    previewFields,
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  if (!validation.ok) {
    return { reply: makeReply(snapshot.pageId, "I could not build a valid update proposal from those details. Please try again."), nextSession: null, promptMeta: null };
  }
  const entry = HELPER_PAGE_REGISTRY[snapshot.pageId];
  return {
    reply: {
      kind: "ACTION_PROPOSAL",
      message,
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

export function advanceEditFlow(
  session: EditFlowSession,
  input: string,
  snapshot: HelperPageSnapshotRequest,
): EditFlowStepResult {
  const trimmed = input.trim();
  if (/^(cancel|stop|exit)$/i.test(trimmed)) {
    return { reply: makeReply(snapshot.pageId, "Cancelled. What would you like to do next?"), nextSession: null, promptMeta: null };
  }

  if (session.action === "EDIT_EXPENSE") {
    if (session.stepIndex === 0) {
      const { matches, hadExactMatches } = searchTopExpenses(trimmed, snapshot);
      const next: EditFlowSession = { ...session, stepIndex: 1, values: { ...session.values, query: trimmed } };
      const msg = hadExactMatches
        ? "Choose the expense you want to update from the top matches."
        : "Nothing matched that search directly. Here are up to 3 recent expenses instead.";
      return { reply: makeReply(snapshot.pageId, msg), nextSession: next, promptMeta: makeStepMeta(session.action, 1, 4, "Choose expense", "select", { options: matches, placeholder: "Select an expense" }) };
    }
    if (session.stepIndex === 1) {
      const options = searchTopExpenses(session.values.query ?? "", snapshot).matches;
      const picked = matchOption(trimmed, options);
      if (!picked) {
        return { reply: makeReply(snapshot.pageId, "Please choose one of the listed expenses."), nextSession: session, promptMeta: makeStepMeta(session.action, 1, 4, "Choose expense", "select", { options, placeholder: "Select an expense" }) };
      }
      const next: EditFlowSession = { ...session, stepIndex: 2, values: { ...session.values, expenseId: picked.value, expenseLabel: picked.label } };
      return { reply: makeReply(snapshot.pageId, "Which field would you like to change?"), nextSession: next, promptMeta: makeStepMeta(session.action, 2, 4, "Field to update", "select", { options: [...EXPENSE_FIELD_OPTIONS], placeholder: "Select a field" }) };
    }
    if (session.stepIndex === 2) {
      const field = matchOption(trimmed, EXPENSE_FIELD_OPTIONS);
      if (!field) {
        return { reply: makeReply(snapshot.pageId, "Choose a field to update: Merchant / Description, Amount, Category, or Date."), nextSession: session, promptMeta: makeStepMeta(session.action, 2, 4, "Field to update", "select", { options: [...EXPENSE_FIELD_OPTIONS], placeholder: "Select a field" }) };
      }
      const next: EditFlowSession = { ...session, stepIndex: 3, values: { ...session.values, field: field.value, fieldLabel: field.label } };
      const meta =
        field.value === "amountCents"
          ? makeStepMeta(session.action, 3, 4, "New amount", "amount", { placeholder: "42.50", step: "0.01", min: 0.01 })
          : field.value === "category"
            ? makeStepMeta(session.action, 3, 4, "New category", "select", { options: [...EXPENSE_CATEGORY_OPTIONS], placeholder: "Select a category" })
            : field.value === "expenseDate"
              ? makeStepMeta(session.action, 3, 4, "New date", "date")
              : makeStepMeta(session.action, 3, 4, "New description", "text", { placeholder: "Enter updated merchant or description" });
      return { reply: makeReply(snapshot.pageId, `Enter the new value for ${field.label}.`), nextSession: next, promptMeta: meta };
    }
    const fieldKey = session.values.field ?? "description";
    const groupId = snapshot.activeGroupId ?? "";
    const expenseId = session.values.expenseId ?? "";
    const targetLabel = session.values.expenseLabel ?? expenseId;
    if (fieldKey === "amountCents") {
      const minor = parsePositiveMinorUnits(trimmed, snapshot.currency);
      if (minor === null) {
        return { reply: makeReply(snapshot.pageId, "Enter a positive amount such as 42.50."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, "New amount", "amount", { placeholder: "42.50", step: "0.01", min: 0.01 }) };
      }
      return finalizeEditProposal("UPDATE_EXPENSE", snapshot, { groupId, expenseId, amountCents: minor }, [{ label: "Expense", value: targetLabel }, { label: "New Amount", value: formatMinorUnits(minor, snapshot.currency) }], "Review this expense update and confirm to save it.");
    }
    if (fieldKey === "category") {
      const cat = matchOption(trimmed, EXPENSE_CATEGORY_OPTIONS);
      if (!cat) {
        return { reply: makeReply(snapshot.pageId, "Choose one of the listed categories."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, "New category", "select", { options: [...EXPENSE_CATEGORY_OPTIONS], placeholder: "Select a category" }) };
      }
      return finalizeEditProposal("UPDATE_EXPENSE", snapshot, { groupId, expenseId, category: cat.value }, [{ label: "Expense", value: targetLabel }, { label: "New Category", value: cat.label }], "Review this expense update and confirm to save it.");
    }
    if (fieldKey === "expenseDate") {
      if (!isValidIsoDate(trimmed)) {
        return { reply: makeReply(snapshot.pageId, "Pick a valid date in YYYY-MM-DD format."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, "New date", "date") };
      }
      return finalizeEditProposal("UPDATE_EXPENSE", snapshot, { groupId, expenseId, expenseDate: trimmed }, [{ label: "Expense", value: targetLabel }, { label: "New Date", value: trimmed }], "Review this expense update and confirm to save it.");
    }
    if (trimmed.length < 1 || trimmed.length > 120) {
      return { reply: makeReply(snapshot.pageId, "Enter a description between 1 and 120 characters."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, "New description", "text", { placeholder: "Enter updated merchant or description" }) };
    }
    return finalizeEditProposal("UPDATE_EXPENSE", snapshot, { groupId, expenseId, description: trimmed }, [{ label: "Expense", value: targetLabel }, { label: "New Description", value: trimmed }], "Review this expense update and confirm to save it.");
  }

  if (session.action === "EDIT_GROUP") {
    if (session.stepIndex === 0) {
      const { matches, hadExactMatches } = searchTopGroups(trimmed, snapshot);
      const next: EditFlowSession = { ...session, stepIndex: 1, values: { ...session.values, query: trimmed } };
      const msg = hadExactMatches
        ? "Choose the split group you want to edit."
        : "Nothing matched that search directly. Here are up to 3 groups instead.";
      return { reply: makeReply(snapshot.pageId, msg), nextSession: next, promptMeta: makeStepMeta(session.action, 1, 4, "Choose group", "select", { options: matches, placeholder: "Select a group" }) };
    }
    if (session.stepIndex === 1) {
      const options = searchTopGroups(session.values.query ?? "", snapshot).matches;
      const picked = matchOption(trimmed, options);
      if (!picked) {
        return { reply: makeReply(snapshot.pageId, "Please choose one of the listed groups."), nextSession: session, promptMeta: makeStepMeta(session.action, 1, 4, "Choose group", "select", { options, placeholder: "Select a group" }) };
      }
      const next: EditFlowSession = { ...session, stepIndex: 2, values: { ...session.values, groupId: picked.value, groupLabel: picked.label } };
      return { reply: makeReply(snapshot.pageId, "Which field would you like to update?"), nextSession: next, promptMeta: makeStepMeta(session.action, 2, 4, "Field to update", "select", { options: [...GROUP_FIELD_OPTIONS], placeholder: "Select a field" }) };
    }
    if (session.stepIndex === 2) {
      const field = matchOption(trimmed, GROUP_FIELD_OPTIONS);
      if (!field) {
        return { reply: makeReply(snapshot.pageId, "Choose Group Name, Split Mode, or Cycle Reset Day."), nextSession: session, promptMeta: makeStepMeta(session.action, 2, 4, "Field to update", "select", { options: [...GROUP_FIELD_OPTIONS], placeholder: "Select a field" }) };
      }
      const next: EditFlowSession = { ...session, stepIndex: 3, values: { ...session.values, field: field.value, fieldLabel: field.label } };
      const meta =
        field.value === "splitMode"
          ? makeStepMeta(session.action, 3, 4, "New split mode", "segmented", { options: [...GROUP_SPLIT_OPTIONS], defaultValue: "EQUAL" })
          : field.value === "cycleResetDay"
            ? makeStepMeta(session.action, 3, 4, "New cycle reset day", "number", { min: 1, max: 28, step: "1", placeholder: "1 to 28" })
            : makeStepMeta(session.action, 3, 4, "New group name", "text", { placeholder: "Enter new group name" });
      return { reply: makeReply(snapshot.pageId, `Choose the new value for ${field.label}.`), nextSession: next, promptMeta: meta };
    }
    const fieldKey = session.values.field ?? "name";
    const groupId = session.values.groupId ?? "";
    const groupLabel = session.values.groupLabel ?? groupId;
    if (fieldKey === "splitMode") {
      const mode = matchOption(trimmed, GROUP_SPLIT_OPTIONS);
      if (!mode) {
        return { reply: makeReply(snapshot.pageId, "Choose Equal or Custom."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, "New split mode", "segmented", { options: [...GROUP_SPLIT_OPTIONS], defaultValue: "EQUAL" }) };
      }
      return finalizeEditProposal("UPDATE_GROUP", snapshot, { groupId, splitMode: mode.value }, [{ label: "Group", value: groupLabel }, { label: "Split Mode", value: mode.label }], "Review this group update and confirm to save it.");
    }
    if (fieldKey === "cycleResetDay") {
      const day = /^\d{1,2}$/.test(trimmed) ? Number(trimmed) : NaN;
      if (!Number.isInteger(day) || day < 1 || day > 28) {
        return { reply: makeReply(snapshot.pageId, "Enter a whole number between 1 and 28."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, "New cycle reset day", "number", { min: 1, max: 28, step: "1", placeholder: "1 to 28" }) };
      }
      return finalizeEditProposal("UPDATE_GROUP", snapshot, { groupId, cycleResetDay: day }, [{ label: "Group", value: groupLabel }, { label: "Cycle Reset Day", value: String(day) }], "Review this group update and confirm to save it.");
    }
    if (trimmed.length < 1 || trimmed.length > 120) {
      return { reply: makeReply(snapshot.pageId, "Enter a group name between 1 and 120 characters."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, "New group name", "text", { placeholder: "Enter new group name" }) };
    }
    return finalizeEditProposal("UPDATE_GROUP", snapshot, { groupId, name: trimmed }, [{ label: "Group", value: groupLabel }, { label: "New Name", value: trimmed }], "Review this group update and confirm to save it.");
  }

  // EDIT_SETTLEMENT_HANDLE
  if (session.stepIndex === 0) {
    const { matches, hadExactMatches } = searchTopHandles(trimmed, snapshot);
    const next: EditFlowSession = { ...session, stepIndex: 1, values: { ...session.values, query: trimmed } };
    const msg = hadExactMatches
      ? "Choose the settlement handle you want to update."
      : "Nothing matched that search directly. Here are up to 3 saved handles instead.";
    return { reply: makeReply(snapshot.pageId, msg), nextSession: next, promptMeta: makeStepMeta(session.action, 1, 4, "Choose handle", "select", { options: matches, placeholder: "Select a handle" }) };
  }
  if (session.stepIndex === 1) {
    const options = searchTopHandles(session.values.query ?? "", snapshot).matches;
    const picked = matchOption(trimmed, options);
    if (!picked) {
      return { reply: makeReply(snapshot.pageId, "Please choose one of the listed handles."), nextSession: session, promptMeta: makeStepMeta(session.action, 1, 4, "Choose handle", "select", { options, placeholder: "Select a handle" }) };
    }
    const next: EditFlowSession = { ...session, stepIndex: 2, values: { ...session.values, handleId: picked.value, handleLabel: picked.label } };
    return { reply: makeReply(snapshot.pageId, "Which field would you like to update?"), nextSession: next, promptMeta: makeStepMeta(session.action, 2, 4, "Field to update", "select", { options: [...HANDLE_FIELD_OPTIONS], placeholder: "Select a field" }) };
  }
  if (session.stepIndex === 2) {
    const field = matchOption(trimmed, HANDLE_FIELD_OPTIONS);
    if (!field) {
      return { reply: makeReply(snapshot.pageId, "Choose Handle Value, Display Note, or Set as Default."), nextSession: session, promptMeta: makeStepMeta(session.action, 2, 4, "Field to update", "select", { options: [...HANDLE_FIELD_OPTIONS], placeholder: "Select a field" }) };
    }
    const next: EditFlowSession = { ...session, stepIndex: 3, values: { ...session.values, field: field.value, fieldLabel: field.label } };
    const meta =
      field.value === "isDefault"
        ? makeStepMeta(session.action, 3, 4, "Default handle", "switch", { switchLabel: "Use as default handle", defaultValue: "true" })
        : makeStepMeta(session.action, 3, 4, field.label, "text", { placeholder: field.value === "handle" ? "@name or account" : "Short note" });
    return { reply: makeReply(snapshot.pageId, `Enter the new value for ${field.label}.`), nextSession: next, promptMeta: meta };
  }
  const fieldKey = session.values.field ?? "handle";
  const handleId = session.values.handleId ?? "";
  const handleLabel = session.values.handleLabel ?? handleId;
  if (fieldKey === "isDefault") {
    const isDefault = /^(true|yes|on|enable|enabled)$/i.test(trimmed);
    return finalizeEditProposal("UPDATE_SETTLEMENT_HANDLE", snapshot, { handleId, isDefault }, [{ label: "Handle", value: handleLabel }, { label: "Default", value: isDefault ? "Yes" : "No" }], "Review this handle update and confirm to save it.");
  }
  if (trimmed.length < 1 || trimmed.length > 120) {
    return { reply: makeReply(snapshot.pageId, "Enter a value between 1 and 120 characters."), nextSession: session, promptMeta: makeStepMeta(session.action, 3, 4, session.values.fieldLabel ?? "Value", "text", { placeholder: "Enter value" }) };
  }
  const payload = fieldKey === "displayNote" ? { handleId, displayNote: trimmed } : { handleId, handle: trimmed };
  return finalizeEditProposal("UPDATE_SETTLEMENT_HANDLE", snapshot, payload, [{ label: "Handle", value: handleLabel }, { label: session.values.fieldLabel ?? "Value", value: trimmed }], "Review this handle update and confirm to save it.");
}
