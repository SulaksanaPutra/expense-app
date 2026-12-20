import type {
  HelperChatRequest,
  HelperChatResource,
  HelperPageSnapshotRequest,
  HelperRedirectProposalResource,
} from "@/dto/ai-helper";
import { isDangerZoneAction } from "@/utils/ai-helper-action-registry";
import { HELPER_PAGE_REGISTRY, buildHelperRedirectProposal } from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import {
  advanceGuidedFlow,
  detectGuidedFlowIntent,
  startGuidedFlow,
  type GuidedFlowSession,
  type GuidedFlowStepResult,
} from "./ai-helper-guided-flow";

type HelperOperationalPageId = HelperPageSnapshotRequest["pageId"];
type HelperPageId = HelperRedirectProposalResource["targetPageId"];

const PAGE_ID = { DASHBOARD: "dashboard", EXPENSES: "expenses", SPLIT_GROUPS: "split-groups", SETTINGS: "settings", REPORTS: "reports" } as const;
const ACTION_TYPE = {
  CONFIRM_SETTLEMENT: "CONFIRM_SETTLEMENT",
  CREATE_EXPENSE: "CREATE_EXPENSE",
  CREATE_GROUP: "CREATE_GROUP",
  UPDATE_USER_SETTINGS: "UPDATE_USER_SETTINGS",
  ADD_SETTLEMENT_HANDLE: "ADD_SETTLEMENT_HANDLE",
} as const;

const EXPENSE_CATEGORY = {
  GROCERIES: "Groceries",
  HOUSING_UTILITIES: "Housing & Utilities",
  DINING_SOCIAL: "Dining & Social",
  TRAVEL_FUEL: "Travel & Fuel",
  SUPPLIES_MISC: "Supplies & Misc",
  ENTERTAINMENT: "Entertainment",
  GENERAL: "General",
} as const;
const GROUP_CATEGORY = { HOME: "HOME", TRIP: "TRIP", DINING: "DINING", UTILITIES: "UTILITIES", OTHER: "OTHER" } as const;
const SPLIT_METHOD = { EQUAL: "EQUAL", PERCENTAGE: "PERCENTAGE", EXACT: "EXACT", SHARES: "SHARES" } as const;
const SPLIT_MODE = { EQUAL: "EQUAL", PERCENTAGE: "PERCENTAGE", SHARES: "SHARES", CUSTOM: "CUSTOM" } as const;
const HANDLE_PROVIDER = { VENMO: "VENMO", ZELLE: "ZELLE", CASH_APP: "CASH_APP", PAYPAL: "PAYPAL", WISE: "WISE", REVOLUT: "REVOLUT", BANK_TRANSFER: "BANK_TRANSFER", CUSTOM: "CUSTOM" } as const;

const MESSAGES = {
  DANGER_ZONE_DECLINE: "Destructive danger-zone operations (deleting accounts, groups, or expenses, removing members, or revoking sessions) cannot be run through the AI helper. Use the dedicated controls in the app instead.",
  REPORTS_REDIRECT_REASON: "Analytics, spending breakdowns, and exportable reports are on the Reports page.",
  REPORTS_REDIRECT_MESSAGE: "You can view spending breakdowns and export printable or CSV reports on the Reports page.",
  ADMIN_ROLE_DECLINE: "That action requires an Admin role in this group. Your current role is Member, so please ask a group Admin to perform it.",
  ARCHIVED_GROUP_DECLINE: "This group is archived and read-only, so changes cannot be proposed while it is archived.",
  LOCKED_EXPENSE_DECLINE: "This billing cycle is locked, so existing expenses cannot be edited directly. You can add an offsetting ExpenseAdjustment instead.",
  UNRECOGNIZED_FALLBACK: "I couldn't understand that request in internal helper mode. Try one of the quick actions below or ask me to explain this page.",
} as const;

const REPORT_RE = /\b(report|reports|export\s+(?:csv|pdf)|download\s+(?:csv|pdf|report)|monthly\s+summary|spending\s+chart|analytics|category\s+breakdown|export\s+expenses)\b/i;
const DANGER_ZONE_RE = /\b(delete\s+(?:my\s+)?account|remove\s+(?:my\s+)?account|hard[\s-]?delete|delete\s+(?:the\s+|this\s+)?group|delete\s+(?:the\s+|this\s+)?expense|remove\s+(?:a\s+|this\s+)?member|kick\s+member|revoke\s+(?:all\s+|other\s+)?sessions?)\b/i;
const ADMIN_ACTION_RE = /\b(close\s+(?:the\s+|this\s+)?(?:billing\s+)?cycle|update\s+group\s+settings|change\s+group\s+settings|rename\s+(?:the\s+|this\s+)?group|update\s+(?:the\s+|this\s+)?group|invite\s+(?:a\s+)?(?:new\s+)?member|send\s+(?:an?\s+)?invite)\b/i;
const MUTATION_RE = /\b(add|create|record|confirm|send|update|edit|change|close|invite|adjust|modify|set)\b/i;
const EXPENSE_EDIT_RE = /\b(edit|update|change|modify|fix)\s+(?:[^\s]+\s+){0,5}expenses?\b/i;
const EXPENSE_ADJUSTMENT_RE = /\b(adjustment|adjust|offset)\b/i;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const EXPLAIN_RE = /\b(explain|what\s+is\s+this|what\s+can\s+i\s+do|overview|summary|summarize|help|guide|kpi|totals?|balance|balances)\b/i;
const CREATE_EXPENSE_RE = /\b(add|create|log|record|new)\s+(?:an?\s+|shared\s+)?expense\b/i;
const CREATE_GROUP_RE = /\b(create|new|start|make)\s+(?:an?\s+|split\s+)?group\b/i;
const ADD_HANDLE_RE = /\b(add|create|new|save|register)\s+(?:an?\s+|payout\s+|settlement\s+)?handle\b/i;
const UPDATE_SETTINGS_RE = /\b(update|change|set|enable|disable|turn\s+on|turn\s+off)\s+(?:my\s+)?(?:user\s+)?(?:settings?|notification|auto[\s-]?include|default\s+split|reminder|digest|sms)\b/i;
const CONFIRM_SETTLEMENT_RE = /\bconfirm\s+(?:the\s+|a\s+|pending\s+)?settlement\b/i;
const SETTLEMENT_INTENT_RE = /\b(record\s+(?:a\s+)?settlement|confirm\s+(?:a\s+)?settlement|send\s+(?:a\s+)?(?:payment\s+)?reminder)\b/i;
const EXPENSE_INTENT_RE = /\b(add|create|log|edit|update)\s+(?:an?\s+|shared\s+)?expense|expense\s+adjustment\b/i;
const GROUP_INTENT_RE = /\b(create\s+(?:a\s+|new\s+)?(?:split\s+)?group|invite\s+(?:a\s+)?member|close\s+(?:the\s+|this\s+)?(?:billing\s+)?cycle|group\s+settings?)\b/i;
const SETTINGS_INTENT_RE = /\b(settlement\s+handle|payout\s+handle|notification\s+settings?|user\s+settings?|default\s+split\s+method)\b/i;

const CATEGORY_KEYWORDS = [
  { category: EXPENSE_CATEGORY.GROCERIES, pattern: /\b(grocer(?:y|ies)|supermarket|market|produce|costco|walmart|trader\s+joe)\b/i },
  { category: EXPENSE_CATEGORY.HOUSING_UTILITIES, pattern: /\b(rent|electric(?:ity)?|water|gas|internet|wifi|utility|utilities|hoa|lease|power)\b/i },
  { category: EXPENSE_CATEGORY.DINING_SOCIAL, pattern: /\b(dinner|lunch|breakfast|brunch|coffee|restaurant|bar|drinks|pizza|sushi|cafe|meal|food)\b/i },
  { category: EXPENSE_CATEGORY.TRAVEL_FUEL, pattern: /\b(flight|hotel|uber|lyft|taxi|train|bus|fuel|petrol|toll|parking|airbnb|trip|travel)\b/i },
  { category: EXPENSE_CATEGORY.ENTERTAINMENT, pattern: /\b(movie|cinema|concert|ticket|streaming|netflix|spotify|game|show|museum)\b/i },
  { category: EXPENSE_CATEGORY.SUPPLIES_MISC, pattern: /\b(supplies|detergent|soap|paper\s+towels|toilet\s+paper|hardware|cleaning|misc)\b/i },
] as const;

const HANDLE_PROVIDER_KEYWORDS = [
  { provider: HANDLE_PROVIDER.VENMO, pattern: /\bvenmo\b/i },
  { provider: HANDLE_PROVIDER.ZELLE, pattern: /\bzelle\b/i },
  { provider: HANDLE_PROVIDER.CASH_APP, pattern: /\bcash\s*app\b/i },
  { provider: HANDLE_PROVIDER.PAYPAL, pattern: /\bpaypal\b/i },
  { provider: HANDLE_PROVIDER.WISE, pattern: /\bwise\b/i },
  { provider: HANDLE_PROVIDER.REVOLUT, pattern: /\brevolut\b/i },
  { provider: HANDLE_PROVIDER.BANK_TRANSFER, pattern: /\bbank(?:\s+transfer)?\b/i },
  { provider: HANDLE_PROVIDER.CUSTOM, pattern: /\bcustom\b/i },
] as const;

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "IDR"]);
const wrapReply = (reply: HelperChatResource): GuidedFlowStepResult => ({ reply, nextSession: null, promptMeta: null });

function makeExplanation(pageId: HelperOperationalPageId, message: string, followUpChips?: string[]): HelperChatResource {
  const entry = HELPER_PAGE_REGISTRY[pageId];
  return {
    kind: "EXPLANATION",
    message,
    capabilities: [...entry.capabilities],
    followUpChips: followUpChips && followUpChips.length > 0 ? followUpChips : [...entry.quickChips],
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal: null,
  };
}

function makeRedirect(pageId: HelperOperationalPageId, message: string, redirectProposal: HelperRedirectProposalResource): HelperChatResource {
  const entry = HELPER_PAGE_REGISTRY[pageId];
  return { kind: "REDIRECT_PROPOSAL", message, capabilities: [...entry.capabilities], followUpChips: [...entry.quickChips], actionProposal: null, actionPreviewFields: [], redirectProposal };
}

function makeProposalResponse(
  pageId: HelperOperationalPageId,
  message: string,
  proposal: {
    actionType: NonNullable<HelperChatResource["actionProposal"]>["actionType"];
    title: string;
    targetMethod: NonNullable<HelperChatResource["actionProposal"]>["targetMethod"];
    targetEndpoint: string;
    confirmLabel: string;
    payloadJson: string;
    previewFields: Array<{ label: string; value: string }>;
  },
): HelperChatResource {
  const entry = HELPER_PAGE_REGISTRY[pageId];
  return {
    kind: "ACTION_PROPOSAL",
    message,
    capabilities: [...entry.capabilities],
    followUpChips: [...entry.quickChips],
    actionProposal: {
      actionType: proposal.actionType,
      title: proposal.title,
      targetMethod: proposal.targetMethod,
      targetEndpoint: proposal.targetEndpoint,
      confirmLabel: proposal.confirmLabel,
      payloadJson: proposal.payloadJson,
    },
    actionPreviewFields: proposal.previewFields,
    redirectProposal: null,
  };
}

function parseMinorUnits(rawText: string, currency: string | null): { amountCents: number; displayAmount: string } | null {
  const match = rawText.match(/(?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\b/i);
  if (!match) return null;
  const wholePart = (match[1] ?? "").replace(/,/g, "");
  if (!/^\d+$/.test(wholePart)) return null;
  const isZeroDec = currency ? ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) : false;
  const wholeValue = Number(wholePart);
  const paddedFrac = (match[2] ?? "").padEnd(2, "0").slice(0, 2);
  const amountCents = isZeroDec ? wholeValue : wholeValue * 100 + Number(paddedFrac);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return null;
  const displayAmount = isZeroDec ? `${currency ? `${currency} ` : ""}${wholeValue}` : `${currency ? `${currency} ` : "$"}${wholeValue}.${paddedFrac}`;
  return { amountCents, displayAmount };
}

function formatMinorUnits(amountCents: number, currency: string | null): string {
  const upper = currency?.toUpperCase() ?? "USD";
  if (ZERO_DECIMAL_CURRENCIES.has(upper)) return `${upper} ${amountCents}`;
  const abs = Math.abs(amountCents);
  return `${amountCents < 0 ? "-" : ""}${upper} ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

const extractQuotedText = (message: string): string | null => message.match(/["“]([^"”]{1,120})["”]/)?.[1]?.trim() || null;

function formatPageExplanation(snapshot: HelperPageSnapshotRequest): string {
  const entry = HELPER_PAGE_REGISTRY[snapshot.pageId];
  const lines: string[] = [`${entry.displayName}: ${entry.purpose}`];
  lines.push(snapshot.activeGroupName ? `Active group: ${snapshot.activeGroupName}${snapshot.activeGroupStatus ? ` (${snapshot.activeGroupStatus})` : ""}.` : "Active group: All groups (select a specific group for group actions).");
  const meta: string[] = [];
  if (snapshot.cycleSlug) meta.push(`Cycle ${snapshot.cycleSlug}${snapshot.isCycleLocked ? " (locked)" : " (open)"}`);
  if (snapshot.currency) meta.push(`Currency ${snapshot.currency.toUpperCase()}`);
  if (snapshot.currentUserRole) meta.push(`Role ${snapshot.currentUserRole}`);
  if (meta.length > 0) lines.push(`${meta.join(" · ")}.`);
  if (snapshot.visibleKpis.length > 0) lines.push(`Current metrics — ${snapshot.visibleKpis.slice(0, 4).map((k) => `${k.label}: ${k.value}`).join(" | ")}.`);
  if (snapshot.activeFilterSummary) lines.push(`Active filters: ${snapshot.activeFilterSummary}.`);
  const counts: string[] = [];
  if (snapshot.groups) counts.push(`${snapshot.groups.length} group(s)`);
  if (snapshot.expenses) counts.push(`${snapshot.expenses.length} expense(s)`);
  if (snapshot.settlements) counts.push(`${snapshot.settlements.length} settlement(s) (${snapshot.settlements.filter((s) => s.status === "PENDING_CONFIRMATION").length} pending)`);
  if (snapshot.settlementHandles) counts.push(`${snapshot.settlementHandles.length} payout handle(s)`);
  if (counts.length > 0) lines.push(`Loaded context: ${counts.join(", ")}.`);
  return lines.join(" ");
}

function answerDomainQuestion(message: string, pageId: HelperOperationalPageId): HelperChatResource | null {
  if (/\b(split\s+mode|split\s+method|equal\s+vs|custom\s+split|ratio|percentage\s+split|shares\s+split)\b/i.test(message)) {
    return makeExplanation(pageId, "LedgerSplit supports four split modes: EQUAL divides evenly (with remainder cents conserved across members), PERCENTAGE splits by exact percentages summing to 100%, SHARES splits proportionally by integer weights, and EXACT assigns specific minor-unit shares per member.", ["Explain locked billing cycles", "Explain this page"]);
  }
  if (/\b(locked\s+cycle|billing\s+cycle\s+lock|adjustment|offset)\b/i.test(message)) {
    return makeExplanation(pageId, "Once a billing cycle is locked, historical expenses cannot be edited directly so finalized balances stay intact. To correct a mistake, add an offsetting ExpenseAdjustment with a positive or negative deltaCents value and a brief reason.", ["Explain this page", "Add an expense adjustment"]);
  }
  if (/\b(debt\s+simplif|minimum\s+transfer|fewer\s+transfers|who\s+owes\s+whom)\b/i.test(message)) {
    return makeExplanation(pageId, "LedgerSplit computes net member balances inside each group and reduces them into an acyclic set of direct transfers. This minimizes the total number of payments needed to settle everyone to zero.", ["Explain settlement confirmation", "Explain this page"]);
  }
  if (/\b(confirm(?:ing)?\s+settlement|pending\s+confirmation|settlement\s+status)\b/i.test(message)) {
    return makeExplanation(pageId, "Recorded settlements start in PENDING_CONFIRMATION so the recipient can verify they received funds. Pending settlements stay isolated from confirmed balances until the recipient confirms them.", ["Record a settlement", "Explain this page"]);
  }
  if (/\b(anchor\s+day|cycle\s+reset\s+day|billing\s+period)\b/i.test(message)) {
    return makeExplanation(pageId, "Each split group has a billingCycleAnchorDay between 1 and 28. Using days 1–28 ensures every month has a valid cycle boundary, including February.", ["Create a new group", "Explain this page"]);
  }
  if (/\b(offline|internal\s+helper|no\s+internet|without\s+ai|capabilities)\b/i.test(message)) {
    return makeExplanation(pageId, "The built-in helper runs locally with zero network dependency. It can explain the current page and visible KPIs, enforce safety guards, guide cross-page navigation, answer domain questions, and step through guided action proposals. Use Retry live AI when your connection returns for open-ended reasoning.", ["Explain this page"]);
  }
  return null;
}

function resolveCrossPageRedirect(message: string, snapshot: HelperPageSnapshotRequest): HelperChatResource | null {
  const ctx = { activeGroupId: snapshot.activeGroupId, cycleSlug: snapshot.cycleSlug };
  const target: { pageId: HelperPageId; reason: string } | null =
    SETTLEMENT_INTENT_RE.test(message) && snapshot.pageId !== PAGE_ID.DASHBOARD
      ? { pageId: PAGE_ID.DASHBOARD, reason: "Recording, confirming, and reminding settlements are available on the Dashboard page." }
      : EXPENSE_INTENT_RE.test(message) && snapshot.pageId !== PAGE_ID.EXPENSES
        ? { pageId: PAGE_ID.EXPENSES, reason: "Adding, editing, and adjusting expenses are available on the Expenses page." }
        : GROUP_INTENT_RE.test(message) && snapshot.pageId !== PAGE_ID.SPLIT_GROUPS
          ? { pageId: PAGE_ID.SPLIT_GROUPS, reason: "Creating groups, inviting members, updating group settings, and closing cycles are available on the Split Groups page." }
          : SETTINGS_INTENT_RE.test(message) && snapshot.pageId !== PAGE_ID.SETTINGS
            ? { pageId: PAGE_ID.SETTINGS, reason: "Managing payout handles and notification settings is available on the Settings page." }
            : null;
  return target ? makeRedirect(snapshot.pageId, target.reason, buildHelperRedirectProposal(target.pageId, target.reason, ctx)) : null;
}

function tryOneShotExpense(message: string, snapshot: HelperPageSnapshotRequest): HelperChatResource | null {
  if (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId) || snapshot.isCycleLocked) return null;
  const parsedAmount = parseMinorUnits(message, snapshot.currency);
  const quoted = extractQuotedText(message);
  if (!parsedAmount || !quoted) return null;
  const category = CATEGORY_KEYWORDS.find((item) => item.pattern.test(message))?.category ?? EXPENSE_CATEGORY.GENERAL;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.CREATE_EXPENSE,
    rawPayload: { groupId: snapshot.activeGroupId, description: quoted, category, amountCents: parsedAmount.amountCents },
    previewFields: [
      { label: "Group", value: snapshot.activeGroupName ?? snapshot.activeGroupId },
      { label: "Description", value: quoted },
      { label: "Category", value: category },
      { label: "Amount", value: parsedAmount.displayAmount },
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok ? makeProposalResponse(snapshot.pageId, "Review this expense proposal and confirm to save it.", validation.proposal) : null;
}

function tryOneShotGroup(message: string, snapshot: HelperPageSnapshotRequest): HelperChatResource | null {
  const name = extractQuotedText(message);
  const baseCurrency = message.match(/\b([A-Z]{3})\b/)?.[1]?.toUpperCase() ?? null;
  const anchorMatch = message.match(/\banchor(?:\s+day)?\s+(\d{1,2})\b/i);
  const billingCycleAnchorDay = anchorMatch ? Number(anchorMatch[1]) : null;
  if (!name || !baseCurrency || billingCycleAnchorDay === null) return null;
  const category = /\btrip|travel|vacation\b/i.test(message) ? GROUP_CATEGORY.TRIP : /\bdining|food|dinner\b/i.test(message) ? GROUP_CATEGORY.DINING : /\butilit(?:y|ies)\b/i.test(message) ? GROUP_CATEGORY.UTILITIES : /\bhome|apartment|house|rent|roommate\b/i.test(message) ? GROUP_CATEGORY.HOME : GROUP_CATEGORY.OTHER;
  const splitMode = /\bpercentage\b/i.test(message) ? SPLIT_MODE.PERCENTAGE : /\bshares?\b/i.test(message) ? SPLIT_MODE.SHARES : /\bcustom\b/i.test(message) ? SPLIT_MODE.CUSTOM : SPLIT_MODE.EQUAL;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.CREATE_GROUP,
    rawPayload: { name, category, baseCurrency, splitMode, billingCycleAnchorDay },
    previewFields: [
      { label: "Name", value: name },
      { label: "Category", value: category },
      { label: "Currency", value: baseCurrency },
      { label: "Split Mode", value: splitMode },
      { label: "Cycle Anchor Day", value: String(billingCycleAnchorDay) },
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok ? makeProposalResponse(snapshot.pageId, "Review this split group proposal and confirm to create it.", validation.proposal) : null;
}

function tryOneShotHandle(message: string, snapshot: HelperPageSnapshotRequest): HelperChatResource | null {
  const providerEntry = HANDLE_PROVIDER_KEYWORDS.find((entry) => entry.pattern.test(message));
  const handle = message.match(/(@[\w.\-]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/)?.[1] ?? extractQuotedText(message);
  if (!providerEntry || !handle) return null;
  const isDefault = /\bdefault\b/i.test(message);
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
    rawPayload: { provider: providerEntry.provider, handle, ...(isDefault ? { isDefault: true } : {}) },
    previewFields: [{ label: "Provider", value: providerEntry.provider }, { label: "Handle", value: handle }, ...(isDefault ? [{ label: "Default", value: "Yes" }] : [])],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok ? makeProposalResponse(snapshot.pageId, "Review this payout handle proposal and confirm to save it.", validation.proposal) : null;
}

function tryOneShotSettings(message: string, snapshot: HelperPageSnapshotRequest): HelperChatResource | null {
  const isEnable = /\b(enable|turn\s+on|opt\s+in|yes|true)\b/i.test(message);
  const isDisable = /\b(disable|turn\s+off|opt\s+out|no|false)\b/i.test(message);
  const boolValue = isEnable && !isDisable ? true : isDisable && !isEnable ? false : null;
  const rawPayload: Record<string, unknown> = {};
  const previewFields: Array<{ label: string; value: string }> = [];
  const notificationPrefs: Record<string, unknown> = {};
  if (/\bauto[\s-]?include\b/i.test(message) && boolValue !== null) { rawPayload.autoIncludeInExpenses = boolValue; previewFields.push({ label: "Auto-include in expenses", value: boolValue ? "Enabled" : "Disabled" }); }
  if (/\bsms\b/i.test(message) && boolValue !== null) { notificationPrefs.smsNudgesOptIn = boolValue; previewFields.push({ label: "SMS nudges", value: boolValue ? "Enabled" : "Disabled" }); }
  if (/\bdigest|monthly\s+summary\b/i.test(message) && boolValue !== null) { notificationPrefs.monthlySummaryDigest = boolValue; previewFields.push({ label: "Monthly summary digest", value: boolValue ? "Enabled" : "Disabled" }); }
  if (/\bauto\s+settlement\s+reminders?\b/i.test(message) && boolValue !== null) { notificationPrefs.autoSettlementReminders = boolValue; previewFields.push({ label: "Auto settlement reminders", value: boolValue ? "Enabled" : "Disabled" }); }
  const splitMatch = message.match(/\bdefault\s+split(?:\s+method)?\s+(?:to\s+)?(equal|percentage|exact|shares)\b/i);
  if (splitMatch?.[1] && Object.values(SPLIT_METHOD).includes(splitMatch[1].toUpperCase() as (typeof SPLIT_METHOD)[keyof typeof SPLIT_METHOD])) {
    notificationPrefs.defaultSplitMethod = splitMatch[1].toUpperCase();
    previewFields.push({ label: "Default split method", value: splitMatch[1].toUpperCase() });
  }
  if (Object.keys(notificationPrefs).length > 0) rawPayload.notificationPrefs = notificationPrefs;
  if (previewFields.length === 0) return null;
  const validation = validateHelperActionProposal({ currentPageId: snapshot.pageId, actionType: ACTION_TYPE.UPDATE_USER_SETTINGS, rawPayload, previewFields, activeGroupId: snapshot.activeGroupId, cycleSlug: snapshot.cycleSlug });
  return validation.ok ? makeProposalResponse(snapshot.pageId, "Review your settings update and confirm to apply it.", validation.proposal) : null;
}

function tryOneShotConfirmSettlement(message: string, snapshot: HelperPageSnapshotRequest): HelperChatResource | null {
  if (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId)) return null;
  const pending = (snapshot.settlements ?? []).filter((s) => s.status === "PENDING_CONFIRMATION");
  const explicitUuid = message.match(UUID_RE)?.[0]?.toLowerCase() ?? null;
  const parsedAmount = parseMinorUnits(message, snapshot.currency);
  if (pending.length === 0 || (!explicitUuid && !parsedAmount)) return null;
  const matched = explicitUuid ? pending.filter((s) => s.id.toLowerCase() === explicitUuid) : pending.filter((s) => s.amountCents === parsedAmount!.amountCents);
  if (matched.length !== 1 || !matched[0]) return null;
  const target = matched[0];
  const groupId = target.groupId ?? snapshot.activeGroupId;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.CONFIRM_SETTLEMENT,
    rawPayload: { groupId, settlementId: target.id },
    previewFields: [
      { label: "Group", value: snapshot.activeGroupName ?? groupId },
      { label: "Settlement ID", value: target.id },
      { label: "Amount", value: formatMinorUnits(target.amountCents, snapshot.currency) },
      { label: "Current Status", value: target.status },
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok ? makeProposalResponse(snapshot.pageId, "Review this pending settlement and confirm receipt.", validation.proposal) : null;
}

export function generateInternalHelperTurn(request: HelperChatRequest, activeSession: GuidedFlowSession | null = null): GuidedFlowStepResult {
  const message = request.message.trim();
  const snapshot = request.pageSnapshot;
  const pageId = snapshot.pageId;

  if (activeSession && activeSession.pageId === pageId) return advanceGuidedFlow(activeSession, message, snapshot);
  if (DANGER_ZONE_RE.test(message) || isDangerZoneAction(message)) return wrapReply(makeExplanation(pageId, MESSAGES.DANGER_ZONE_DECLINE));
  if (REPORT_RE.test(message)) {
    return wrapReply(makeRedirect(pageId, MESSAGES.REPORTS_REDIRECT_MESSAGE, buildHelperRedirectProposal(PAGE_ID.REPORTS, MESSAGES.REPORTS_REDIRECT_REASON, { activeGroupId: snapshot.activeGroupId, cycleSlug: snapshot.cycleSlug })));
  }
  if (ADMIN_ACTION_RE.test(message) && snapshot.currentUserRole === "MEMBER") return wrapReply(makeExplanation(pageId, MESSAGES.ADMIN_ROLE_DECLINE));
  if (snapshot.activeGroupStatus === "ARCHIVED" && MUTATION_RE.test(message)) return wrapReply(makeExplanation(pageId, MESSAGES.ARCHIVED_GROUP_DECLINE));
  if (snapshot.isCycleLocked && pageId === PAGE_ID.EXPENSES && EXPENSE_EDIT_RE.test(message) && !EXPENSE_ADJUSTMENT_RE.test(message)) {
    return wrapReply(makeExplanation(pageId, MESSAGES.LOCKED_EXPENSE_DECLINE, ["Add an expense adjustment", "Explain locked billing cycles"]));
  }

  const guidedAction = detectGuidedFlowIntent(message, pageId);
  if (guidedAction) return startGuidedFlow(guidedAction, snapshot);

  if (pageId === PAGE_ID.EXPENSES && CREATE_EXPENSE_RE.test(message)) return tryOneShotExpense(message, snapshot) ? wrapReply(tryOneShotExpense(message, snapshot)!) : startGuidedFlow("CREATE_EXPENSE", snapshot);
  if (pageId === PAGE_ID.SPLIT_GROUPS && CREATE_GROUP_RE.test(message)) return tryOneShotGroup(message, snapshot) ? wrapReply(tryOneShotGroup(message, snapshot)!) : startGuidedFlow("CREATE_GROUP", snapshot);
  if (pageId === PAGE_ID.SETTINGS && ADD_HANDLE_RE.test(message)) return tryOneShotHandle(message, snapshot) ? wrapReply(tryOneShotHandle(message, snapshot)!) : startGuidedFlow("ADD_SETTLEMENT_HANDLE", snapshot);
  if (pageId === PAGE_ID.SETTINGS && UPDATE_SETTINGS_RE.test(message)) return tryOneShotSettings(message, snapshot) ? wrapReply(tryOneShotSettings(message, snapshot)!) : startGuidedFlow("UPDATE_USER_SETTINGS", snapshot);
  if (pageId === PAGE_ID.DASHBOARD && CONFIRM_SETTLEMENT_RE.test(message)) return tryOneShotConfirmSettlement(message, snapshot) ? wrapReply(tryOneShotConfirmSettlement(message, snapshot)!) : startGuidedFlow("CONFIRM_SETTLEMENT", snapshot);

  const domainReply = answerDomainQuestion(message, pageId);
  if (domainReply) return wrapReply(domainReply);

  const redirectReply = resolveCrossPageRedirect(message, snapshot);
  if (redirectReply) return wrapReply(redirectReply);

  if (EXPLAIN_RE.test(message)) return wrapReply(makeExplanation(pageId, formatPageExplanation(snapshot)));
  return wrapReply(makeExplanation(pageId, MESSAGES.UNRECOGNIZED_FALLBACK));
}

export function generateInternalHelperReply(request: HelperChatRequest): HelperChatResource {
  return generateInternalHelperTurn(request, null).reply;
}
