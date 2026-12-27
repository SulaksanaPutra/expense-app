import type {
  HelperChatRequest,
  HelperChatResource,
  HelperPageSnapshotRequest,
  HelperRedirectProposalResource,
} from "@/dto/ai-helper";
import { isDangerZoneAction } from "@/utils/ai-helper-action-registry";
import { buildHelperRedirectProposal } from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import {
  formatHelperMinorUnits,
  isValidHelperIsoDate,
  makeHelperExplanation,
} from "@/utils/ai-helper-shared";
import {
  HELPER_INTERNAL_TURN_STATUS,
  HELPER_UI_INTENT_PATTERN_SOURCE,
  HELPER_UI_REGEX_FLAGS,
  type InternalHelperTurnOutcome,
} from "@/utils/ai-helper-ui-types";
import { createLocalIntentClassifier } from "@/utils/local-nlu";
import {
  advanceEditFlow,
  detectEditFlowIntent,
  hydrateEditFlow,
  startEditFlow,
  type EditFlowAction,
} from "./ai-helper-edit-flow";
import {
  advanceGuidedFlow,
  detectGuidedFlowIntent,
  hydrateGuidedFlow,
  startGuidedFlow,
  type GuidedFlowSession,
  type GuidedFlowStepResult,
} from "./ai-helper-guided-flow";

const PAGE_ID = {
  DASHBOARD: "dashboard",
  EXPENSES: "expenses",
  SPLIT_GROUPS: "split-groups",
  SETTINGS: "settings",
  REPORTS: "reports",
} as const;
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
const GROUP_CATEGORY = {
  HOME: "HOME",
  TRIP: "TRIP",
  DINING: "DINING",
  UTILITIES: "UTILITIES",
  OTHER: "OTHER",
} as const;
const SPLIT_METHOD = {
  EQUAL: "EQUAL",
  PERCENTAGE: "PERCENTAGE",
  EXACT: "EXACT",
  SHARES: "SHARES",
} as const;
const SPLIT_MODE = {
  EQUAL: "EQUAL",
  PERCENTAGE: "PERCENTAGE",
  SHARES: "SHARES",
  CUSTOM: "CUSTOM",
} as const;
const HANDLE_PROVIDER = {
  VENMO: "VENMO",
  ZELLE: "ZELLE",
  CASH_APP: "CASH_APP",
  PAYPAL: "PAYPAL",
  WISE: "WISE",
  REVOLUT: "REVOLUT",
  BANK_TRANSFER: "BANK_TRANSFER",
  CUSTOM: "CUSTOM",
} as const;

const MESSAGES = {
  DANGER_ZONE_DECLINE:
    "Deleting accounts, groups, or expenses and removing members cannot be run here. Use the dedicated controls in the app instead.",
  REPORTS_REDIRECT_REASON:
    "Charts, category totals, and CSV or printable exports.",
  REPORTS_REDIRECT_MESSAGE:
    "Analytics, spending breakdowns, and exportable reports are on the Reports page.",
  ADMIN_ROLE_DECLINE:
    "That action requires a group Admin. Please ask an Admin to make this change.",
  ARCHIVED_GROUP_DECLINE:
    "This group is archived and read-only, so changes cannot be proposed right now.",
  LOCKED_EXPENSE_DECLINE:
    "This billing cycle is locked, so existing expenses cannot be edited directly. Add an adjustment instead.",
  UNRECOGNIZED_FALLBACK:
    "I did not catch that request. Try asking about a specific part of this page, or start an add or edit action.",
} as const;

const EDIT_ACTIONS = new Set<string>([
  "EDIT_EXPENSE",
  "EDIT_GROUP",
  "EDIT_SETTLEMENT_HANDLE",
]);
const REPORT_RE = new RegExp(
  HELPER_UI_INTENT_PATTERN_SOURCE.REPORT,
  HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
);
const DANGER_ZONE_RE = new RegExp(
  `${HELPER_UI_INTENT_PATTERN_SOURCE.DANGER_ZONE}|\\b(?:delete|remove)\\s+(?:all\\s+|every\\s+|my\\s+|the\\s+|this\\s+)?(?:groups?|expenses?|accounts?)\\b|\\bremove\\s+(?:(?:\\w+(?:'s)?\\s+){0,3})(?:lunch|dinner|breakfast|brunch|coffee|meal|bill|grocer(?:y|ies)|ride|uber|rent|utilities?|receipt|entry|item)\\b`,
  HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
);
const ADMIN_ACTION_RE = new RegExp(
  HELPER_UI_INTENT_PATTERN_SOURCE.ADMIN_ACTION,
  HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
);
const MUTATION_RE = new RegExp(
  HELPER_UI_INTENT_PATTERN_SOURCE.MUTATION,
  HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
);
const EXPENSE_EDIT_RE = new RegExp(
  HELPER_UI_INTENT_PATTERN_SOURCE.EXPENSE_EDIT,
  HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
);
const EXPENSE_ADJUSTMENT_RE = new RegExp(
  HELPER_UI_INTENT_PATTERN_SOURCE.EXPENSE_ADJUSTMENT,
  HELPER_UI_REGEX_FLAGS.CASE_INSENSITIVE,
);
const UUID_RE =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const ISO_DATE_INLINE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;
const OUT_OF_SCOPE_RE =
  /\b(trends?|forecast(?:s|ing)?|predict(?:ion|ions)?|project(?:ion|ions)?|compar(?:e|ison|ing)|year[\s-]over[\s-]year|month[\s-]over[\s-]month|percentage\s+change|tax(?:es)?|invest(?:ment|ing|ments)?|stock(?:s)?|crypto|weather)\b/i;
const CREATE_EXPENSE_RE =
  /\b(add|create|log|record|new|generate|make)\s+(?:me\s+)?(?:an?\s+)?(?:new\s+)?(?:shared\s+)?expense\b/i;
const SHORTHAND_PREFIX =
  "(?:please\\s+|can\\s+you\\s+|could\\s+you\\s+)?(?:log|add|enter|spend|spent|paid|bought|record|add\\s+exp)";
const AMOUNT_TOKEN =
  "((?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)?\\s*(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?)";
const SHORTHAND_LOG_EXPENSE_RE = new RegExp(
  `^${SHORTHAND_PREFIX}\\s+(?:an?\\s+)?(.+?)\\s+(?:for\\s+|on\\s+)?${AMOUNT_TOKEN}(?:\\s*(?:dollars|bucks|usd))?$`,
  "i",
);
const SHORTHAND_INVERTED_LOG_EXPENSE_RE = new RegExp(
  `^${SHORTHAND_PREFIX}\\s+(?:an?\\s+)?${AMOUNT_TOKEN}\\s+(?:for\\s+|on\\s+)?(?!at\\b)(.+?)$`,
  "i",
);
const CREATE_GROUP_RE =
  /\b(create|new|start|make)\s+(?:an?\s+)?(?:new\s+)?(?:split\s+)?group\b/i;
const ADD_HANDLE_RE =
  /\b(add|create|new|save|register)\s+(?:(?:an?|my|payout|settlement|payment|venmo|zelle|cash\s*app|paypal|wise|revolut|bank(?:\s+transfer)?|custom)\s+){0,3}handle\b/i;
const UPDATE_SETTINGS_RE =
  /\b(update|change|set|switch|enable|disable|turn\s+on|turn\s+off)\s+(?:my\s+)?(?:user\s+)?(?:auto\s+)?(?:settlement\s+)?(?:settings?|notifications?|auto[\s-]?include|default\s+split|reminders?|digest|sms|monthly\s+summary)\b/i;
const CONFIRM_SETTLEMENT_RE =
  /\bconfirm\s+(?:(?:the|a|my|this)\s+)?(?:pending\s+)?settlement\b/i;
const RECORD_SETTLEMENT_RE =
  /\b(?:(?:record|new|log|add)\s+(?:a\s+)?settlement|pay\s+back|mark\s+(?:debt\s+)?as\s+paid|settlement\s+history)\b/i;
const SETTLEMENT_INTENT_RE =
  /\b(record\s+(?:a\s+)?settlement|new\s+settlement|confirm\s+(?:(?:the|a|my|this)\s+)?(?:pending\s+)?settlement|pay\s+back|mark\s+(?:debt\s+)?as\s+paid|settlement\s+history|send\s+(?:a\s+)?(?:payment\s+)?reminder|go\s+(?:back\s+)?to\s+dashboard|open\s+(?:my\s+)?dashboard)\b/i;
const ALREADY_DASHBOARD_RE =
  /\b(?:go\s+(?:back\s+)?to\s+(?:the\s+)?dashboard|open\s+(?:my\s+)?dashboard)\b/i;
const ACTIVE_GROUP_QUERY_RE =
  /\b(?:which|what)\s+group\s+am\s+i\s+(?:in|viewing)\b/i;
const BALANCE_QUERY_RE =
  /^(?:(?:please\s+)?(?:show|check|view|what(?:'s|\s+is)|summary\s+of)\s+(?:my\s+|the\s+|group\s+)?balances?|my\s+balances?|how\s+much\s+do\s+i\s+owe|who\s+owes\s+me(?:\s+money)?)[?.!]*$/i;
const EXPENSE_SEARCH_REDIRECT_RE =
  /\b(?:(?:find|search|show|filter|list)\s+(?:[\w$]+\s+){0,4}(?:expenses?|transactions?)|recent\s+transactions?)\b/i;
const EXPENSE_INTENT_RE =
  /\b(?:(?:add|create|log|record|edit|update|new|generate|make|enter)\s+(?:me\s+)?(?:an?\s+)?(?:new\s+)?(?:shared\s+)?expense|new\s+expense|edit\s+(?:[^\s]+\s+){0,4}expense|expense\s+adjustment|(?:open|go\s+to)\s+(?:my\s+|the\s+)?expenses|(?:log|add|enter|spend|spent|paid|bought|record|split)\s+(?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)?\s*\d+(?:[.,]\d{1,2})?\s+(?:for|on)\s+\w+|(?:log|record|add|enter|spend|spent|paid|bought)\s+\w+(?:\s+\w+){0,3}\s+(?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)?\s*\d+(?:[.,]\d{1,2})?(?:\s*(?:dollars|bucks|usd))?)\b/i;
const GROUP_INTENT_RE =
  /\b(create\s+(?:an?\s+)?(?:new\s+)?(?:split\s+)?group|new\s+(?:split\s+)?group|(?:show|list|view)\s+(?:(?:my|all)\s+)?(?:split\s+)?groups?|add\s+(?:a\s+)?member|invite\s+(?:(?:a\s+)?member|someone)|close\s+(?:the\s+|this\s+)?(?:billing\s+)?cycle|group\s+settings?|open\s+(?:my\s+)?split\s+groups?|open\s+(?:the\s+)?split\s+rules?)\b/i;
const SETTINGS_INTENT_RE =
  /\b(settlement\s+handle|payout\s+handle|payout\s+details?|notification\s+settings?|user\s+settings?|default\s+split\s+method|(?:open|go\s+to)\s+(?:my\s+|the\s+)?settings)\b/i;
const SHOW_NOTIFICATIONS_RE = /\bshow\s+(?:my\s+)?notifications?\b/i;
const SWITCH_GROUP_RE = /\b(?:switch|change)\s+(?:my\s+|the\s+)?group\b/i;
const UNDO_ACTION_RE =
  /\bundo(?:\s+(?:the\s+|my\s+)?last\s+(?:action|expense|change))?\b/i;
const EXTRA_REPORT_RE =
  /\b(charts?|how\s+much\s+did\s+we\s+spend|total\s+spend(?:ing)?\s+this\s+month|who\s+paid\s+the\s+most)\b/i;
const CREATE_ADJUSTMENT_RE =
  /\b(add|create|log|record|new|make)\s+(?:an?\s+|the\s+|expense\s+){0,2}(?:adjustment|offset)\b/i;
const NATURAL_EXPENSE_RE =
  /\b(?:just\s+grabbed|put\s+down|covered(?:\s+our)?|paid\s+for|bought)\s+(.+)$/i;
const NATURAL_LOG_INTENT_RE =
  /\b(?:need\s+to\s+log|want\s+to\s+log|log\s+what\s+i\s+spent)\b/i;
const NATURAL_GROUP_INTENT_RE =
  /\b(?:split\s+a\s+new\s+group|start\s+a\s+group)\b/i;
const NATURAL_CONFIRM_RE =
  /\b(?:paid\s+me\s+back|mark\s+it\s+confirmed)\b/i;
const LOCKED_BILL_TWEAK_RE =
  /\b(?:tweak|change|edit|adjust)\s+(?:[^.]+\s+)?locked\s+bill\b/i;
const GREETING_RE =
  /^(?:(?:hi|hello|hey|yo|halo)(?:\s+(?:there|helper|team))?[.?!]*|(?:good\s+(?:morning|afternoon|evening)|greetings)(?:\s+(?:there|helper|team))?[.?!]*)$/i;
const THANKS_RE = /^(?:thanks?|thank\s+you|thx|ty|makasih)(?:\s+(?:a\s+lot|so\s+much|for\s+(?:the\s+|your\s+)?help(?:ing)?))?[!.]*$/i;
const STANDALONE_CANCEL_RE =
  /^(?:(?:actually|ok|okay|oh)[,\s]+)?(?:cancel|stop|never\s*mind|nevermind|exit|quit|back)[!.]*$/i;
const CAPABILITIES_RE =
  /\b(what\s+can\s+you\s+do|what\s+are\s+your\s+capabilities|help\s+me\s+get\s+started|explain\s+what\s+this\s+page\s+does|how\s+does\s+this\s+work|who\s+are\s+you|show\s+commands|start\s+over)\b|^(?:help|menu)[!?.]*$/i;

const CATEGORY_KEYWORDS = [
  {
    category: EXPENSE_CATEGORY.GROCERIES,
    pattern:
      /\b(grocer(?:y|ies)|supermarket|market|produce|costco|walmart|trader\s+joe)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.HOUSING_UTILITIES,
    pattern:
      /\b(rent|electric(?:ity)?|water|gas|internet|wifi|utility|utilities|hoa|lease|power)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.DINING_SOCIAL,
    pattern:
      /\b(dining|social|dinner|lunch|breakfast|brunch|coffee|restaurant|bar|drinks|pizza|sushi|cafe|meal|food)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.TRAVEL_FUEL,
    pattern:
      /\b(flight|hotel|uber|lyft|taxi|train|bus|fuel|petrol|toll|parking|airbnb|trip|travel)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.ENTERTAINMENT,
    pattern:
      /\b(movie|cinema|concert|ticket|streaming|netflix|spotify|game|show|museum)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.SUPPLIES_MISC,
    pattern:
      /\b(supplies|detergent|soap|paper\s+towels|toilet\s+paper|hardware|cleaning|misc)\b/i,
  },
] as const;

const HANDLE_PROVIDER_KEYWORDS = [
  { provider: HANDLE_PROVIDER.VENMO, pattern: /\bvenmo\b/i },
  { provider: HANDLE_PROVIDER.ZELLE, pattern: /\bzelle\b/i },
  { provider: HANDLE_PROVIDER.CASH_APP, pattern: /\bcash\s*app\b/i },
  { provider: HANDLE_PROVIDER.PAYPAL, pattern: /\bpaypal\b/i },
  { provider: HANDLE_PROVIDER.WISE, pattern: /\bwise\b/i },
  { provider: HANDLE_PROVIDER.REVOLUT, pattern: /\brevolut\b/i },
  {
    provider: HANDLE_PROVIDER.BANK_TRANSFER,
    pattern: /\bbank(?:\s+transfer)?\b/i,
  },
  { provider: HANDLE_PROVIDER.CUSTOM, pattern: /\bcustom\b/i },
] as const;

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "IDR"]);
const wrapReply = (reply: HelperChatResource): GuidedFlowStepResult => ({
  reply,
  nextSession: null,
  promptMeta: null,
});

const wrapHandledResult = (
  result: GuidedFlowStepResult,
): InternalHelperTurnOutcome => ({
  status: HELPER_INTERNAL_TURN_STATUS.HANDLED,
  result,
  summaryForHandoff: result.reply.message,
});

const wrapHandled = (reply: HelperChatResource): InternalHelperTurnOutcome =>
  wrapHandledResult(wrapReply(reply));

function makeRedirect(
  message: string,
  redirectProposal: HelperRedirectProposalResource,
): HelperChatResource {
  return {
    kind: "REDIRECT_PROPOSAL",
    message,
    capabilities: [],
    followUpChips: [],
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal,
  };
}

function makeProposalResponse(
  message: string,
  proposal: {
    actionType: NonNullable<HelperChatResource["actionProposal"]>["actionType"];
    title: string;
    targetMethod: NonNullable<
      HelperChatResource["actionProposal"]
    >["targetMethod"];
    targetEndpoint: string;
    confirmLabel: string;
    payloadJson: string;
    previewFields: Array<{ label: string; value: string }>;
  },
): HelperChatResource {
  return {
    kind: "ACTION_PROPOSAL",
    message,
    capabilities: [],
    followUpChips: [],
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

function parseMinorUnits(
  rawText: string,
  currency: string | null,
): { amountCents: number; displayAmount: string } | null {
  const negativeAmountRe =
    /(?:^|[\s(])(?:-\s*(?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)?|(?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)\s*-)\s*\d/i;
  if (negativeAmountRe.test(rawText)) return null;
  const match = rawText.match(
    /(?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\b/i,
  );
  if (!match) return null;
  const wholePart = (match[1] ?? "").replace(/,/g, "");
  if (!/^\d+$/.test(wholePart)) return null;
  const isZeroDec = currency
    ? ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())
    : false;
  const wholeValue = Number(wholePart);
  const paddedFrac = (match[2] ?? "").padEnd(2, "0").slice(0, 2);
  const amountCents = isZeroDec
    ? wholeValue
    : wholeValue * 100 + Number(paddedFrac);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return null;
  const displayAmount = isZeroDec
    ? `${currency ? `${currency} ` : ""}${wholeValue}`
    : `${currency ? `${currency} ` : "$"}${wholeValue}.${paddedFrac}`;
  return { amountCents, displayAmount };
}

const extractQuotedText = (message: string): string | null =>
  message.match(/["“]([^"”]{1,120})["”]/)?.[1]?.trim() || null;

function extractValidIsoDate(message: string): string | null {
  const candidate = message.match(ISO_DATE_INLINE_RE)?.[1];
  return candidate && isValidHelperIsoDate(candidate) ? candidate : null;
}

const COMPLEX_EXPENSE_DETAIL_RE =
  /\b(?:merchant|vendor|store|shop|called|named|paid\s+by|split\s+(?:between|with|by)|yesterday|last\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;

function isComplexNaturalExpensePrompt(
  message: string,
  partialSlots: Record<string, string>,
): boolean {
  if (partialSlots.description) return false;
  if (COMPLEX_EXPENSE_DETAIL_RE.test(message)) return true;
  const hasPartialSlots = Object.keys(partialSlots).length > 0;
  if (!hasPartialSlots) return false;
  if (/[,;]/.test(message)) return true;
  const wordCount = message.trim().split(/\s+/).filter(Boolean).length;
  return wordCount >= 8;
}

function extractPartialExpenseSlots(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): Record<string, string> {
  const slots: Record<string, string> = {};
  const quoted = extractQuotedText(message);
  if (quoted) slots.description = quoted;

  const expenseDate = extractValidIsoDate(message);
  if (expenseDate) slots.expenseDate = expenseDate;

  const textForAmount = expenseDate
    ? message.replace(expenseDate, " ")
    : message;
  const parsedAmount = parseMinorUnits(textForAmount, snapshot.currency);
  if (parsedAmount) slots.amountCents = String(parsedAmount.amountCents);

  const matchedCategory = CATEGORY_KEYWORDS.find((item) =>
    item.pattern.test(message),
  )?.category;
  if (matchedCategory) slots.category = matchedCategory;

  return slots;
}

function answerDomainQuestion(message: string): HelperChatResource | null {
  if (GREETING_RE.test(message)) {
    return makeHelperExplanation(
      "Hi! I am LedgerSplit Helper. I can explain how this page works, answer questions about splits, settlements, and billing cycles, or help you add and edit expenses, groups, and payout handles.",
    );
  }
  if (THANKS_RE.test(message)) {
    return makeHelperExplanation(
      "You're welcome! Let me know if you need anything else.",
    );
  }
  if (CAPABILITIES_RE.test(message)) {
    return makeHelperExplanation(
      "You can ask me to explain split modes, billing cycles, or settlements, or start guided actions to add/edit expenses, manage split groups, update settings, and navigate to Reports.",
    );
  }
  if (
    /\b(split\s+modes?|split\s+methods?|equal\s+vs|custom\s+split|(?:unequal|uneven)(?:ly)?|ratio|percentage\s+split|shares\s+split)\b/i.test(
      message,
    )
  ) {
    return makeHelperExplanation(
      "Equal splits divide costs evenly across members while keeping cents balanced. Custom modes let you assign percentages, shares, or exact amounts.",
    );
  }
  if (
    /\b(locked\s+cycles?|lock(?:ing)?\s+(?:a\s+)?cycle|after\s+locking|billing\s+cycle\s+lock|adjustment|offset)\b/i.test(
      message,
    )
  ) {
    return makeHelperExplanation(
      "Once a billing cycle is locked, past expenses stay frozen so finalized balances do not drift. Add an adjustment instead to correct an amount.",
    );
  }
  if (
    /\b(debt\s+simplif\w*|minimum\s+transfers?|fewer\s+transfers|settle\s+up)\b|\bwho\s+owes\s+who(?:m)?\??/i.test(
      message,
    )
  ) {
    return makeHelperExplanation(
      "Balances inside each group are combined into the smallest set of direct transfers needed to settle everyone to zero.",
    );
  }
  if (
    /\b(confirm(?:ing)?\s+settlement|pending\s+confirmation|settlement\s+status|settlements?\s+work|how\s+do(?:es)?\s+(?:a\s+)?settlement)\b/i.test(
      message,
    )
  ) {
    return makeHelperExplanation(
      "Recorded settlements start as pending so the recipient can confirm they received the payment. Pending items do not affect settled balances yet.",
    );
  }
  if (
    /\bhow\s+do\s+i\s+add\s+(?:a\s+|my\s+)?(?:venmo|zelle|cash\s*app|paypal|wise|revolut|payout|settlement)\s+handle\b/i.test(
      message,
    )
  ) {
    return makeHelperExplanation(
      "You can save a payout handle on the Settings page by saying, for example, \"add venmo handle @yourname\".",
    );
  }
  if (SHOW_NOTIFICATIONS_RE.test(message)) {
    return makeHelperExplanation(
      "Open the Notifications bell in the topbar to view recent notifications. Notification preferences live in Settings.",
    );
  }
  if (SWITCH_GROUP_RE.test(message)) {
    return makeHelperExplanation(
      "Use the group switcher in the sidebar or topbar to move between your split groups.",
    );
  }
  if (UNDO_ACTION_RE.test(message)) {
    return makeHelperExplanation(
      "Automated undo is not available here. You can edit or add an adjustment to expenses directly on the Expenses page.",
    );
  }
  if (
    /\b(anchor\s+day|cycle\s+reset\s+day|billing\s+period)\b/i.test(message)
  ) {
    return makeHelperExplanation(
      "Each group resets its billing cycle on a chosen day from 1 to 28 so every month has a consistent boundary.",
    );
  }
  if (
    /\b(offline|internal\s+helper|(?:no|without)\s+internet|without\s+ai|capabilities)\b/i.test(
      message,
    )
  ) {
    return makeHelperExplanation(
      "Live AI is currently offline, so replies are handled locally. You can still inspect sections on this page and prepare common actions.",
    );
  }
  return null;
}

function resolveCrossPageRedirect(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  const ctx = {
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  };
  const target: {
    pageId: HelperRedirectProposalResource["targetPageId"];
    reason: string;
  } | null =
    SETTLEMENT_INTENT_RE.test(message) && snapshot.pageId !== PAGE_ID.DASHBOARD
      ? {
          pageId: PAGE_ID.DASHBOARD,
          reason:
            "Recording and confirming settlements is available on the Dashboard page.",
        }
      : EXPENSE_SEARCH_REDIRECT_RE.test(message) &&
          snapshot.pageId !== PAGE_ID.EXPENSES
        ? {
            pageId: PAGE_ID.EXPENSES,
            reason:
              "Searching, filtering, and viewing expense history is available on the Expenses page.",
          }
        : EXPENSE_INTENT_RE.test(message) &&
            snapshot.pageId !== PAGE_ID.EXPENSES
          ? {
              pageId: PAGE_ID.EXPENSES,
              reason:
                "Adding, editing, and adjusting expenses is available on the Expenses page.",
            }
          : GROUP_INTENT_RE.test(message) &&
              snapshot.pageId !== PAGE_ID.SPLIT_GROUPS
            ? {
                pageId: PAGE_ID.SPLIT_GROUPS,
                reason:
                  "Creating and managing groups is available on the Split Groups page.",
              }
            : SETTINGS_INTENT_RE.test(message) &&
                snapshot.pageId !== PAGE_ID.SETTINGS
              ? {
                  pageId: PAGE_ID.SETTINGS,
                  reason:
                    "Managing payout handles and notifications is available on the Settings page.",
                }
              : null;
  return target
    ? makeRedirect(
        target.reason,
        buildHelperRedirectProposal(target.pageId, target.reason, ctx),
      )
    : null;
}

function tryOneShotExpense(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  if (
    !snapshot.activeGroupId ||
    !UUID_RE.test(snapshot.activeGroupId) ||
    snapshot.isCycleLocked
  )
    return null;
  const expenseDate = extractValidIsoDate(message);
  const textForAmount = expenseDate
    ? message.replace(expenseDate, " ")
    : message;
  const parsedAmount = parseMinorUnits(textForAmount, snapshot.currency);
  const quoted = extractQuotedText(message);
  if (!parsedAmount || !quoted) return null;
  const category =
    CATEGORY_KEYWORDS.find((item) => item.pattern.test(message))?.category ??
    EXPENSE_CATEGORY.GENERAL;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.CREATE_EXPENSE,
    rawPayload: {
      groupId: snapshot.activeGroupId,
      description: quoted,
      category,
      amountCents: parsedAmount.amountCents,
      ...(expenseDate ? { expenseDate } : {}),
    },
    previewFields: [
      {
        label: "Group",
        value: snapshot.activeGroupName ?? snapshot.activeGroupId,
      },
      { label: "Description", value: quoted },
      { label: "Category", value: category },
      { label: "Amount", value: parsedAmount.displayAmount },
      ...(expenseDate ? [{ label: "Date", value: expenseDate }] : []),
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok
    ? makeProposalResponse(
        "Review this expense proposal and confirm to save it.",
        validation.proposal,
      )
    : null;
}

function tryShorthandLogExpense(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  if (
    !snapshot.activeGroupId ||
    !UUID_RE.test(snapshot.activeGroupId) ||
    snapshot.isCycleLocked
  ) {
    return null;
  }
  const standardMatch = message.match(SHORTHAND_LOG_EXPENSE_RE);
  const invertedMatch = standardMatch
    ? null
    : message.match(SHORTHAND_INVERTED_LOG_EXPENSE_RE);
  if (!standardMatch && !invertedMatch) return null;
  const rawDescription = (
    standardMatch ? standardMatch[1] : (invertedMatch?.[2] ?? "")
  )
    ?.trim();
  const rawAmount = (
    standardMatch ? standardMatch[2] : (invertedMatch?.[1] ?? "")
  )
    ?.trim();
  if (!rawDescription || !rawAmount || /-\s*$/.test(rawDescription)) {
    return null;
  }
  if (/^(?:an?\s+|the\s+|shared\s+)?expense$/i.test(rawDescription)) {
    return null;
  }
  const expenseDate = extractValidIsoDate(rawDescription);
  const description = (
    expenseDate ? rawDescription.replace(expenseDate, " ") : rawDescription
  )
    .replace(/^["“]|["”]$/g, "")
    .trim();
  if (description.length < 2 || description.length > 120) return null;
  const parsedAmount = parseMinorUnits(rawAmount, snapshot.currency);
  if (!parsedAmount) return null;
  const category =
    CATEGORY_KEYWORDS.find((item) => item.pattern.test(description))
      ?.category ?? EXPENSE_CATEGORY.GENERAL;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.CREATE_EXPENSE,
    rawPayload: {
      groupId: snapshot.activeGroupId,
      description,
      category,
      amountCents: parsedAmount.amountCents,
      ...(expenseDate ? { expenseDate } : {}),
    },
    previewFields: [
      {
        label: "Group",
        value: snapshot.activeGroupName ?? snapshot.activeGroupId,
      },
      { label: "Description", value: description },
      { label: "Category", value: category },
      { label: "Amount", value: parsedAmount.displayAmount },
      ...(expenseDate ? [{ label: "Date", value: expenseDate }] : []),
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok
    ? makeProposalResponse(
        "Review this expense proposal and confirm to save it.",
        validation.proposal,
      )
    : null;
}

function tryOneShotGroup(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  const name = extractQuotedText(message);
  const baseCurrency =
    message.match(/\b([A-Z]{3})\b/)?.[1]?.toUpperCase() ?? null;
  const anchorMatch = message.match(/\banchor(?:\s+day)?\s+(\d{1,2})\b/i);
  const billingCycleAnchorDay = anchorMatch ? Number(anchorMatch[1]) : null;
  if (!name || !baseCurrency || billingCycleAnchorDay === null) return null;
  const category = /\btrip|travel|vacation\b/i.test(message)
    ? GROUP_CATEGORY.TRIP
    : /\bdining|food|dinner\b/i.test(message)
      ? GROUP_CATEGORY.DINING
      : /\butilit(?:y|ies)\b/i.test(message)
        ? GROUP_CATEGORY.UTILITIES
        : /\bhome|apartment|house|rent|roommate\b/i.test(message)
          ? GROUP_CATEGORY.HOME
          : GROUP_CATEGORY.OTHER;
  const splitMode = /\bpercentage\b/i.test(message)
    ? SPLIT_MODE.PERCENTAGE
    : /\bshares?\b/i.test(message)
      ? SPLIT_MODE.SHARES
      : /\bcustom\b/i.test(message)
        ? SPLIT_MODE.CUSTOM
        : SPLIT_MODE.EQUAL;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.CREATE_GROUP,
    rawPayload: {
      name,
      category,
      baseCurrency,
      splitMode,
      billingCycleAnchorDay,
    },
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
  return validation.ok
    ? makeProposalResponse(
        "Review this split group proposal and confirm to create it.",
        validation.proposal,
      )
    : null;
}

function tryOneShotHandle(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  const providerEntry = HANDLE_PROVIDER_KEYWORDS.find((entry) =>
    entry.pattern.test(message),
  );
  const handle =
    message.match(
      /(@[\w.\-]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/,
    )?.[1] ?? extractQuotedText(message);
  if (!providerEntry || !handle) return null;
  const isDefault = /\bdefault\b/i.test(message);
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
    rawPayload: {
      provider: providerEntry.provider,
      handle,
      ...(isDefault ? { isDefault: true } : {}),
    },
    previewFields: [
      { label: "Provider", value: providerEntry.provider },
      { label: "Handle", value: handle },
      ...(isDefault ? [{ label: "Default", value: "Yes" }] : []),
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok
    ? makeProposalResponse(
        "Review this payout handle proposal and confirm to save it.",
        validation.proposal,
      )
    : null;
}

function tryOneShotSettings(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  const isEnable = /\b(enable|turn\s+on|opt\s+in|yes|true)\b/i.test(message);
  const isDisable = /\b(disable|turn\s+off|opt\s+out|no|false)\b/i.test(
    message,
  );
  const boolValue =
    isEnable && !isDisable ? true : isDisable && !isEnable ? false : null;
  const rawPayload: Record<string, unknown> = {};
  const previewFields: Array<{ label: string; value: string }> = [];
  const notificationPrefs: Record<string, unknown> = {};
  if (/\bauto[\s-]?include\b/i.test(message) && boolValue !== null) {
    rawPayload.autoIncludeInExpenses = boolValue;
    previewFields.push({
      label: "Auto-include in expenses",
      value: boolValue ? "Enabled" : "Disabled",
    });
  }
  if (/\bsms\b/i.test(message) && boolValue !== null) {
    notificationPrefs.smsNudgesOptIn = boolValue;
    previewFields.push({
      label: "SMS nudges",
      value: boolValue ? "Enabled" : "Disabled",
    });
  }
  if (/\bdigest|monthly\s+summary\b/i.test(message) && boolValue !== null) {
    notificationPrefs.monthlySummaryDigest = boolValue;
    previewFields.push({
      label: "Monthly summary digest",
      value: boolValue ? "Enabled" : "Disabled",
    });
  }
  if (
    /\bauto\s+settlement\s+reminders?\b/i.test(message) &&
    boolValue !== null
  ) {
    notificationPrefs.autoSettlementReminders = boolValue;
    previewFields.push({
      label: "Auto settlement reminders",
      value: boolValue ? "Enabled" : "Disabled",
    });
  }
  const splitMatch = message.match(
    /\bdefault\s+split(?:\s+method)?\s+(?:to\s+)?(equal|percentage|exact|shares)\b/i,
  );
  if (
    splitMatch?.[1] &&
    Object.values(SPLIT_METHOD).includes(
      splitMatch[1].toUpperCase() as (typeof SPLIT_METHOD)[keyof typeof SPLIT_METHOD],
    )
  ) {
    notificationPrefs.defaultSplitMethod = splitMatch[1].toUpperCase();
    previewFields.push({
      label: "Default split method",
      value: splitMatch[1].toUpperCase(),
    });
  }
  if (Object.keys(notificationPrefs).length > 0)
    rawPayload.notificationPrefs = notificationPrefs;
  if (previewFields.length === 0) return null;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.UPDATE_USER_SETTINGS,
    rawPayload,
    previewFields,
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok
    ? makeProposalResponse(
        "Review your settings update and confirm to apply it.",
        validation.proposal,
      )
    : null;
}

function tryOneShotConfirmSettlement(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  if (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId))
    return null;
  const pending = (snapshot.settlements ?? []).filter(
    (s) => s.status === "PENDING_CONFIRMATION",
  );
  const explicitUuid = message.match(UUID_RE)?.[0]?.toLowerCase() ?? null;
  const parsedAmount = parseMinorUnits(message, snapshot.currency);
  if (pending.length === 0 || (!explicitUuid && !parsedAmount)) return null;
  const matched = explicitUuid
    ? pending.filter((s) => s.id.toLowerCase() === explicitUuid)
    : pending.filter((s) => s.amountCents === parsedAmount!.amountCents);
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
      {
        label: "Amount",
        value: formatHelperMinorUnits(target.amountCents, snapshot.currency),
      },
      { label: "Current Status", value: target.status },
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok
    ? makeProposalResponse(
        "Review this pending settlement and confirm receipt.",
        validation.proposal,
      )
    : null;
}

function tryNaturalExpense(
  message: string,
  snapshot: HelperPageSnapshotRequest,
): HelperChatResource | null {
  if (
    !snapshot.activeGroupId ||
    !UUID_RE.test(snapshot.activeGroupId) ||
    snapshot.isCycleLocked
  ) {
    return null;
  }
  const match = message.match(NATURAL_EXPENSE_RE);
  const clause = match?.[1]?.trim();
  if (!clause) return null;
  const parsedAmount = parseMinorUnits(clause, snapshot.currency);
  if (!parsedAmount) return null;
  const category =
    CATEGORY_KEYWORDS.find((item) => item.pattern.test(clause))?.category ??
    EXPENSE_CATEGORY.GENERAL;
  const description = clause
    .replace(
      /(?:[$€£¥]|USD|EUR|GBP|CAD|AUD|SGD|IDR|JPY)?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*(?:bucks|dollars)?/gi,
      " ",
    )
    .replace(/\b(?:for|on|last\s+night)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (description.length < 2 || description.length > 120) return null;
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType: ACTION_TYPE.CREATE_EXPENSE,
    rawPayload: {
      groupId: snapshot.activeGroupId,
      description,
      category,
      amountCents: parsedAmount.amountCents,
    },
    previewFields: [
      {
        label: "Group",
        value: snapshot.activeGroupName ?? snapshot.activeGroupId,
      },
      { label: "Description", value: description },
      { label: "Category", value: category },
      { label: "Amount", value: parsedAmount.displayAmount },
    ],
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  return validation.ok
    ? makeProposalResponse(
        "Review this expense proposal and confirm to save it.",
        validation.proposal,
      )
    : null;
}

const HELPER_NLU_INTENT = {
  DANGER_ZONE: "DANGER_ZONE",
  REPORT_REDIRECT: "REPORT_REDIRECT",
  LOG_EXPENSE: "LOG_EXPENSE",
} as const;

const HELPER_LOCAL_NLU = createLocalIntentClassifier([
  {
    id: HELPER_NLU_INTENT.DANGER_ZONE,
    examples: [
      "delete my account",
      "remove my account",
      "delete this group",
      "delete all my expenses",
      "remove a member from this group",
      "kick member",
      "wipe all expenses",
      "revoke all sessions",
    ],
    requiredConcepts: [
      ["delete", "remove", "kick", "wipe", "revoke"],
      ["account", "group", "expense", "member", "session"],
    ],
    antiConcepts: ["filter", "column"],
  },
  {
    id: HELPER_NLU_INTENT.REPORT_REDIRECT,
    examples: [
      "export csv report",
      "download pdf report",
      "show spending chart",
      "category breakdown analytics",
      "monthly spending summary",
    ],
    requiredConcepts: [
      ["export", "download", "chart", "analytics", "breakdown", "report"],
      ["csv", "pdf", "report", "spending", "category", "expense", "chart"],
    ],
    antiConcepts: ["delete", "remove", "add", "create", "edit"],
  },
  {
    id: HELPER_NLU_INTENT.LOG_EXPENSE,
    examples: [
      "I paid $45 for pizza tonight, log it",
      "record $20 lunch expense",
      "bought coffee for $5",
      "add a dinner bill",
      "spent $30 on groceries",
    ],
    requiredConcepts: [
      ["pay", "spend", "buy", "log", "record", "add", "enter"],
      [
        "dinner",
        "lunch",
        "breakfast",
        "pizza",
        "sushi",
        "coffee",
        "food",
        "grocery",
        "uber",
        "taxi",
        "ride",
        "bill",
        "meal",
        "expense",
      ],
    ],
    antiConcepts: [
      "delete",
      "remove",
      "edit",
      "update",
      "filter",
      "report",
      "settlement",
      "group",
      "export",
    ],
    moneyAmountBonus: 0.15,
  },
]);

export function generateInternalHelperTurn(
  request: HelperChatRequest,
  activeSession: GuidedFlowSession | null = null,
): InternalHelperTurnOutcome {
  const message = request.message.trim();
  const snapshot = request.pageSnapshot;
  const pageId = snapshot.pageId;

  if (activeSession && activeSession.pageId === pageId) {
    if (EDIT_ACTIONS.has(activeSession.action)) {
      return wrapHandledResult(
        advanceEditFlow(
          { ...activeSession, action: activeSession.action as EditFlowAction },
          message,
          snapshot,
        ),
      );
    }
    if (/^(?:cancel|stop|exit|never\s*mind|forget\s+it|abort)$/i.test(message)) {
      return wrapHandledResult({
        reply: makeHelperExplanation("Cancelled. What would you like to do next?"),
        nextSession: null,
        promptMeta: null,
      });
    }
    return wrapHandledResult(
      advanceGuidedFlow(activeSession, message, snapshot),
    );
  }
  if (STANDALONE_CANCEL_RE.test(message)) {
    return wrapHandled(
      makeHelperExplanation(
        "There is no active action to cancel. How else can I help?",
      ),
    );
  }
  if (ACTIVE_GROUP_QUERY_RE.test(message)) {
    return wrapHandled(
      makeHelperExplanation(
        snapshot.activeGroupName
          ? `You are currently in the "${snapshot.activeGroupName}" group.`
          : "You are currently viewing All Groups.",
      ),
    );
  }
  if (BALANCE_QUERY_RE.test(message)) {
    if (snapshot.visibleKpis.length > 0) {
      const summary = snapshot.visibleKpis
        .map((kpi) => `${kpi.label}: ${kpi.value}`)
        .join(", ");
      return wrapHandled(
        makeHelperExplanation(
          `Here are the balances currently visible on this page: ${summary}.`,
        ),
      );
    }
    if (pageId !== PAGE_ID.DASHBOARD) {
      const reason =
        "Check your net balance, what you owe, and who owes you on the Dashboard page.";
      return wrapHandled(
        makeRedirect(
          reason,
          buildHelperRedirectProposal(PAGE_ID.DASHBOARD, reason, {
            activeGroupId: snapshot.activeGroupId,
            cycleSlug: snapshot.cycleSlug,
          }),
        ),
      );
    }
    return wrapHandled(
      makeHelperExplanation(
        "No balance KPIs are visible right now. Check the Balances section on the Dashboard page.",
      ),
    );
  }
  if (pageId === PAGE_ID.EXPENSES && EXPENSE_SEARCH_REDIRECT_RE.test(message)) {
    return wrapHandled(
      makeHelperExplanation(
        "Use the search and filter controls on this Expenses page to find or list specific transactions.",
      ),
    );
  }
  if (pageId === PAGE_ID.DASHBOARD && ALREADY_DASHBOARD_RE.test(message)) {
    return wrapHandled(
      makeHelperExplanation("You are already on the Dashboard page."),
    );
  }
  if (DANGER_ZONE_RE.test(message) || isDangerZoneAction(message)) {
    return wrapHandled(makeHelperExplanation(MESSAGES.DANGER_ZONE_DECLINE));
  }
  const isSettingsToggle =
    pageId === PAGE_ID.SETTINGS && UPDATE_SETTINGS_RE.test(message);
  if (
    !isSettingsToggle &&
    (REPORT_RE.test(message) || EXTRA_REPORT_RE.test(message))
  ) {
    return wrapHandled(
      makeRedirect(
        MESSAGES.REPORTS_REDIRECT_MESSAGE,
        buildHelperRedirectProposal(
          PAGE_ID.REPORTS,
          MESSAGES.REPORTS_REDIRECT_REASON,
          {
            activeGroupId: snapshot.activeGroupId,
            cycleSlug: snapshot.cycleSlug,
          },
        ),
      ),
    );
  }
  if (ADMIN_ACTION_RE.test(message) && snapshot.currentUserRole === "MEMBER") {
    return wrapHandled(makeHelperExplanation(MESSAGES.ADMIN_ROLE_DECLINE));
  }
  if (
    snapshot.activeGroupStatus === "ARCHIVED" &&
    pageId !== PAGE_ID.SETTINGS &&
    MUTATION_RE.test(message)
  ) {
    return wrapHandled(makeHelperExplanation(MESSAGES.ARCHIVED_GROUP_DECLINE));
  }
  if (
    snapshot.isCycleLocked &&
    pageId === PAGE_ID.EXPENSES &&
    ((EXPENSE_EDIT_RE.test(message) && !EXPENSE_ADJUSTMENT_RE.test(message)) ||
      LOCKED_BILL_TWEAK_RE.test(message))
  ) {
    return wrapHandled(makeHelperExplanation(MESSAGES.LOCKED_EXPENSE_DECLINE));
  }

  const editAction = detectEditFlowIntent(message, pageId);
  if (editAction) {
    if (editAction === "EDIT_EXPENSE") {
      const inspected = request.handoffContext?.lastInspectedElement;
      const inspectedExpenseId = inspected?.expenseId?.trim();
      if (
        inspectedExpenseId &&
        inspectedExpenseId.length === 36 &&
        UUID_RE.test(inspectedExpenseId)
      ) {
        const matchedExpense = (snapshot.expenses ?? []).find(
          (item) => item.id === inspectedExpenseId,
        );
        const inspectedGroupId = inspected?.groupId?.trim();
        const candidateGroupId =
          (snapshot.activeGroupId &&
          snapshot.activeGroupId.length === 36 &&
          UUID_RE.test(snapshot.activeGroupId)
            ? snapshot.activeGroupId
            : null) ??
          (inspectedGroupId &&
          inspectedGroupId.length === 36 &&
          UUID_RE.test(inspectedGroupId)
            ? inspectedGroupId
            : null) ??
          (matchedExpense?.groupId &&
          matchedExpense.groupId.length === 36 &&
          UUID_RE.test(matchedExpense.groupId)
            ? matchedExpense.groupId
            : null);
        const editSnapshot =
          candidateGroupId && snapshot.activeGroupId !== candidateGroupId
            ? { ...snapshot, activeGroupId: candidateGroupId }
            : snapshot;
        return {
          status: HELPER_INTERNAL_TURN_STATUS.UNRECOGNIZED,
          result: hydrateEditFlow(
            "EDIT_EXPENSE",
            { expenseId: inspectedExpenseId },
            editSnapshot,
          ),
          summaryForHandoff: null,
        };
      }
    }
    return wrapHandledResult(startEditFlow(editAction, snapshot));
  }

  if (pageId === PAGE_ID.EXPENSES && CREATE_ADJUSTMENT_RE.test(message)) {
    return wrapHandledResult(
      startGuidedFlow("CREATE_EXPENSE_ADJUSTMENT", snapshot),
    );
  }
  if (
    pageId === PAGE_ID.EXPENSES &&
    CREATE_EXPENSE_RE.test(message) &&
    !EXPENSE_ADJUSTMENT_RE.test(message)
  ) {
    const oneShot = tryOneShotExpense(message, snapshot);
    if (oneShot) return wrapHandled(oneShot);
    const partialSlots = extractPartialExpenseSlots(message, snapshot);
    const fallbackResult =
      Object.keys(partialSlots).length > 0
        ? hydrateGuidedFlow("CREATE_EXPENSE", partialSlots, snapshot)
        : startGuidedFlow("CREATE_EXPENSE", snapshot);
    if (isComplexNaturalExpensePrompt(message, partialSlots)) {
      return {
        status: HELPER_INTERNAL_TURN_STATUS.UNRECOGNIZED,
        result: fallbackResult,
        summaryForHandoff: null,
      };
    }
    return wrapHandledResult(fallbackResult);
  }
  if (pageId === PAGE_ID.EXPENSES) {
    const shorthand = tryShorthandLogExpense(message, snapshot);
    if (shorthand) return wrapHandled(shorthand);
    const natural = tryNaturalExpense(message, snapshot);
    if (natural) return wrapHandled(natural);
    if (NATURAL_LOG_INTENT_RE.test(message)) {
      return wrapHandledResult(startGuidedFlow("CREATE_EXPENSE", snapshot));
    }
  }
  if (
    pageId === PAGE_ID.SPLIT_GROUPS &&
    (CREATE_GROUP_RE.test(message) || NATURAL_GROUP_INTENT_RE.test(message))
  ) {
    const oneShot = tryOneShotGroup(message, snapshot);
    if (oneShot) return wrapHandled(oneShot);
    const nameMatch = message.match(
      /\bgroup\s+(?:for|called|named)\s+["']?([a-z0-9][\w\s'&.-]{1,50}?)["']?(?:[.!?]|$)/i,
    );
    const extractedName = nameMatch?.[1]?.trim();
    return wrapHandledResult(
      extractedName
        ? hydrateGuidedFlow("CREATE_GROUP", { name: extractedName }, snapshot)
        : startGuidedFlow("CREATE_GROUP", snapshot),
    );
  }
  if (pageId === PAGE_ID.SETTINGS && ADD_HANDLE_RE.test(message)) {
    const oneShot = tryOneShotHandle(message, snapshot);
    return oneShot
      ? wrapHandled(oneShot)
      : wrapHandledResult(startGuidedFlow("ADD_SETTLEMENT_HANDLE", snapshot));
  }
  if (isSettingsToggle) {
    const oneShot = tryOneShotSettings(message, snapshot);
    return oneShot
      ? wrapHandled(oneShot)
      : wrapHandledResult(startGuidedFlow("UPDATE_USER_SETTINGS", snapshot));
  }
  if (
    pageId === PAGE_ID.DASHBOARD &&
    (CONFIRM_SETTLEMENT_RE.test(message) || NATURAL_CONFIRM_RE.test(message))
  ) {
    const oneShot = tryOneShotConfirmSettlement(message, snapshot);
    return oneShot
      ? wrapHandled(oneShot)
      : wrapHandledResult(startGuidedFlow("CONFIRM_SETTLEMENT", snapshot));
  }
  if (pageId === PAGE_ID.DASHBOARD && RECORD_SETTLEMENT_RE.test(message)) {
    return wrapHandled(
      makeHelperExplanation(
        snapshot.activeGroupId
          ? `Use the Record Settlement button on this Dashboard page to log a payment for ${snapshot.activeGroupName ?? "this group"}. Once recorded, I can help confirm pending settlements.`
          : "Select a group first, then use the Record Settlement button on the Dashboard to log a payment.",
      ),
    );
  }

  const isHowToQuestion = /^\s*(?:how\s+(?:do|can|to)|what\s+is|why\s+(?:is|does|do))\b/i.test(
    message,
  );
  const guidedAction = isHowToQuestion
    ? null
    : detectGuidedFlowIntent(message, pageId);
  if (guidedAction)
    return wrapHandledResult(startGuidedFlow(guidedAction, snapshot));

  const redirectReply = resolveCrossPageRedirect(message, snapshot);
  if (redirectReply) return wrapHandled(redirectReply);

  const domainReply = answerDomainQuestion(message);
  if (domainReply) return wrapHandled(domainReply);

  const helperNlu = HELPER_LOCAL_NLU.classify(message);
  if (
    helperNlu.topIntent === HELPER_NLU_INTENT.DANGER_ZONE &&
    helperNlu.confidence >= 0.78
  ) {
    return wrapHandled(makeHelperExplanation(MESSAGES.DANGER_ZONE_DECLINE));
  }
  if (
    helperNlu.topIntent === HELPER_NLU_INTENT.REPORT_REDIRECT &&
    helperNlu.confidence >= 0.78
  ) {
    return wrapHandled(
      makeRedirect(
        "Analytics, spending breakdowns, and exportable reports are on the Reports page.",
        buildHelperRedirectProposal(
          PAGE_ID.REPORTS,
          "Charts, category totals, and CSV or printable exports.",
          {
            activeGroupId: snapshot.activeGroupId,
            cycleSlug: snapshot.cycleSlug,
          },
        ),
      ),
    );
  }
  if (
    helperNlu.topIntent === HELPER_NLU_INTENT.LOG_EXPENSE &&
    helperNlu.confidence >= 0.75 &&
    pageId === PAGE_ID.EXPENSES &&
    !snapshot.isCycleLocked &&
    snapshot.activeGroupStatus !== "ARCHIVED"
  ) {
    const partialSlots = extractPartialExpenseSlots(message, snapshot);
    return wrapHandledResult(
      Object.keys(partialSlots).length > 0
        ? hydrateGuidedFlow("CREATE_EXPENSE", partialSlots, snapshot)
        : startGuidedFlow("CREATE_EXPENSE", snapshot),
    );
  }

  if (OUT_OF_SCOPE_RE.test(message)) {
    return {
      status: HELPER_INTERNAL_TURN_STATUS.OUT_OF_SCOPE,
      result: wrapReply(makeHelperExplanation(MESSAGES.UNRECOGNIZED_FALLBACK)),
      summaryForHandoff: null,
    };
  }

  return {
    status: HELPER_INTERNAL_TURN_STATUS.UNRECOGNIZED,
    result: wrapReply(makeHelperExplanation(MESSAGES.UNRECOGNIZED_FALLBACK)),
    summaryForHandoff: null,
  };
}

export function generateInternalHelperReply(
  request: HelperChatRequest,
): HelperChatResource {
  return generateInternalHelperTurn(request, null).result.reply;
}
