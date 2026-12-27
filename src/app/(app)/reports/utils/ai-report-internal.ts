import type { ReportSpecRequest } from "@/dto/report-templates";
import { deriveReportColumns } from "@/lib/transform/report-dataset-registry";
import {
  REPORT_FILTER_CONTROL,
  REPORT_ICON,
  REPORT_ICON_COLOR,
  REPORT_SEARCHABLE_FIELD,
  type ReportFilterKey,
  type ReportIcon,
  type ReportIconColor,
  type ReportSearchableField,
} from "@/types";
import {
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_INSPECT_TARGET_ID,
  AI_REPORT_INTERNAL_OUTCOME,
  AI_REPORT_LIMITS,
  AI_REPORT_PENDING_ACTION,
  EXPENSE_CATEGORY,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
  type AiReportInspectedTarget,
  type AiReportPendingAction,
  type DeterministicOptionGroupKey,
  type InternalReportTurnInput,
  type InternalReportTurnResult,
  type ReportGroupBy,
  type ReportMetric,
  type ReportSortDirection,
  type ReportSortField,
  type ReportTimeWindow,
  type SplitMethod,
} from "@/utils/ai-report-ui-types";
import {
  buildDeterministicOptionCatalog,
  reconcileReportSpecBehavior,
} from "./ai-report-deterministic-catalog";
import {
  REPORT_GROUP_BY_LABELS,
  REPORT_SPLIT_METHOD_LABELS,
  REPORT_TIME_WINDOW_LABELS,
} from "./report-labels";
import { createLocalIntentClassifier } from "@/utils/local-nlu";

export type {
  InternalReportTurnInput,
  InternalReportTurnResult,
} from "@/utils/ai-report-ui-types";

const REPORT_ENTITY_TYPE = {
  USER: "USER",
  GROUP: "GROUP",
} as const;

const REPORT_SORT_FIELD_LABELS: Readonly<Record<string, string>> = {
  expense_date: "Expense Date",
  amount_cents: "Amount",
  category: "Category",
  description: "Description",
  cycle_slug: "Cycle",
  split_method: "Split Method",
  is_locked: "Lock Status",
  currency: "Currency",
  SUM_AMOUNT: "Total Amount",
  COUNT: "Count",
  AVG_AMOUNT: "Average Amount",
  MAX_EXPENSE_DATE: "Latest Date",
};

const REPORT_NLU_INTENT = {
  UNSUPPORTED_BALANCE: "UNSUPPORTED_BALANCE",
  UNSUPPORTED_SETTLEMENT: "UNSUPPORTED_SETTLEMENT",
  UNSUPPORTED_PDF_EMAIL: "UNSUPPORTED_PDF_EMAIL",
  UNSUPPORTED_CHART: "UNSUPPORTED_CHART",
  UNSUPPORTED_WRITE: "UNSUPPORTED_WRITE",
  AMBIGUOUS_MONEY: "AMBIGUOUS_MONEY",
} as const;

const REPORT_LOCAL_NLU = createLocalIntentClassifier([
  {
    id: REPORT_NLU_INTENT.UNSUPPORTED_PDF_EMAIL,
    examples: [
      "export this as pdf",
      "download report as pdf",
      "save pdf copy",
      "pdf export",
      "send email reminder",
      "email this report to someone",
    ],
    requiredConcepts: [
      ["export", "download", "save", "send", "email"],
      ["pdf", "email", "sms", "notification", "reminder"],
    ],
    antiConcepts: ["csv"],
  },
  {
    id: REPORT_NLU_INTENT.UNSUPPORTED_WRITE,
    examples: [
      "log a $50 dinner for me",
      "I just paid $25 for uber record it please",
      "add a new expense",
      "record $30 lunch",
      "delete all my food expenses",
      "edit my last expense",
      "enter a grocery bill",
    ],
    requiredConcepts: [
      ["log", "add", "record", "enter", "submit", "delete", "edit", "post"],
      [
        "expense",
        "dinner",
        "lunch",
        "breakfast",
        "coffee",
        "meal",
        "bill",
        "receipt",
        "grocery",
        "uber",
        "taxi",
        "ride",
        "flight",
        "hotel",
        "purchase",
        "payment",
        "transaction",
      ],
    ],
    antiConcepts: [
      "filter",
      "column",
      "sort",
      "report",
      "title",
      "description",
      "metric",
      "cycle",
      "icon",
      "default",
      "behavior",
      "window",
      "group",
    ],
    moneyAmountBonus: 0.12,
  },
  {
    id: REPORT_NLU_INTENT.UNSUPPORTED_BALANCE,
    examples: [
      "who owes me money",
      "what is my net balance",
      "unsettled balance",
      "how much do I owe",
      "debt simplification",
    ],
    requiredConcepts: [["owe", "debt", "unsettled", "balance"]],
    antiConcepts: ["bank"],
  },
  {
    id: REPORT_NLU_INTENT.UNSUPPORTED_SETTLEMENT,
    examples: [
      "show settlement history",
      "reimbursements and payouts",
      "settle up transfers",
    ],
    requiredConcepts: [["settlement", "settle", "reimbursement", "payout"]],
  },
  {
    id: REPORT_NLU_INTENT.UNSUPPORTED_CHART,
    examples: [
      "show a pie chart of my spending",
      "bar graph by category",
      "line plot over time",
      "show kpi cards",
      "hide the table",
    ],
    requiredConcepts: [["chart", "graph", "plot", "kpi"]],
    antiConcepts: ["icon"],
  },
  {
    id: REPORT_NLU_INTENT.AMBIGUOUS_MONEY,
    examples: [
      "how much is my total money",
      "how much money do I have",
      "my total money",
      "my cash wallet bank balance",
    ],
    requiredConcepts: [["money", "cash", "wallet", "fund", "bank"]],
    antiConcepts: [
      "owe",
      "debt",
      "category",
      "payer",
      "member",
      "grocery",
      "dining",
      "food",
      "travel",
      "utility",
      "entertainment",
      "locked",
      "cycle",
      "month",
      "year",
    ],
  },
]);

const REPORT_NLU_MESSAGES: Readonly<
  Record<
    Exclude<
      (typeof REPORT_NLU_INTENT)[keyof typeof REPORT_NLU_INTENT],
      typeof REPORT_NLU_INTENT.AMBIGUOUS_MONEY
    >,
    string
  >
> = {
  [REPORT_NLU_INTENT.UNSUPPORTED_PDF_EMAIL]:
    "Sending emails/messages and PDF exports are not supported in v1 expense reports. You can filter your report and use CSV export from the report view.",
  [REPORT_NLU_INTENT.UNSUPPORTED_WRITE]:
    "Expense reports are read-only in v1, so you cannot add, edit, or delete expenses here. Use the Expenses page to manage individual entries.",
  [REPORT_NLU_INTENT.UNSUPPORTED_BALANCE]:
    "Net balances, unsettled balances, and who-owes-whom calculations are not supported in expense reports yet. Reports cover base expenses, categories, payers, groups, cycles, split methods, and lock status.",
  [REPORT_NLU_INTENT.UNSUPPORTED_SETTLEMENT]:
    "Settlements and reimbursement tracking are not included in expense reports. You can report on base shared expenses by category, payer, group, cycle, split method, or lock status.",
  [REPORT_NLU_INTENT.UNSUPPORTED_CHART]:
    "Charts, KPI cards, and hiding the data table are not supported in v1 expense reports. Reports display structured tables with grouping, metrics, sorting, and CSV export.",
};

const UNSUPPORTED_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  message: string;
}> = [
  {
    pattern:
      /\b(net\s+balance(?:s)?|unsettled\s+balance(?:s)?|unsettled|who\s+owes(?:\s+whom)?|owes\s+me|i\s+owe|debt\s+simplif\w*|balance\s+owed)\b/i,
    message:
      "Net balances, unsettled balances, and who-owes-whom calculations are not supported in expense reports yet. Reports cover base expenses, categories, payers, groups, cycles, split methods, and lock status.",
  },
  {
    pattern:
      /\b(settlements?|settle\s+up|payout(?:s)?|reimbursement(?:s)?|payment\s+confirm(?:ation|ed)?|transfer\s+history)\b/i,
    message:
      "Settlements and reimbursement tracking are not included in expense reports. You can report on base shared expenses by category, payer, group, cycle, split method, or lock status.",
  },
  {
    pattern:
      /\b(my\s+(?:personal\s+)?share|personal\s+(?:split\s+)?share(?:s)?|individual\s+share|per[\s-]?person\s+owed|each\s+person(?:'s)?\s+owed)\b/i,
    message:
      "Personal split share calculations are not supported in v1 expense reports. Reports aggregate full base expense amounts by category, payer, cycle, group, split method, or lock status.",
  },
  {
    pattern:
      /\b(receipt\s+(?:link(?:s)?|url(?:s)?|image(?:s)?|photo(?:s)?|file(?:s)?|attachment(?:s)?)|download\s+receipts?)\b/i,
    message:
      "Receipt links and attachments are not available in expense report exports. You can filter and export expense dates, descriptions, categories, payers, amounts, split methods, and lock status.",
  },
  {
    pattern:
      /\b((?:min|max|minimum|maximum)\s+amount|amount\s+range|(?:over|under|more\s+than|less\s+than|above|below|at\s+least|at\s+most|greater\s+than|fewer\s+than)\s+[$€£¥]?\d+|between\s+[$€£¥]?\d+\s+and\s+[$€£¥]?\d+)\b/i,
    message:
      "Min/max amount range filters are not supported in v1 expense reports. You can sort expenses by amount (highest or lowest) and filter by category, payer, split method, lock status, or search term.",
  },
  {
    pattern:
      /\b(?:add|include|show|enable)\s+(?:a\s+|an\s+|the\s+)?group\s+filter\b|\bfilter\s+(?:by|on)\s+group\b/i,
    message:
      "Group filtering is switched using the header group selector rather than a report filter bar control in v1.",
  },
  {
    pattern:
      /\b(?:this|last|past|previous)\s+week(?:'s)?\b|\bweekly\s+(?:report|summary|breakdown|expenses?)\b/i,
    message:
      "Weekly time windows are not supported in v1 expense reports. Reports use billing-cycle windows: Single Cycle, Trailing 3 Cycles, Trailing 6 Cycles, or Year to Date.",
  },
  {
    pattern:
      /\b(?:(?:pie|bar|line|donut|area|scatter)\s+(?:chart|graph|plot)s?(?!\s+icon\b)|kpi\s+cards?|hide\s+(?:the\s+)?table)\b/i,
    message:
      "Charts, KPI cards, and hiding the data table are not supported in v1 expense reports. Reports display structured tables with grouping, metrics, sorting, and CSV export.",
  },
  {
    pattern: /\bbudget\s+status\b/i,
    message:
      "Budget tracking and budget status are not supported in v1 expense reports. You can report on actual base shared expenses by category, payer, cycle, split method, or lock status.",
  },
  {
    pattern: /^\s*undo(?:\s+(?:that|last(?:\s+change)?))?\s*[.!?]*\s*$/i,
    message:
      "Undo is not supported in v1 report chat. You can reset the report or ask to change a specific filter, column, grouping, or sort option.",
  },
  {
    pattern:
      /\b(?:add|log|record|post|enter|submit|edit|update|modify|delete|remove)\s+(?:(?:a|an|the|my|all|last|latest|new|[$€£¥]\d+(?:\.\d+)?)\s+)*(?:[a-z]+\s+){0,2}expenses?(?!\s+(?:date|report|filter|column|table|summary))\b/i,
    message:
      "Expense reports are read-only in v1, so you cannot add, edit, or delete expenses here. Use the Expenses page to manage individual entries.",
  },
  {
    pattern:
      /\b(?:create|add|delete|remove|rename|edit|update|join|leave)\s+(?:(?:a|an|the|my|new)\s+)*group\b(?!\s*(?:by|column|filter))/i,
    message:
      "Managing groups is not supported from expense reports. Reports are read-only—use the Groups page to create or update groups.",
  },
  {
    pattern:
      /\b(?:send\s+(?:an?\s+)?(?:email|message|sms|text|notification|reminder)|email\s+(?:to\s+)?\w+|export\s+(?:to|as)\s+pdf|download\s+(?:as\s+)?pdf|pdf\s+export)\b/i,
    message:
      "Sending emails/messages and PDF exports are not supported in v1 expense reports. You can filter your report and use CSV export from the report view.",
  },
];

const ANALYTICAL_INTENT_RE =
  /\b(why|explain\s+why|recommend|suggest|advice|forecast|predict|anomal(?:y|ies)|unusual|compare\s+trend(?:s)?|summarize\s+insights?|budget\s+plan)\b/i;

const META_QUESTION_RE =
  /^(?:hi|hello|hey|yo|sup|howdy|good\s+(?:morning|afternoon|evening))\b|\b(?:what|which)\s+(?:columns?|fields?|filters?|options?|metrics?|dimensions?)\b|\bhow\s+are\s+you\b|\bcan\s+you\s+(?:help|explain|list|tell)\b|\bwhat\s+(?:can\s+i|do\s+you|are\s+the)\b/i;

const GENERIC_REPORT_CREATE_RE =
  /^\s*(?:please\s+)?(?:create|build|make|start|new|generate|show(?:\s+me)?|open)\s+(?:(?:a|an)\s+)?(?:new\s+)?(?:expense\s+)?report(?:\s+template|\s+builder)?\s*[.!?]?\s*$/i;

const CATEGORY_MATCHERS: ReadonlyArray<{
  category: string;
  pattern: RegExp;
}> = [
  {
    category: EXPENSE_CATEGORY.GROCERIES,
    pattern: /\b(grocer(?:y|ies)|supermarket|produce|costco|walmart)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.HOUSING_UTILITIES,
    pattern:
      /\b(housing|rent|utilit(?:y|ies)|electric(?:ity)?|water|internet|wifi|lease|hoa|power)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.DINING_SOCIAL,
    pattern:
      /\b(dining|social|food|restaurant(?:s)?|dinner|lunch|breakfast|brunch|coffee|cafe|meal(?:s)?|drinks?|bar(?!\s+(?:chart|graph|plot)s?))\b/i,
  },
  {
    category: EXPENSE_CATEGORY.TRAVEL_FUEL,
    pattern:
      /\b(travel|fuel|transport(?:ation)?|gas|petrol|uber|lyft|taxi|flight(?:s)?|hotel|train|bus|toll(?:s)?|parking|airbnb)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.SUPPLIES_MISC,
    pattern: /\b(supplies|supply|misc(?:ellaneous)?|household|cleaning)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.ENTERTAINMENT,
    pattern:
      /\b(entertainment|movie(?:s)?|cinema|concert(?:s)?|streaming|netflix|spotify|game(?:s)?|ticket(?:s)?)\b/i,
  },
  {
    category: EXPENSE_CATEGORY.GENERAL,
    pattern: /\b(general\s+categor(?:y|ies)|category\s+general)\b/i,
  },
];

const SPLIT_METHOD_MATCHERS: ReadonlyArray<{
  method: SplitMethod;
  pattern: RegExp;
}> = [
  { method: SPLIT_METHOD.EQUAL, pattern: /\bequal(?:ly)?(?:\s+split)?\b/i },
  {
    method: SPLIT_METHOD.PERCENTAGE,
    pattern: /\b(percentage|percent|%)(?:\s+split)?\b/i,
  },
  { method: SPLIT_METHOD.EXACT, pattern: /\bexact(?:\s+amount|\s+split)?\b/i },
  { method: SPLIT_METHOD.SHARES, pattern: /\bshares?(?:\s+split)?\b/i },
];

const GROUP_BY_MATCHERS: ReadonlyArray<{
  dimension: ReportGroupBy;
  pattern: RegExp;
}> = [
  {
    dimension: REPORT_GROUP_BY.CATEGORY,
    pattern: /\b(?:by|per|group(?:ed)?\s+by)\s+categor(?:y|ies)\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.PAID_BY,
    pattern:
      /\b(?:(?:by|per|group(?:ed)?\s+by)\s+(?:payer|member|person|who\s+paid)|who\s+paid)\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.CYCLE_SLUG,
    pattern:
      /\b(?:by|per|group(?:ed)?\s+by)\s+(?:month(?:s)?|cycle(?:s)?|billing\s+cycle(?:s)?)\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.GROUP_ID,
    pattern: /\b(?:by|per|group(?:ed)?\s+by)\s+(?:split\s+)?group(?:s)?\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.SPLIT_METHOD,
    pattern:
      /\b(?:by|per|group(?:ed)?\s+by)\s+split(?!\s+group(?:s)?\b)(?:\s+method(?:s)?)?\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.IS_LOCKED,
    pattern: /\b(?:by|per|group(?:ed)?\s+by)\s+lock(?:\s+status)?\b/i,
  },
];

const ITEMIZED_RE =
  /\b(itemized|individual(?:\s+expenses?)?|list\s+(?:all\s+)?expenses?|no\s+grouping|ungroup(?:ed)?|line\s+items?|row\s+by\s+row)\b/i;

const METRIC_MATCHERS: ReadonlyArray<{
  metric: ReportMetric;
  pattern: RegExp;
}> = [
  {
    metric: REPORT_METRIC.SUM_AMOUNT,
    pattern: /\b(total(?:s)?|sum(?:med)?|total\s+spend(?:ing)?|how\s+much)\b/i,
  },
  {
    metric: REPORT_METRIC.COUNT,
    pattern:
      /\b(count(?:s)?|number\s+of|how\s+many|expense\s+count|transaction\s+count)\b/i,
  },
  {
    metric: REPORT_METRIC.AVG_AMOUNT,
    pattern: /\b(average(?:s)?|avg|mean\s+(?:amount|spend|value|cost|expense))\b/i,
  },
  {
    metric: REPORT_METRIC.MAX_EXPENSE_DATE,
    pattern: /\b(latest\s+date|most\s+recent(?:\s+date)?|last\s+expense\s+date)\b/i,
  },
];

const VALID_SORT_FIELDS = new Set<string>(Object.values(REPORT_SORT_FIELD));

const SORT_FIELD_TO_METRIC: Partial<Record<ReportSortField, ReportMetric>> = {
  [REPORT_SORT_FIELD.SUM_AMOUNT]: REPORT_METRIC.SUM_AMOUNT,
  [REPORT_SORT_FIELD.COUNT]: REPORT_METRIC.COUNT,
  [REPORT_SORT_FIELD.AVG_AMOUNT]: REPORT_METRIC.AVG_AMOUNT,
  [REPORT_SORT_FIELD.MAX_EXPENSE_DATE]: REPORT_METRIC.MAX_EXPENSE_DATE,
};

function cloneSpec(spec: ReportSpecRequest): ReportSpecRequest {
  return {
    schemaVersion: 1,
    dataset: spec.dataset,
    timeWindow: spec.timeWindow,
    groupBy: [...spec.groupBy],
    metrics: [...spec.metrics],
    ...(spec.columns?.length ? { columns: [...spec.columns] } : {}),
    filters: {
      ...(spec.filters.date !== undefined ? { date: spec.filters.date } : {}),
      ...(spec.filters.dateFrom !== undefined
        ? { dateFrom: spec.filters.dateFrom }
        : {}),
      ...(spec.filters.dateTo !== undefined
        ? { dateTo: spec.filters.dateTo }
        : {}),
      ...(spec.filters.categories?.length
        ? { categories: [...spec.filters.categories] }
        : {}),
      ...(spec.filters.paidByIds?.length
        ? { paidByIds: [...spec.filters.paidByIds] }
        : {}),
      ...(spec.filters.splitMethods?.length
        ? { splitMethods: [...spec.filters.splitMethods] }
        : {}),
      ...(spec.filters.isLocked !== undefined
        ? { isLocked: spec.filters.isLocked }
        : {}),
      ...(spec.filters.search !== undefined
        ? { search: spec.filters.search }
        : {}),
    },
    filterControls: (spec.filterControls ?? []).map((ctrl) => ({
      ...ctrl,
      ...(ctrl.searchFields ? { searchFields: [...ctrl.searchFields] } : {}),
    })),
    sort: {
      field: spec.sort.field,
      direction: spec.sort.direction,
    },
    ...(spec.icon ? { icon: spec.icon } : {}),
    ...(spec.iconColor ? { iconColor: spec.iconColor } : {}),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findUnsupportedReason(message: string): string | null {
  for (const entry of UNSUPPORTED_PATTERNS) {
    if (entry.pattern.test(message)) {
      return entry.message;
    }
  }
  return null;
}

function extractTimeWindow(message: string): ReportTimeWindow | null {
  if (
    /\b(?:last|past|trailing)\s+(?:3|three)\s*(?:months?|cycles?|m|mos?)\b/i.test(
      message,
    )
  ) {
    return REPORT_TIME_WINDOW.TRAILING_3_CYCLES;
  }
  if (
    /\b(?:last|past|trailing)\s+(?:6|six)\s*(?:months?|cycles?|m|mos?)\b/i.test(
      message,
    ) ||
    /\b(?:monthly\s+trend|over\s+time)\b/i.test(message)
  ) {
    return REPORT_TIME_WINDOW.TRAILING_6_CYCLES;
  }
  if (/\b(?:ytd|year[\s-]+to[\s-]+date|this\s+year)\b/i.test(message)) {
    return REPORT_TIME_WINDOW.YEAR_TO_DATE;
  }
  if (
    /\b(?:compare\b|vs\.?\b|versus\b|(?:last|previous)\s+month)\b/i.test(
      message,
    )
  ) {
    return REPORT_TIME_WINDOW.TRAILING_3_CYCLES;
  }
  if (
    /\b(?:this\s+month|current\s+(?:month|cycle)|single\s+cycle|1\s+cycle)\b/i.test(
      message,
    )
  ) {
    return REPORT_TIME_WINDOW.SINGLE_CYCLE;
  }
  return null;
}

function isValidIsoDate(isoDate: string): boolean {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match?.[1] || !match[2] || !match[3]) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function validateDateRangePair(
  startDate: string,
  endDate: string,
):
  | { kind: "RANGE"; dateFrom: string; dateTo: string }
  | { kind: "INVALID"; message: string } {
  if (!isValidIsoDate(startDate)) {
    return {
      kind: "INVALID",
      message: `${startDate} is not a valid calendar date. Please provide a valid YYYY-MM-DD date range.`,
    };
  }
  if (!isValidIsoDate(endDate)) {
    return {
      kind: "INVALID",
      message: `${endDate} is not a valid calendar date. Please provide a valid YYYY-MM-DD date range.`,
    };
  }
  if (startDate > endDate) {
    return {
      kind: "INVALID",
      message: `Start date (${startDate}) is after end date (${endDate}). Please confirm which date range you want.`,
    };
  }
  return { kind: "RANGE", dateFrom: startDate, dateTo: endDate };
}

function extractDateFilter(message: string):
  | { kind: "NONE" }
  | { kind: "RANGE"; dateFrom: string; dateTo: string }
  | { kind: "SINGLE"; date: string }
  | { kind: "INVALID"; message: string } {
  const betweenMatch = message.match(
    /\b(?:between|from)\s+(\d{4}-\d{2}-\d{2})\s+(?:and|to|through|until)\s+(\d{4}-\d{2}-\d{2})\b/i,
  );
  if (betweenMatch?.[1] && betweenMatch[2]) {
    return validateDateRangePair(betweenMatch[1], betweenMatch[2]);
  }
  const startEndMatch = message.match(
    /\bstart\s+date\s+(\d{4}-\d{2}-\d{2})\s+(?:and\s+)?end\s+date\s+(\d{4}-\d{2}-\d{2})\b/i,
  );
  if (startEndMatch?.[1] && startEndMatch[2]) {
    return validateDateRangePair(startEndMatch[1], startEndMatch[2]);
  }
  const singleDateMatch = message.match(
    /\b(?:on\s+date|on|date)\s+(\d{4}-\d{2}-\d{2})\b/i,
  );
  if (singleDateMatch?.[1]) {
    if (!isValidIsoDate(singleDateMatch[1])) {
      return {
        kind: "INVALID",
        message: `${singleDateMatch[1]} is not a valid calendar date. Please provide a valid YYYY-MM-DD date.`,
      };
    }
    return { kind: "SINGLE", date: singleDateMatch[1] };
  }
  return { kind: "NONE" };
}

function extractCategories(message: string): string[] {
  const matched: string[] = [];
  for (const entry of CATEGORY_MATCHERS) {
    if (entry.pattern.test(message)) {
      matched.push(entry.category);
    }
  }
  return matched;
}

function extractSplitMethods(message: string): SplitMethod[] {
  const matched: SplitMethod[] = [];
  for (const entry of SPLIT_METHOD_MATCHERS) {
    if (entry.pattern.test(message)) {
      matched.push(entry.method);
    }
  }
  return matched;
}

function extractIsLocked(message: string): boolean | null | undefined {
  const negatedLockedRe =
    /\b(?:unlocked|(?:not(?:\s+yet)?|haven'?t|hasn'?t|isn'?t|aren'?t|never)\s+locked)\b/gi;
  const hasUnlocked =
    /\b(?:unlocked|open\s+(?:expenses?|cycles?)|unfrozen|(?:not(?:\s+yet)?|haven'?t|hasn'?t|isn'?t|aren'?t|never)\s+locked)\b/i.test(
      message,
    );
  const withoutNegatedLocked = message.replace(negatedLockedRe, " ");
  const hasLocked = /\blocked(?:\s+(?:expenses?|cycles?))?\b/i.test(
    withoutNegatedLocked,
  );
  if (hasLocked && hasUnlocked) {
    return null;
  }
  if (hasUnlocked) {
    return false;
  }
  if (hasLocked) {
    return true;
  }
  return undefined;
}

function extractSearchTerm(message: string): string | null {
  const quoted = message.match(/["“]([^"”]{1,200})["”]/)?.[1]?.trim();
  if (quoted) {
    return quoted.slice(0, AI_REPORT_LIMITS.MAX_SEARCH_LENGTH);
  }
  const keywordMatch = message.match(
    /\b(?:containing|matching|search(?:\s+for)?|with\s+keyword)\s+([A-Za-z0-9][A-Za-z0-9\s'&._-]{0,60})/i,
  );
  if (!keywordMatch?.[1]) {
    return null;
  }
  const cleaned = keywordMatch[1]
    .replace(/\s+(?:in|for|by|sorted?|grouped?|during|from|last|this)\b.*$/i, "")
    .replace(/[.,;!?]+$/, "")
    .trim();
  if (!cleaned) {
    return null;
  }
  return cleaned.slice(0, AI_REPORT_LIMITS.MAX_SEARCH_LENGTH);
}

const GROUP_BY_TOKEN_MATCHERS: ReadonlyArray<{
  dimension: ReportGroupBy;
  pattern: RegExp;
}> = [
  {
    dimension: REPORT_GROUP_BY.CATEGORY,
    pattern: /^(?:the\s+)?categor(?:y|ies)\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.PAID_BY,
    pattern: /^(?:the\s+)?(?:paid\s*by|payer(?:s)?|member(?:s)?|person|who\s+paid)\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.CYCLE_SLUG,
    pattern: /^(?:the\s+)?(?:month(?:s)?|cycle(?:s)?|billing\s+cycle(?:s)?)\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.GROUP_ID,
    pattern: /^(?:the\s+)?(?:split\s+)?group(?:s)?\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.SPLIT_METHOD,
    pattern: /^(?:the\s+)?split(?!\s+group(?:s)?\b)(?:\s+method(?:s)?)?\b/i,
  },
  {
    dimension: REPORT_GROUP_BY.IS_LOCKED,
    pattern: /^(?:the\s+)?lock(?:\s+status)?\b/i,
  },
];

function extractGroupBy(message: string): {
  matched: boolean;
  groupBy: ReportGroupBy[];
} {
  if (ITEMIZED_RE.test(message)) {
    return { matched: true, groupBy: [] };
  }
  const matched: ReportGroupBy[] = [];
  const clauseMatch = message.match(/\b(?:group(?:ed)?\s+by|per|by)\s+([^.;!?\n]+)/i);
  if (clauseMatch?.[1]) {
    const trimmedClause = clauseMatch[1].replace(
      /\s+\b(?:sort(?:ed)?|order(?:ed)?|filter(?:ed)?|for|in|during|with)\b.*$/i,
      "",
    );
    const segments = trimmedClause
      .split(/\s*(?:,|&|\band\b|\bthen\b|\/)\s*/i)
      .map((s) => s.replace(/^(?:by|per)\s+/i, "").trim())
      .filter(Boolean);
    for (const segment of segments) {
      for (const entry of GROUP_BY_TOKEN_MATCHERS) {
        if (entry.pattern.test(segment)) {
          if (!matched.includes(entry.dimension)) {
            matched.push(entry.dimension);
          }
          break;
        }
      }
    }
  }
  for (const entry of GROUP_BY_MATCHERS) {
    if (entry.pattern.test(message) && !matched.includes(entry.dimension)) {
      matched.push(entry.dimension);
    }
  }
  return {
    matched: matched.length > 0,
    groupBy: matched.slice(0, 3),
  };
}

function extractMetrics(message: string): ReportMetric[] {
  const matched: ReportMetric[] = [];
  for (const entry of METRIC_MATCHERS) {
    if (entry.pattern.test(message) && !matched.includes(entry.metric)) {
      matched.push(entry.metric);
    }
  }
  return matched;
}

function extractSort(
  message: string,
  targetKey?: string | null,
  isGrouped = true,
): Partial<ReportSpecRequest["sort"]> | null {
  let field: ReportSortField | undefined;
  let direction: ReportSortDirection | undefined;

  if (targetKey && VALID_SORT_FIELDS.has(targetKey)) {
    field = targetKey as ReportSortField;
  }

  if (
    /\b(?:highest|largest|biggest|top|most\s+expensive|desc(?:ending)?)\b/i.test(
      message,
    )
  ) {
    direction = REPORT_SORT_DIRECTION.DESC;
  } else if (
    /\b(?:lowest|smallest|cheapest|least\s+expensive|asc(?:ending)?)\b/i.test(
      message,
    )
  ) {
    direction = REPORT_SORT_DIRECTION.ASC;
  }

  if (/\b(?:newest|most\s+recent|latest)\b/i.test(message)) {
    direction = REPORT_SORT_DIRECTION.DESC;
    field = isGrouped
      ? REPORT_SORT_FIELD.MAX_EXPENSE_DATE
      : REPORT_SORT_FIELD.EXPENSE_DATE;
  } else if (/\boldest\b/i.test(message)) {
    direction = REPORT_SORT_DIRECTION.ASC;
    field = isGrouped
      ? REPORT_SORT_FIELD.MAX_EXPENSE_DATE
      : REPORT_SORT_FIELD.EXPENSE_DATE;
  }

  if (
    /\b(?:by\s+count|sort(?:ed)?(?:\s+by)?\s+count|most\s+frequent|fewest)\b/i.test(
      message,
    )
  ) {
    field = REPORT_SORT_FIELD.COUNT;
    if (/\bfewest\b/i.test(message)) {
      direction = REPORT_SORT_DIRECTION.ASC;
    } else if (!direction) {
      direction = REPORT_SORT_DIRECTION.DESC;
    }
  } else if (
    /\b(?:(?:by|sort(?:ed)?(?:\s+by)?)\s+(?:average|avg))\b/i.test(message)
  ) {
    field = REPORT_SORT_FIELD.AVG_AMOUNT;
  } else if (
    /\b(?:(?:by|sort(?:ed)?(?:\s+by)?)\s+(?:amount|total|spend(?:ing)?))\b/i.test(
      message,
    )
  ) {
    field = isGrouped
      ? REPORT_SORT_FIELD.SUM_AMOUNT
      : REPORT_SORT_FIELD.AMOUNT_CENTS;
  } else if (/\b(?:by\s+date|sort(?:ed)?(?:\s+by)?\s+date)\b/i.test(message)) {
    field = isGrouped
      ? REPORT_SORT_FIELD.MAX_EXPENSE_DATE
      : REPORT_SORT_FIELD.EXPENSE_DATE;
  } else if (/\bsort(?:ed)?\s+(?:by\s+)?category\b/i.test(message)) {
    field = REPORT_SORT_FIELD.CATEGORY;
  } else if (/\bsort(?:ed)?\s+(?:by\s+)?cycle\b/i.test(message)) {
    field = REPORT_SORT_FIELD.CYCLE_SLUG;
  } else if (/\bsort(?:ed)?\s+(?:by\s+)?description\b/i.test(message)) {
    field = REPORT_SORT_FIELD.DESCRIPTION;
  } else if (/\bsort(?:ed)?\s+(?:by\s+)?split(?:\s+method)?\b/i.test(message)) {
    field = REPORT_SORT_FIELD.SPLIT_METHOD;
  }

  if (
    !field &&
    /\b(?:top\s+\d+|highest|largest|biggest|most\s+expensive|lowest|smallest|cheapest|least\s+expensive)\b/i.test(
      message,
    )
  ) {
    field = isGrouped
      ? REPORT_SORT_FIELD.SUM_AMOUNT
      : REPORT_SORT_FIELD.AMOUNT_CENTS;
  }

  if (!field && !direction) {
    return null;
  }
  if (!field && direction) {
    return { direction };
  }
  if (field && !direction) {
    if (
      field === REPORT_SORT_FIELD.SUM_AMOUNT ||
      field === REPORT_SORT_FIELD.AMOUNT_CENTS
    ) {
      return { field, direction: REPORT_SORT_DIRECTION.DESC };
    }
    return { field };
  }
  return { field, direction };
}

function matchPayers(
  message: string,
  availablePayers: ReadonlyArray<{ id: string; label: string }>,
): {
  status: "NONE" | "SINGLE" | "AMBIGUOUS";
  matches: Array<{ id: string; label: string }>;
} {
  if (availablePayers.length === 0) {
    return { status: "NONE", matches: [] };
  }

  const fullMatches: Array<{ id: string; label: string }> = [];
  for (const payer of availablePayers) {
    const trimmed = payer.label.trim();
    if (!trimmed) continue;
    const fullRe = new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, "i");
    if (fullRe.test(message)) {
      fullMatches.push({ id: payer.id, label: trimmed });
    }
  }
  if (fullMatches.length === 1) {
    return { status: "SINGLE", matches: fullMatches };
  }
  if (fullMatches.length > 1) {
    return { status: "AMBIGUOUS", matches: fullMatches };
  }

  const tokenMatches = new Map<string, { id: string; label: string }>();
  for (const payer of availablePayers) {
    const trimmed = payer.label.trim();
    const firstToken = trimmed.split(/\s+/)[0];
    if (!firstToken || firstToken.length < 3) continue;
    const tokenRe = new RegExp(`\\b${escapeRegExp(firstToken)}\\b`, "i");
    if (tokenRe.test(message)) {
      tokenMatches.set(payer.id, { id: payer.id, label: trimmed });
    }
  }

  const matches = [...tokenMatches.values()];
  if (matches.length === 1) {
    return { status: "SINGLE", matches };
  }
  if (matches.length > 1) {
    return { status: "AMBIGUOUS", matches };
  }
  return { status: "NONE", matches: [] };
}

function buildSuggestedMetadata(
  spec: ReportSpecRequest,
  anchorCycleSlug: string,
): { suggestedName: string; suggestedDescription: string } {
  const windowLabel =
    REPORT_TIME_WINDOW_LABELS[spec.timeWindow] ?? spec.timeWindow;
  const categories = spec.filters.categories ?? [];
  const prefix =
    categories.length === 1
      ? `${categories[0]} `
      : categories.length > 1
        ? "Filtered "
        : "";
  const modeLabel =
    spec.groupBy.length === 0
      ? spec.metrics.length > 0
        ? "Summary"
        : "Itemized Expenses"
      : `By ${spec.groupBy
          .map((dim) => REPORT_GROUP_BY_LABELS[dim] ?? dim)
          .join(" & ")}`;
  const suggestedName = (
    spec.groupBy.length === 0
      ? spec.metrics.length > 0
        ? `${prefix || "Expense "}${modeLabel}`
        : `${prefix}${modeLabel}`
      : `${prefix}Expenses ${modeLabel}`
  ).slice(0, 80);

  const filterParts: string[] = [];
  if (categories.length > 0) {
    filterParts.push(`Categories: ${categories.join(", ")}`);
  }
  if (spec.filters.splitMethods && spec.filters.splitMethods.length > 0) {
    filterParts.push(
      `Split: ${spec.filters.splitMethods
        .map((m) => REPORT_SPLIT_METHOD_LABELS[m] ?? m)
        .join(", ")}`,
    );
  }
  if (typeof spec.filters.isLocked === "boolean") {
    filterParts.push(spec.filters.isLocked ? "Locked only" : "Unlocked only");
  }
  if (spec.filters.search) {
    filterParts.push(`Search: "${spec.filters.search}"`);
  }
  if (spec.filters.paidByIds && spec.filters.paidByIds.length > 0) {
    filterParts.push(`Payer filter active (${spec.filters.paidByIds.length})`);
  }

  const filterSuffix =
    filterParts.length > 0 ? ` (${filterParts.join(" · ")})` : "";
  const suggestedDescription = `${windowLabel} anchored at ${anchorCycleSlug}${filterSuffix}`;
  return { suggestedName, suggestedDescription };
}

function buildChangeSummary(changes: string[]): string | null {
  if (changes.length === 0) {
    return null;
  }
  return changes.join("; ");
}

function makeHandledResult(params: {
  spec: ReportSpecRequest;
  anchorCycleSlug: string;
  availablePayers: Array<{ id: string; label: string }>;
  changes: string[];
  assistantMessage?: string;
  suggestedName?: string | null;
  suggestedDescription?: string | null;
}): InternalReportTurnResult {
  const reconciled = reconcileReportSpecBehavior(params.spec);
  const metadata = buildSuggestedMetadata(reconciled, params.anchorCycleSlug);
  const changeSummary = buildChangeSummary(params.changes);
  const defaultMessage = changeSummary
    ? `Updated report: ${changeSummary}.`
    : "Here is your report setup. Choose filters, grouping, metrics, or sort options below to refine it.";

  return {
    outcome: AI_REPORT_INTERNAL_OUTCOME.HANDLED,
    assistantMessage: params.assistantMessage ?? defaultMessage,
    suggestedName:
      params.suggestedName !== undefined
        ? params.suggestedName
        : metadata.suggestedName,
    suggestedDescription:
      params.suggestedDescription !== undefined
        ? params.suggestedDescription
        : metadata.suggestedDescription,
    spec: reconciled,
    clarificationCandidates: [],
    optionCatalog: buildDeterministicOptionCatalog(reconciled, {
      availablePayers: params.availablePayers,
    }),
    changeSummary,
  };
}

function makeNeedsAiResult(
  spec: ReportSpecRequest,
  availablePayers: Array<{ id: string; label: string }>,
): InternalReportTurnResult {
  return {
    outcome: AI_REPORT_INTERNAL_OUTCOME.NEEDS_AI,
    assistantMessage: "",
    suggestedName: null,
    suggestedDescription: null,
    spec: null,
    clarificationCandidates: [],
    optionCatalog: buildDeterministicOptionCatalog(spec, { availablePayers }),
    changeSummary: null,
  };
}

function makeUnsupportedResult(
  spec: ReportSpecRequest,
  availablePayers: Array<{ id: string; label: string }>,
  message: string,
): InternalReportTurnResult {
  return {
    outcome: AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED,
    assistantMessage: message,
    suggestedName: null,
    suggestedDescription: null,
    spec: null,
    clarificationCandidates: [],
    optionCatalog: buildDeterministicOptionCatalog(spec, { availablePayers }),
    changeSummary: null,
  };
}

function makeClarifyResult(
  spec: ReportSpecRequest,
  availablePayers: Array<{ id: string; label: string }>,
  matches: Array<{ id: string; label: string }>,
): InternalReportTurnResult {
  const labels = matches.map((m) => m.label).join(", ");
  return {
    outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
    assistantMessage: `Multiple members match your request: ${labels}. Which payer did you mean?`,
    suggestedName: null,
    suggestedDescription: null,
    spec: null,
    clarificationCandidates: matches.map((m) => ({
      id: m.id,
      label: m.label,
      entityType: REPORT_ENTITY_TYPE.USER,
    })),
    quickChips: matches.map((m) => m.label),
    optionCatalog: buildDeterministicOptionCatalog(spec, { availablePayers }),
    changeSummary: null,
  };
}

function upsertFilterControl(
  spec: ReportSpecRequest,
  nextControl: ReportSpecRequest["filterControls"][number],
): void {
  const existing = [...(spec.filterControls ?? [])];
  const idx = existing.findIndex((c) => c.key === nextControl.key);
  if (idx === -1) {
    existing.push(nextControl);
    spec.filterControls = existing;
    return;
  }
  const current = existing[idx];
  if (!current) return;
  if (
    nextControl.control === REPORT_FILTER_CONTROL.SEARCH &&
    nextControl.searchFields?.length
  ) {
    const mergedFields = Array.from(
      new Set([
        ...(current.searchFields ?? [REPORT_SEARCHABLE_FIELD.DESCRIPTION]),
        ...nextControl.searchFields,
      ]),
    );
    existing[idx] = {
      ...current,
      control: REPORT_FILTER_CONTROL.SEARCH,
      searchFields: mergedFields,
    };
  } else {
    existing[idx] = nextControl;
  }
  spec.filterControls = existing;
}

function removeFilterControlByKey(
  spec: ReportSpecRequest,
  key: ReportFilterKey,
): boolean {
  const before = spec.filterControls ?? [];
  const next = before.filter((c) => c.key !== key);
  const removed = next.length !== before.length;
  spec.filterControls = next;
  if (key === "expenseDate") {
    delete spec.filters.date;
    delete spec.filters.dateFrom;
    delete spec.filters.dateTo;
  } else if (key === "categories") {
    delete spec.filters.categories;
  } else if (key === "paidByIds") {
    delete spec.filters.paidByIds;
  } else if (key === "splitMethods") {
    delete spec.filters.splitMethods;
  } else if (key === "isLocked") {
    delete spec.filters.isLocked;
  } else if (key === "search") {
    delete spec.filters.search;
  }
  return removed;
}

function resolveRemoveFilterKey(
  message: string,
  targetKey?: string,
  pendingAction?: AiReportPendingAction | null,
  activeFilterKeys?: ReadonlySet<ReportFilterKey>,
): ReportFilterKey | null {
  if (
    targetKey &&
    (
      [
        "expenseDate",
        "categories",
        "paidByIds",
        "splitMethods",
        "isLocked",
        "search",
      ] as string[]
    ).includes(targetKey) &&
    /\b(?:remove|rmv|rm)\b/i.test(message)
  ) {
    return targetKey as ReportFilterKey;
  }
  if (!/\b(?:remove|rmv|rm|delete|hide|clear)\b/i.test(message)) {
    return null;
  }
  let candidate: ReportFilterKey | null = null;
  if (/\b(?:expense\s*)?date\b/i.test(message)) candidate = "expenseDate";
  else if (/\bcategor(?:y|ies)\b/i.test(message)) candidate = "categories";
  else if (/\bpaid\s*by\b|\bpayer\b/i.test(message)) candidate = "paidByIds";
  else if (/\bsplit(?:\s*method)?\b/i.test(message)) candidate = "splitMethods";
  else if (/\block(?:ed)?(?:\s*status)?\b/i.test(message)) candidate = "isLocked";
  else if (/\bsearch\b|\bdescription\b/i.test(message)) candidate = "search";
  if (!candidate) return null;
  const hasExplicitFilterContext =
    pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_FILTER ||
    /\bfilter\b/i.test(message);
  if (hasExplicitFilterContext) {
    return candidate;
  }
  if (activeFilterKeys?.has(candidate) && !/\bcolumn\b/i.test(message)) {
    return candidate;
  }
  return null;
}

function resolveColumnFilterControl(
  targetKey: string | undefined,
  message: string,
):
  | { kind: "ADD"; control: ReportSpecRequest["filterControls"][number]; label: string }
  | { kind: "CLARIFY_DATE" }
  | null {
  const key = (targetKey ?? "").trim();
  if (
    key === "expense_date" ||
    key === "expenseDate" ||
    key === "MAX_EXPENSE_DATE"
  ) {
    if (/\b(?:date\s*range|range|between|from)\b/i.test(message)) {
      return {
        kind: "ADD",
        control: {
          key: "expenseDate",
          label: "Expense Date",
          control: REPORT_FILTER_CONTROL.DATE_RANGE,
        },
        label: "Expense Date (Date Range)",
      };
    }
    if (/\b(?:single\s*date|single|exact)\b/i.test(message)) {
      return {
        kind: "ADD",
        control: {
          key: "expenseDate",
          label: "Expense Date",
          control: REPORT_FILTER_CONTROL.DATE,
        },
        label: "Expense Date (Single Date)",
      };
    }
    return { kind: "CLARIFY_DATE" };
  }
  if (key === "category") {
    return {
      kind: "ADD",
      control: {
        key: "categories",
        label: "Categories",
        control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
      },
      label: "Categories",
    };
  }
  if (key === "paid_by" || key === "paidById") {
    return {
      kind: "ADD",
      control: {
        key: "paidByIds",
        label: "Paid By",
        control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
      },
      label: "Paid By",
    };
  }
  if (key === "split_method" || key === "splitMethod") {
    return {
      kind: "ADD",
      control: {
        key: "splitMethods",
        label: "Split Method",
        control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
      },
      label: "Split Method",
    };
  }
  if (key === "is_locked" || key === "isLocked" || key === "lockState") {
    return {
      kind: "ADD",
      control: {
        key: "isLocked",
        label: "Locked Only",
        control: REPORT_FILTER_CONTROL.BOOLEAN,
      },
      label: "Lock Status",
    };
  }
  const searchFieldMap: Record<
    string,
    { field: ReportSearchableField; label: string }
  > = {
    description: {
      field: REPORT_SEARCHABLE_FIELD.DESCRIPTION,
      label: "Description",
    },
    amount_cents: {
      field: REPORT_SEARCHABLE_FIELD.AMOUNT_CENTS,
      label: "Amount",
    },
    amountCents: {
      field: REPORT_SEARCHABLE_FIELD.AMOUNT_CENTS,
      label: "Amount",
    },
    SUM_AMOUNT: {
      field: REPORT_SEARCHABLE_FIELD.AMOUNT_CENTS,
      label: "Amount",
    },
    AVG_AMOUNT: {
      field: REPORT_SEARCHABLE_FIELD.AMOUNT_CENTS,
      label: "Amount",
    },
    cycle_slug: {
      field: REPORT_SEARCHABLE_FIELD.CYCLE_SLUG,
      label: "Cycle",
    },
    cycleSlug: {
      field: REPORT_SEARCHABLE_FIELD.CYCLE_SLUG,
      label: "Cycle",
    },
  };
  const mapped = searchFieldMap[key];
  if (mapped) {
    return {
      kind: "ADD",
      control: {
        key: "search",
        label: "Search",
        control: REPORT_FILTER_CONTROL.SEARCH,
        searchFields: [mapped.field],
      },
      label: `Search (${mapped.label})`,
    };
  }
  return null;
}

const ADD_FILTER_FIELD_CHIPS: string[] = [
  "Expense Date",
  "Categories",
  "Paid By",
  "Split Method",
  "Lock Status",
  "Search",
];

function resolveAddFilterFieldKey(message: string): string | null {
  const trimmed = message
    .trim()
    .replace(/,\s*(?:please|pls|thanks?|thank\s+you|\.{3}|…)?\s*$/i, "")
    .replace(/(?:\s+(?:please|pls|thanks?|thank\s+you))+[.!?…,]*$/i, "")
    .replace(/[.!?…,]+$/g, "")
    .trim();
  const prefix =
    "(?:(?:add|include|show|enable|let\\s+me)\\s+(?:a\\s+|an\\s+|the\\s+)?)?(?:filter(?:\\s+(?:for|by|on))?\\s+)?";
  if (
    new RegExp(
      `^${prefix}(?:expense\\s*)?date(?:\\s+(?:range|filter|picker|selector|input))?(?:\\s+filter)?$`,
      "i",
    ).test(trimmed)
  ) {
    return "expense_date";
  }
  if (
    new RegExp(
      `^${prefix}categor(?:y|ies)(?:\\s+(?:filter|picker|selector))?$`,
      "i",
    ).test(trimmed)
  ) {
    return "category";
  }
  if (
    new RegExp(
      `^${prefix}(?:paid\\s*by|payer|member|person)(?:\\s+(?:filter|picker|selector))?$`,
      "i",
    ).test(trimmed)
  ) {
    return "paid_by";
  }
  if (
    new RegExp(
      `^${prefix}split(?:\\s*method)?(?:\\s+(?:filter|picker|selector))?$`,
      "i",
    ).test(trimmed)
  ) {
    return "split_method";
  }
  if (
    new RegExp(
      `^${prefix}lock(?:\\s*status|\\s*only)?(?:\\s+(?:filter|toggle))?$`,
      "i",
    ).test(trimmed)
  ) {
    return "is_locked";
  }
  if (
    new RegExp(
      `^${prefix}(?:search(?:\\s+(?:box|bar|input|field))?(?:\\s+(?:for|by|on)\\s+descriptions?)?|descriptions?)(?:\\s+filter)?$`,
      "i",
    ).test(trimmed)
  ) {
    return "description";
  }
  return null;
}

function extractRenameTitle(message: string): string | null {
  const match = message.match(
    /^\s*(?:offline\s+)?(?:rename(?:\s+(?:this\s+|the\s+)?report)?\s+(?:to|as)\s+|(?:set\s+)?title\s*(?::|to)\s+|call\s+it\s+)["']?(.+?)["']?\s*$/i,
  );
  if (!match || !match[1]) return null;
  const trimmed = match[1].trim().slice(0, 120);
  return trimmed.length > 0 ? trimmed : null;
}

function extractDescriptionText(message: string): string | null {
  const match = message.match(
    /^\s*(?:set\s+description\s+to|description\s*:)\s+["']?(.+?)["']?\s*$/i,
  );
  if (!match || !match[1]) return null;
  const trimmed = match[1].trim().slice(0, 500);
  return trimmed.length > 0 ? trimmed : null;
}

function extractIcon(message: string): ReportIcon | null {
  if (!/\bicon\b/i.test(message)) return null;
  const iconMap: ReadonlyArray<[RegExp, ReportIcon]> = [
    [/\bbar\s*chart\b/i, REPORT_ICON.BAR_CHART],
    [/\bpie\s*chart\b/i, REPORT_ICON.PIE_CHART],
    [/\btrend(?:ing)?\b/i, REPORT_ICON.TRENDING_UP],
    [/\breceipt\b/i, REPORT_ICON.RECEIPT],
    [/\bwallet\b/i, REPORT_ICON.WALLET],
    [/\bhome\b/i, REPORT_ICON.HOME],
    [/\bplane|travel\b/i, REPORT_ICON.PLANE],
    [/\butensils|food|dining\b/i, REPORT_ICON.UTENSILS],
    [/\bshopping\b/i, REPORT_ICON.SHOPPING_BAG],
    [/\bzap|utilities\b/i, REPORT_ICON.ZAP],
    [/\busers|members\b/i, REPORT_ICON.USERS],
    [/\bcalendar|date\b/i, REPORT_ICON.CALENDAR],
  ];
  for (const [pattern, icon] of iconMap) {
    if (pattern.test(message)) return icon;
  }
  return null;
}

function extractIconColor(message: string): ReportIconColor | null {
  if (!/\b(?:icon\s*)?color\b|\bicon\b/i.test(message)) return null;
  const colorMap: ReadonlyArray<[RegExp, ReportIconColor]> = [
    [/\bblue\b/i, REPORT_ICON_COLOR.BLUE],
    [/\bemerald|green\b/i, REPORT_ICON_COLOR.EMERALD],
    [/\bamber|yellow|orange\b/i, REPORT_ICON_COLOR.AMBER],
    [/\bviolet|purple\b/i, REPORT_ICON_COLOR.VIOLET],
    [/\brose|red|pink\b/i, REPORT_ICON_COLOR.ROSE],
    [/\bteal\b/i, REPORT_ICON_COLOR.TEAL],
    [/\bindigo\b/i, REPORT_ICON_COLOR.INDIGO],
    [/\bslate|gray|grey\b/i, REPORT_ICON_COLOR.SLATE],
  ];
  for (const [pattern, color] of colorMap) {
    if (pattern.test(message)) return color;
  }
  return null;
}

function resolveCanonicalColumnKey(
  rawKeyOrLabel: string,
  allColumns: ReturnType<typeof deriveReportColumns>,
): { key: string; label: string } | null {
  const normalized = rawKeyOrLabel.trim().toLowerCase();
  const aliasMap: Record<string, string> = {
    expense_date: "expenseDate",
    group_id: "groupId",
    paid_by: "paidById",
    paidby: "paidById",
    split_method: "splitMethod",
    amount: "amountCents",
    amount_cents: "amountCents",
    is_locked: "isLocked",
    cycle_slug: "cycleSlug",
    sum_amount: "sumAmountCents",
    avg_amount: "avgAmountCents",
    max_expense_date: "maxExpenseDate",
  };
  const mappedKey = aliasMap[normalized] ?? rawKeyOrLabel.trim();
  const found = allColumns.find(
    (col) =>
      col.key.toLowerCase() === mappedKey.toLowerCase() ||
      col.label.toLowerCase() === normalized,
  );
  return found ? { key: found.key, label: found.label } : null;
}

function applyColumnAddOrRemove(
  spec: ReportSpecRequest,
  mode: "ADD" | "REMOVE",
  rawKeyOrLabel: string,
  anchorCycleSlug: string,
  availablePayers: Array<{ id: string; label: string }>,
): InternalReportTurnResult | null {
  const allCols = deriveReportColumns({
    ...spec,
    columns: undefined,
  } as Parameters<typeof deriveReportColumns>[0]);
  const currentCols = deriveReportColumns(
    spec as Parameters<typeof deriveReportColumns>[0],
  );
  const resolved = resolveCanonicalColumnKey(rawKeyOrLabel, allCols);
  if (!resolved) {
    if (mode === "ADD" && spec.groupBy.length > 0) {
      const itemizedCols = deriveReportColumns({
        ...spec,
        groupBy: [],
        metrics: [],
        columns: undefined,
      } as Parameters<typeof deriveReportColumns>[0]);
      const itemizedMatch = resolveCanonicalColumnKey(
        rawKeyOrLabel,
        itemizedCols,
      );
      if (itemizedMatch) {
        return makeUnsupportedResult(
          spec,
          availablePayers,
          `The ${itemizedMatch.label} column is only available in itemized (ungrouped) reports. Switch to itemized expenses to add it.`,
        );
      }
    }
    return null;
  }

  const nextSpec = cloneSpec(spec);
  if (mode === "REMOVE") {
    if (currentCols.length <= 1) {
      return makeHandledResult({
        spec: nextSpec,
        anchorCycleSlug,
        availablePayers,
        changes: [],
        assistantMessage:
          "At least one column must remain visible on the report.",
      });
    }
    const remaining = currentCols
      .filter((col) => col.key !== resolved.key)
      .map((col) => col.key);
    nextSpec.columns = remaining;
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug,
      availablePayers,
      changes: [`Removed ${resolved.label} column`],
      assistantMessage: `Removed the ${resolved.label} column from the report.`,
    });
  }

  const nextKeys = currentCols.some((c) => c.key === resolved.key)
    ? currentCols.map((c) => c.key)
    : allCols
        .filter(
          (c) =>
            c.key === resolved.key ||
            currentCols.some((cur) => cur.key === c.key),
        )
        .map((c) => c.key);
  nextSpec.columns = nextKeys;
  return makeHandledResult({
    spec: nextSpec,
    anchorCycleSlug,
    availablePayers,
    changes: [`Added ${resolved.label} column`],
    assistantMessage: `Added the ${resolved.label} column to the report.`,
  });
}

function applyFilterExtractions(
  message: string,
  nextSpec: ReportSpecRequest,
  availablePayers: Array<{ id: string; label: string }>,
  changes: string[],
): {
  ambiguousPayers: Array<{ id: string; label: string }> | null;
  invalidDateMessage: string | null;
  matchedAny: boolean;
} {
  let matchedAny = false;

  const dateFilter = extractDateFilter(message);
  if (dateFilter.kind === "INVALID") {
    return {
      ambiguousPayers: null,
      invalidDateMessage: dateFilter.message,
      matchedAny: true,
    };
  }
  if (dateFilter.kind === "RANGE") {
    nextSpec.filters.dateFrom = dateFilter.dateFrom;
    nextSpec.filters.dateTo = dateFilter.dateTo;
    delete nextSpec.filters.date;
    upsertFilterControl(nextSpec, {
      key: "expenseDate",
      label: "Expense Date",
      control: REPORT_FILTER_CONTROL.DATE_RANGE,
    });
    changes.push(
      `Date range set to ${dateFilter.dateFrom} to ${dateFilter.dateTo}`,
    );
    matchedAny = true;
  } else if (dateFilter.kind === "SINGLE") {
    nextSpec.filters.date = dateFilter.date;
    delete nextSpec.filters.dateFrom;
    delete nextSpec.filters.dateTo;
    upsertFilterControl(nextSpec, {
      key: "expenseDate",
      label: "Expense Date",
      control: REPORT_FILTER_CONTROL.DATE,
    });
    changes.push(`Date set to ${dateFilter.date}`);
    matchedAny = true;
  }

  const categories = extractCategories(message);
  if (categories.length > 0) {
    nextSpec.filters.categories = categories;
    upsertFilterControl(nextSpec, {
      key: "categories",
      label: "Categories",
      control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
    });
    changes.push(`Categories set to ${categories.join(", ")}`);
    matchedAny = true;
  }

  const splitMethods = extractSplitMethods(message);
  if (splitMethods.length > 0) {
    nextSpec.filters.splitMethods = splitMethods;
    upsertFilterControl(nextSpec, {
      key: "splitMethods",
      label: "Split Method",
      control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
    });
    changes.push(
      `Split methods set to ${splitMethods
        .map((m) => REPORT_SPLIT_METHOD_LABELS[m] ?? m)
        .join(", ")}`,
    );
    matchedAny = true;
  }

  const isLocked = extractIsLocked(message);
  if (isLocked !== undefined) {
    nextSpec.filters.isLocked = isLocked;
    upsertFilterControl(nextSpec, {
      key: "isLocked",
      label: "Locked Only",
      control: REPORT_FILTER_CONTROL.BOOLEAN,
    });
    changes.push(
      isLocked === true
        ? "Lock status set to Locked only"
        : isLocked === false
          ? "Lock status set to Unlocked only"
          : "Lock status set to All",
    );
    matchedAny = true;
  }

  const searchTerm = extractSearchTerm(message);
  if (searchTerm) {
    nextSpec.filters.search = searchTerm;
    upsertFilterControl(nextSpec, {
      key: "search",
      label: "Search",
      control: REPORT_FILTER_CONTROL.SEARCH,
      searchFields: [REPORT_SEARCHABLE_FIELD.DESCRIPTION],
    });
    changes.push(`Search set to "${searchTerm}"`);
    matchedAny = true;
  }

  const payerMatch = matchPayers(message, availablePayers);
  if (payerMatch.status === "AMBIGUOUS") {
    return {
      ambiguousPayers: payerMatch.matches,
      invalidDateMessage: null,
      matchedAny: true,
    };
  }
  if (payerMatch.status === "SINGLE" && payerMatch.matches[0]) {
    nextSpec.filters.paidByIds = [payerMatch.matches[0].id];
    upsertFilterControl(nextSpec, {
      key: "paidByIds",
      label: "Paid By",
      control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
    });
    changes.push(`Payer set to ${payerMatch.matches[0].label}`);
    matchedAny = true;
  }

  return { ambiguousPayers: null, invalidDateMessage: null, matchedAny };
}

function resolveComponentKey(
  targetId: AiReportInspectedTarget["id"],
): DeterministicOptionGroupKey | null {
  switch (targetId) {
    case AI_REPORT_INSPECT_TARGET_ID.TIME_WINDOW:
      return "timeWindow";
    case AI_REPORT_INSPECT_TARGET_ID.FILTER_BAR:
      return "categories";
    case AI_REPORT_INSPECT_TARGET_ID.GROUPING_METRICS:
      return "groupBy";
    case AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT:
      return "sortField";
    default:
      return null;
  }
}

function evaluateComponentScopedTurn(
  input: InternalReportTurnInput,
  target: AiReportInspectedTarget,
  availablePayers: Array<{ id: string; label: string }>,
): InternalReportTurnResult {
  const message = input.message.trim();
  const nextSpec = cloneSpec(input.currentSpec);
  const changes: string[] = [];
  const componentKey = resolveComponentKey(target.id);

  if (
    target.id === AI_REPORT_INSPECT_TARGET_ID.TITLE_SUMMARY &&
    /^\s*rename(?:\s+report)?\s*$/i.test(message)
  ) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: "What would you like to rename the report to?",
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: [],
      pendingAction: AI_REPORT_PENDING_ACTION.RENAME_REPORT,
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }

  if (componentKey === "timeWindow") {
    const timeWindow = extractTimeWindow(message);
    if (!timeWindow) {
      return makeNeedsAiResult(input.currentSpec, availablePayers);
    }
    nextSpec.timeWindow = timeWindow;
    changes.push(
      `Time window set to ${REPORT_TIME_WINDOW_LABELS[timeWindow] ?? timeWindow}`,
    );
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes,
    });
  }

  if (componentKey === "categories") {
    if (/^\s*remove\s+filter\s*$/i.test(message) && !target.targetKey) {
      const activeControls = nextSpec.filterControls ?? [];
      if (activeControls.length === 0) {
        return makeHandledResult({
          spec: nextSpec,
          anchorCycleSlug: input.anchorCycleSlug,
          availablePayers,
          changes: [],
          assistantMessage: "There are no filters on this report to remove.",
        });
      }
      return {
        outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
        spec: null,
        assistantMessage: "Which filter would you like to remove?",
        suggestedName: null,
        suggestedDescription: null,
        clarificationCandidates: [],
        quickChips: activeControls.map((c) => `Remove ${c.label}`),
        changeSummary: null,
        optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
          availablePayers,
        }),
      };
    }
    const activeFilterKeys = new Set<ReportFilterKey>(
      (nextSpec.filterControls ?? []).map((c) => c.key),
    );
    const removeKey = resolveRemoveFilterKey(
      message,
      target.targetKey,
      input.pendingAction,
      activeFilterKeys,
    );
    if (removeKey) {
      const removed = removeFilterControlByKey(nextSpec, removeKey);
      if (removed) {
        changes.push(`Removed ${removeKey} filter`);
        return makeHandledResult({
          spec: nextSpec,
          anchorCycleSlug: input.anchorCycleSlug,
          availablePayers,
          changes,
          assistantMessage: `Removed the ${target.label.replace(/^Filter:\s*/i, "")} filter from the report.`,
        });
      }
    }
    const filterResult = applyFilterExtractions(
      message,
      nextSpec,
      availablePayers,
      changes,
    );
    if (filterResult.invalidDateMessage) {
      return {
        outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
        spec: null,
        assistantMessage: filterResult.invalidDateMessage,
        suggestedName: null,
        suggestedDescription: null,
        clarificationCandidates: [],
        quickChips: [],
        changeSummary: null,
        optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
          availablePayers,
        }),
      };
    }
    if (filterResult.ambiguousPayers) {
      return makeClarifyResult(
        input.currentSpec,
        availablePayers,
        filterResult.ambiguousPayers,
      );
    }
    if (filterResult.matchedAny) {
      return makeHandledResult({
        spec: nextSpec,
        anchorCycleSlug: input.anchorCycleSlug,
        availablePayers,
        changes,
      });
    }
    if (/\b(?:add\s+)?filter\s+by\s+it\b/i.test(message)) {
      const resolved = resolveColumnFilterControl(target.targetKey, message);
      if (resolved?.kind === "CLARIFY_DATE") {
        return {
          outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
          spec: null,
          assistantMessage:
            "Would you like to filter Expense Date by a Single date or a Date range?",
          suggestedName: null,
          suggestedDescription: null,
          clarificationCandidates: [],
          quickChips: ["Single date", "Date range"],
          changeSummary: null,
          optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
            availablePayers,
          }),
        };
      }
      if (resolved?.kind === "ADD") {
        upsertFilterControl(nextSpec, resolved.control);
        changes.push(`Added ${resolved.label} filter`);
        return makeHandledResult({
          spec: nextSpec,
          anchorCycleSlug: input.anchorCycleSlug,
          availablePayers,
          changes,
          assistantMessage: `Added ${resolved.label} to the report filter bar.`,
        });
      }
    }
    return makeNeedsAiResult(input.currentSpec, availablePayers);
  }

  if (componentKey === "groupBy") {
    const groupByResult = extractGroupBy(message);
    const metrics = extractMetrics(message);
    if (!groupByResult.matched && metrics.length === 0) {
      return makeNeedsAiResult(input.currentSpec, availablePayers);
    }
    if (groupByResult.matched) {
      nextSpec.groupBy = groupByResult.groupBy;
      changes.push(
        groupByResult.groupBy.length === 0
          ? "Switched to itemized expenses"
          : `Grouped by ${groupByResult.groupBy
              .map((d) => REPORT_GROUP_BY_LABELS[d] ?? d)
              .join(", ")}`,
      );
    }
    if (metrics.length > 0) {
      nextSpec.metrics = metrics;
      changes.push(`Metrics set to ${metrics.join(", ")}`);
    }
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes,
    });
  }

  if (componentKey === "sortField") {
    if (/\bgroup\s+by\s+it\b/i.test(message)) {
      if (
        target.targetKey &&
        (Object.values(REPORT_GROUP_BY) as string[]).includes(target.targetKey)
      ) {
        const dim = target.targetKey as ReportGroupBy;
        nextSpec.groupBy = [dim];
        changes.push(`Grouped by ${REPORT_GROUP_BY_LABELS[dim] ?? dim}`);
        return makeHandledResult({
          spec: nextSpec,
          anchorCycleSlug: input.anchorCycleSlug,
          availablePayers,
          changes,
        });
      }
      return makeUnsupportedResult(
        input.currentSpec,
        availablePayers,
        `${target.label} cannot be used for grouping. You can group by Category, Paid By, Group, Billing Cycle, Split Method, or Lock Status.`,
      );
    }
    if (/^\s*remove\s+column\s*$/i.test(message) && target.targetKey) {
      const removed = applyColumnAddOrRemove(
        nextSpec,
        "REMOVE",
        target.targetKey,
        input.anchorCycleSlug,
        availablePayers,
      );
      if (removed) return removed;
    }
    if (
      /\b(?:add\s+)?filter\s+by\s+it\b/i.test(message) ||
      (/\b(?:single\s*date|date\s*range)\b/i.test(message) &&
        (target.targetKey === "expense_date" ||
          target.targetKey === "expenseDate" ||
          target.targetKey === "MAX_EXPENSE_DATE"))
    ) {
      const resolved = resolveColumnFilterControl(target.targetKey, message);
      if (resolved?.kind === "CLARIFY_DATE") {
        return {
          outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
          spec: null,
          assistantMessage:
            "Would you like to filter Expense Date by a Single date or a Date range?",
          suggestedName: null,
          suggestedDescription: null,
          clarificationCandidates: [],
          quickChips: ["Single date", "Date range"],
          changeSummary: null,
          optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
            availablePayers,
          }),
        };
      }
      if (resolved?.kind === "ADD") {
        upsertFilterControl(nextSpec, resolved.control);
        changes.push(`Added ${resolved.label} filter`);
        return makeHandledResult({
          spec: nextSpec,
          anchorCycleSlug: input.anchorCycleSlug,
          availablePayers,
          changes,
          assistantMessage: `Added ${resolved.label} to the report filter bar.`,
        });
      }
      return makeUnsupportedResult(
        input.currentSpec,
        availablePayers,
        `${target.label} does not support adding a filter control.`,
      );
    }
    const normalizedSortKey =
      target.targetKey && VALID_SORT_FIELDS.has(target.targetKey)
        ? target.targetKey
        : null;
    const sortPatch = extractSort(
      message,
      normalizedSortKey,
      nextSpec.groupBy.length > 0,
    );
    if (!sortPatch) {
      return makeNeedsAiResult(input.currentSpec, availablePayers);
    }
    const nextField = sortPatch.field ?? nextSpec.sort.field;
    const sameField =
      nextField.toLowerCase() === nextSpec.sort.field.toLowerCase();
    const nextDirection =
      sortPatch.direction ??
      (sameField
        ? nextSpec.sort.direction === REPORT_SORT_DIRECTION.ASC
          ? REPORT_SORT_DIRECTION.DESC
          : REPORT_SORT_DIRECTION.ASC
        : REPORT_SORT_DIRECTION.DESC);
    if (nextSpec.groupBy.length > 0 && sortPatch.field) {
      const requiredMetric = SORT_FIELD_TO_METRIC[sortPatch.field];
      if (requiredMetric && !nextSpec.metrics.includes(requiredMetric)) {
        nextSpec.metrics = [...nextSpec.metrics, requiredMetric];
      }
    }
    nextSpec.sort = {
      field: nextField,
      direction: nextDirection,
    };
    changes.push(
      `Sorted by ${REPORT_SORT_FIELD_LABELS[nextSpec.sort.field] ?? nextSpec.sort.field} (${nextSpec.sort.direction})`,
    );
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes,
    });
  }

  return makeNeedsAiResult(input.currentSpec, availablePayers);
}

export function evaluateInternalReportTurn(
  input: InternalReportTurnInput & { mode?: "BUILDER" | "QUICK_CHAT" },
): InternalReportTurnResult {
  const message = input.message.trim();
  const availablePayers = input.availablePayers ?? [];
  const isQuickChat = input.mode === "QUICK_CHAT";

  if (
    /^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|greetings)[?!.]*$/i.test(
      message,
    )
  ) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      assistantMessage: isQuickChat
        ? "Hi! Ask me a spending question—for example, your total spend this month, top spending category, or biggest expense."
        : "Hi! I can help build or adjust this report—try asking to add a column, add an Expense Date or Category filter, group by category, or change the cycle window.",
      suggestedName: null,
      suggestedDescription: null,
      spec: null,
      clarificationCandidates: [],
      quickChips: isQuickChat
        ? ["Total spend this month", "Top category", "Biggest expense"]
        : ["Add filter", "Add column", "Group by category", "Trailing 3 cycles"],
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
      changeSummary: null,
    };
  }

  if (
    /^(?:thanks|thank\s+you|thx|ty)(?:\s+(?:so\s+much|a\s+lot))?[?!.]*$/i.test(
      message,
    )
  ) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      assistantMessage: isQuickChat
        ? "You're welcome! Ask another spending question anytime."
        : "You're welcome! Let me know if you'd like to adjust any columns, filters, grouping, or the cycle window.",
      suggestedName: null,
      suggestedDescription: null,
      spec: null,
      clarificationCandidates: [],
      quickChips: isQuickChat
        ? ["Total spend this month", "Top category"]
        : ["Add filter", "Add column", "Group by category"],
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
      changeSummary: null,
    };
  }

  if (
    /^(?:what\s+can\s+you\s+build|what\s+can\s+i\s+ask|commands?|examples?)[?!.]*$/i.test(
      message,
    )
  ) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      assistantMessage: isQuickChat
        ? "I can answer spending questions on your base shared expenses—try asking for total spend, spend by category or payer, or your biggest expense."
        : "I can build and adjust expense reports—try adding a column, adding a filter (Expense Date, Categories, Paid By, Split Method, Lock Status, or Search), grouping by category or payer, or changing the cycle window.",
      suggestedName: null,
      suggestedDescription: null,
      spec: null,
      clarificationCandidates: [],
      quickChips: isQuickChat
        ? ["Total spend this month", "Top category", "Biggest expense"]
        : ["Add filter", "Add column", "Group by category", "Trailing 3 cycles"],
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
      changeSummary: null,
    };
  }

  if (!message) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      assistantMessage:
        "Please enter what you'd like to build or change—for example, \"group by category\", \"last 3 cycles\", or \"add filter expense date\".",
      suggestedName: null,
      suggestedDescription: null,
      spec: null,
      clarificationCandidates: [],
      quickChips: ["Group by category", "Trailing 3 cycles", "Add filter"],
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
      changeSummary: null,
    };
  }

  if (
    isQuickChat &&
    /\b(?:my\s+(?:total\s+)?(?:money|cash|funds|wallet|bank(?:\s+balance)?)|(?:total|all)\s+money|how\s+much\s+(?:is\s+)?(?:my\s+)?(?:total\s+)?money)\b/i.test(
      message,
    )
  ) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      assistantMessage:
        "What money would you like to check? I can look up your total shared expenses this cycle, spending by category, or spending by payer. (Personal bank balances and net owed balances aren't in expense reports.)",
      suggestedName: null,
      suggestedDescription: null,
      spec: null,
      clarificationCandidates: [],
      quickChips: [
        "Total spend this month",
        "Spend by category",
        "Spend by payer",
      ],
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
      changeSummary: null,
    };
  }

  const nlu = REPORT_LOCAL_NLU.classify(message);
  if (nlu.topIntent && nlu.confidence >= 0.75) {
    if (
      nlu.topIntent === REPORT_NLU_INTENT.AMBIGUOUS_MONEY &&
      isQuickChat &&
      !ANALYTICAL_INTENT_RE.test(message)
    ) {
      return {
        outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
        assistantMessage:
          "What money would you like to check? I can look up your total shared expenses this cycle, spending by category, or spending by payer. (Personal bank balances and net owed balances aren't in expense reports.)",
        suggestedName: null,
        suggestedDescription: null,
        spec: null,
        clarificationCandidates: [],
        quickChips: [
          "Total spend this month",
          "Spend by category",
          "Spend by payer",
        ],
        optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
          availablePayers,
        }),
        changeSummary: null,
      };
    }
    if (nlu.topIntent !== REPORT_NLU_INTENT.AMBIGUOUS_MONEY) {
      return makeUnsupportedResult(
        input.currentSpec,
        availablePayers,
        REPORT_NLU_MESSAGES[nlu.topIntent],
      );
    }
  }

  const unsupportedMessage = findUnsupportedReason(message);
  if (unsupportedMessage) {
    return makeUnsupportedResult(
      input.currentSpec,
      availablePayers,
      unsupportedMessage,
    );
  }

  if (!input.selectedTarget && META_QUESTION_RE.test(message)) {
    return makeNeedsAiResult(input.currentSpec, availablePayers);
  }

  const renameTitle = extractRenameTitle(message);
  if (renameTitle) {
    const nextSpec = cloneSpec(input.currentSpec);
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes: [`Renamed report to "${renameTitle}"`],
      suggestedName: renameTitle,
      assistantMessage: `Renamed report to "${renameTitle}".`,
    });
  }

  if (/^\s*rename(?:\s+report)?\s*$/i.test(message)) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: "What would you like to rename the report to?",
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: [],
      pendingAction: AI_REPORT_PENDING_ACTION.RENAME_REPORT,
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }

  if (
    input.pendingAction === AI_REPORT_PENDING_ACTION.RENAME_REPORT &&
    !input.selectedTarget
  ) {
    const newTitle = message.trim().slice(0, 120);
    if (newTitle.length > 0) {
      const nextSpec = cloneSpec(input.currentSpec);
      return makeHandledResult({
        spec: nextSpec,
        anchorCycleSlug: input.anchorCycleSlug,
        availablePayers,
        changes: [`Renamed report to "${newTitle}"`],
        suggestedName: newTitle,
        assistantMessage: `Renamed report to "${newTitle}".`,
      });
    }
  }

  if (/^\s*(?:cycle|time\s*window)\s*$/i.test(message)) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: "Which billing cycle window would you like to use?",
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: [
        "Single cycle",
        "Trailing 3 cycles",
        "Trailing 6 cycles",
        "Year to date",
      ],
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }

  if (/^\s*add\s+(?:a\s+)?column\s*$/i.test(message)) {
    const allCols = deriveReportColumns({
      ...input.currentSpec,
      columns: undefined,
    } as Parameters<typeof deriveReportColumns>[0]);
    const currentCols = deriveReportColumns(
      input.currentSpec as Parameters<typeof deriveReportColumns>[0],
    );
    const hiddenCols = allCols.filter(
      (col) => !currentCols.some((cur) => cur.key === col.key),
    );
    if (hiddenCols.length === 0) {
      return makeHandledResult({
        spec: cloneSpec(input.currentSpec),
        anchorCycleSlug: input.anchorCycleSlug,
        availablePayers,
        changes: [],
        assistantMessage:
          "All available columns are already shown on this report.",
      });
    }
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: "Which column would you like to add?",
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: hiddenCols.map((col) => col.label),
      pendingAction: AI_REPORT_PENDING_ACTION.ADD_COLUMN,
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }

  if (/^\s*remove\s+column\s*$/i.test(message) && !input.selectedTarget?.targetKey) {
    const currentCols = deriveReportColumns(
      input.currentSpec as Parameters<typeof deriveReportColumns>[0],
    );
    if (currentCols.length <= 1) {
      return makeHandledResult({
        spec: cloneSpec(input.currentSpec),
        anchorCycleSlug: input.anchorCycleSlug,
        availablePayers,
        changes: [],
        assistantMessage:
          "At least one column must remain visible on the report.",
      });
    }
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: "Which column would you like to remove?",
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: currentCols.map((col) => col.label),
      pendingAction: AI_REPORT_PENDING_ACTION.REMOVE_COLUMN,
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }

  if (
    !input.selectedTarget &&
    (input.pendingAction === AI_REPORT_PENDING_ACTION.ADD_COLUMN ||
      input.pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_COLUMN)
  ) {
    const colResult = applyColumnAddOrRemove(
      input.currentSpec,
      input.pendingAction === AI_REPORT_PENDING_ACTION.ADD_COLUMN
        ? "ADD"
        : "REMOVE",
      message,
      input.anchorCycleSlug,
      availablePayers,
    );
    if (colResult) return colResult;
  }

  if (!input.selectedTarget) {
    const explicitColMatch =
      message.match(
        /^\s*(add|remove|delete|hide|show|rmv|rm)\s+(?:the\s+)?(.+?)\s+(?:column|cols?)(?:\s+(?:while|when)\s+grouped)?\s*$/i,
      ) ??
      message.match(
        /^\s*(add|remove|delete|hide|show|rmv|rm)\s+(?:column|cols?)\s+(.+?)(?:\s+(?:while|when)\s+grouped)?\s*$/i,
      );
    const singleTurnColMatch =
      explicitColMatch ??
      message.match(
        /^\s*(rmv|rm)\s+(.+?)(?:\s+(?:while|when)\s+grouped)?\s*$/i,
      );
    if (singleTurnColMatch?.[1] && singleTurnColMatch[2]) {
      const verb = singleTurnColMatch[1].toLowerCase();
      const mode = verb === "add" || verb === "show" ? "ADD" : "REMOVE";
      const colResult = applyColumnAddOrRemove(
        input.currentSpec,
        mode,
        singleTurnColMatch[2],
        input.anchorCycleSlug,
        availablePayers,
      );
      if (colResult) return colResult;
      if (explicitColMatch) {
        return makeNeedsAiResult(input.currentSpec, availablePayers);
      }
    }
  }

  if (/^\s*add\s+filter\s*$/i.test(message)) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: "Which filter would you like to add?",
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: [...ADD_FILTER_FIELD_CHIPS],
      pendingAction: AI_REPORT_PENDING_ACTION.ADD_FILTER,
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }

  if (
    /^\s*(?:reset(?:\s+(?:the\s+|this\s+)?(?:report|template|filters?|all|everything))?|start\s+over|clear\s+everything)\s*$/i.test(
      message,
    )
  ) {
    const resetSpec: ReportSpecRequest = {
      schemaVersion: 1,
      dataset: input.currentSpec.dataset,
      timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
      groupBy: [],
      metrics: [],
      filters: {},
      filterControls: [],
      sort: {
        field: REPORT_SORT_FIELD.EXPENSE_DATE,
        direction: REPORT_SORT_DIRECTION.DESC,
      },
    };
    return makeHandledResult({
      spec: resetSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes: ["Reset report to defaults"],
      assistantMessage: "Reset the report back to default settings.",
    });
  }

  if (/^\s*(?:remove|clear|delete|reset)\s+all\s+filters?(?:\b.*)?$/i.test(message)) {
    const nextSpec = cloneSpec(input.currentSpec);
    const hadControls = (nextSpec.filterControls ?? []).length > 0;
    const hadFilterValues =
      nextSpec.filters.date !== undefined ||
      nextSpec.filters.dateFrom !== undefined ||
      nextSpec.filters.dateTo !== undefined ||
      (nextSpec.filters.categories?.length ?? 0) > 0 ||
      (nextSpec.filters.paidByIds?.length ?? 0) > 0 ||
      (nextSpec.filters.splitMethods?.length ?? 0) > 0 ||
      nextSpec.filters.isLocked !== undefined ||
      nextSpec.filters.search !== undefined;
    if (!hadControls && !hadFilterValues) {
      return makeHandledResult({
        spec: nextSpec,
        anchorCycleSlug: input.anchorCycleSlug,
        availablePayers,
        changes: [],
        assistantMessage: "There are no active filters to remove.",
      });
    }
    nextSpec.filterControls = [];
    nextSpec.filters = {};
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes: ["Removed all filters"],
      assistantMessage: "Removed all filters from the report.",
    });
  }

  if (/^\s*remove\s+filter\s*$/i.test(message) && !input.selectedTarget?.targetKey) {
    const activeControls = input.currentSpec.filterControls ?? [];
    if (activeControls.length === 0) {
      return makeHandledResult({
        spec: cloneSpec(input.currentSpec),
        anchorCycleSlug: input.anchorCycleSlug,
        availablePayers,
        changes: [],
        assistantMessage: "There are no filters on this report to remove.",
      });
    }
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: "Which filter would you like to remove?",
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: activeControls.map((c) => `Remove ${c.label}`),
      pendingAction: AI_REPORT_PENDING_ACTION.REMOVE_FILTER,
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }

  if (!input.selectedTarget) {
    const addFieldKey = resolveAddFilterFieldKey(message);
    if (addFieldKey) {
      const resolved = resolveColumnFilterControl(addFieldKey, message);
      if (resolved?.kind === "CLARIFY_DATE") {
        return {
          outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
          spec: null,
          assistantMessage:
            "Would you like to filter Expense Date by a Single date or a Date range?",
          suggestedName: null,
          suggestedDescription: null,
          clarificationCandidates: [],
          quickChips: ["Single date", "Date range"],
          changeSummary: null,
          optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
            availablePayers,
          }),
        };
      }
      if (resolved?.kind === "ADD") {
        const nextSpec = cloneSpec(input.currentSpec);
        upsertFilterControl(nextSpec, resolved.control);
        return makeHandledResult({
          spec: nextSpec,
          anchorCycleSlug: input.anchorCycleSlug,
          availablePayers,
          changes: [`Added ${resolved.label} filter`],
          assistantMessage: `Added ${resolved.label} to the report filter bar.`,
        });
      }
    }
    if (/\b(?:add|include|show|enable)\b/i.test(message) && /\bfilters?\b/i.test(message)) {
      const multiControls: Array<{
        control: ReportSpecRequest["filterControls"][number];
        label: string;
      }> = [];
      if (/\b(?:expense\s*)?date\b/i.test(message)) {
        const isSingle = /\bsingle\s*date\b/i.test(message);
        multiControls.push({
          control: {
            key: "expenseDate",
            label: "Expense Date",
            control: isSingle
              ? REPORT_FILTER_CONTROL.DATE
              : REPORT_FILTER_CONTROL.DATE_RANGE,
          },
          label: isSingle ? "Expense Date (Single Date)" : "Expense Date (Date Range)",
        });
      }
      if (/\bcategor(?:y|ies)\b/i.test(message)) {
        multiControls.push({
          control: {
            key: "categories",
            label: "Categories",
            control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          },
          label: "Categories",
        });
      }
      if (/\b(?:paid\s*by|payer|member|person)\b/i.test(message)) {
        multiControls.push({
          control: {
            key: "paidByIds",
            label: "Paid By",
            control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
          },
          label: "Paid By",
        });
      }
      if (/\bsplit(?:\s*method)?\b/i.test(message)) {
        multiControls.push({
          control: {
            key: "splitMethods",
            label: "Split Method",
            control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          },
          label: "Split Method",
        });
      }
      if (/\block(?:ed)?(?:\s*status|\s*only)?\b/i.test(message)) {
        multiControls.push({
          control: {
            key: "isLocked",
            label: "Locked Only",
            control: REPORT_FILTER_CONTROL.BOOLEAN,
          },
          label: "Lock Status",
        });
      }
      if (/\b(?:search|descriptions?)\b/i.test(message)) {
        multiControls.push({
          control: {
            key: "search",
            label: "Search",
            control: REPORT_FILTER_CONTROL.SEARCH,
            searchFields: [REPORT_SEARCHABLE_FIELD.DESCRIPTION],
          },
          label: "Search",
        });
      }
      if (multiControls.length >= 2) {
        const nextSpec = cloneSpec(input.currentSpec);
        const labels: string[] = [];
        for (const item of multiControls) {
          upsertFilterControl(nextSpec, item.control);
          labels.push(item.label);
        }
        return makeHandledResult({
          spec: nextSpec,
          anchorCycleSlug: input.anchorCycleSlug,
          availablePayers,
          changes: [`Added filters: ${labels.join(", ")}`],
          assistantMessage: `Added ${labels.join(" and ")} filters to the report filter bar.`,
        });
      }
    }
  }

  const activeFilterKeys = new Set<ReportFilterKey>(
    (input.currentSpec.filterControls ?? []).map((c) => c.key),
  );
  const globalRemoveKey = resolveRemoveFilterKey(
    message,
    input.selectedTarget?.targetKey,
    input.pendingAction,
    activeFilterKeys,
  );
  if (globalRemoveKey) {
    const nextSpec = cloneSpec(input.currentSpec);
    const removed = removeFilterControlByKey(nextSpec, globalRemoveKey);
    if (removed) {
      return makeHandledResult({
        spec: nextSpec,
        anchorCycleSlug: input.anchorCycleSlug,
        availablePayers,
        changes: [`Removed ${globalRemoveKey} filter`],
        assistantMessage: "Removed that filter from the report.",
      });
    }
  }

  if (
    !input.selectedTarget &&
    /^\s*(?:single\s*date|date\s*range)\s*$/i.test(message)
  ) {
    const nextSpec = cloneSpec(input.currentSpec);
    const isRange = /range/i.test(message);
    upsertFilterControl(nextSpec, {
      key: "expenseDate",
      label: "Expense Date",
      control: isRange
        ? REPORT_FILTER_CONTROL.DATE_RANGE
        : REPORT_FILTER_CONTROL.DATE,
    });
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes: [
        isRange
          ? "Added Expense Date (Date Range) filter"
          : "Added Expense Date (Single Date) filter",
      ],
      assistantMessage: isRange
        ? "Added Expense Date (Date Range) to the report filter bar."
        : "Added Expense Date (Single Date) to the report filter bar.",
    });
  }

  if (input.selectedTarget) {
    return evaluateComponentScopedTurn(
      input,
      input.selectedTarget,
      availablePayers,
    );
  }

  if (ANALYTICAL_INTENT_RE.test(message)) {
    return makeNeedsAiResult(input.currentSpec, availablePayers);
  }

  const isQuickChatFollowUp =
    /^\s*(?:now|also|instead|and\b|then\b|but\b|filter\s+that|sort\s+(?:it|that|them|those)|group\s+(?:it|that|them|those)|narrow|refine|same\s+but|only\s+(?:for|show|the)|actually|what\s+about|how\s+about|keep\b|switch\s+(?:it|that|to))\b/i.test(
      message,
    );
  const nextSpec: ReportSpecRequest =
    isQuickChat && !isQuickChatFollowUp
      ? {
          schemaVersion: 1,
          dataset: input.currentSpec.dataset,
          timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
          groupBy: [],
          metrics: [],
          filters: {},
          filterControls: [],
          sort: {
            field: REPORT_SORT_FIELD.EXPENSE_DATE,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
        }
      : cloneSpec(input.currentSpec);
  const changes: string[] = [];
  let matchedAny = false;

  if (/^\s*show\s+(?:me\s+)?everything\s*[.!?]*\s*$/i.test(message)) {
    nextSpec.filters = {};
    nextSpec.filterControls = [];
    nextSpec.groupBy = [];
    nextSpec.metrics = [];
    nextSpec.sort = {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    };
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes: ["Cleared filters and switched to itemized expenses"],
      assistantMessage:
        "Cleared filters and showing all itemized expenses for the selected cycle window.",
    });
  }

  if (/^\s*summary(?:\s+please)?\s*[.!?]*\s*$/i.test(message)) {
    nextSpec.groupBy = [REPORT_GROUP_BY.CATEGORY];
    nextSpec.metrics = [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT];
    nextSpec.sort = {
      field: REPORT_SORT_FIELD.SUM_AMOUNT,
      direction: REPORT_SORT_DIRECTION.DESC,
    };
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes: ["Grouped by Category with totals and count"],
      assistantMessage: "Here is a spending summary grouped by category.",
    });
  }

  if (/\b(?:show\s+)?recent\s+expenses\b/i.test(message)) {
    nextSpec.groupBy = [];
    nextSpec.sort = {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    };
    changes.push("Switched to itemized expenses sorted by most recent date");
    matchedAny = true;
  }

  const timeWindow = extractTimeWindow(message);
  if (timeWindow) {
    nextSpec.timeWindow = timeWindow;
    changes.push(
      `Time window set to ${REPORT_TIME_WINDOW_LABELS[timeWindow] ?? timeWindow}`,
    );
    matchedAny = true;
  }

  const filterResult = applyFilterExtractions(
    message,
    nextSpec,
    availablePayers,
    changes,
  );
  if (filterResult.invalidDateMessage) {
    return {
      outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
      spec: null,
      assistantMessage: filterResult.invalidDateMessage,
      suggestedName: null,
      suggestedDescription: null,
      clarificationCandidates: [],
      quickChips: [],
      changeSummary: null,
      optionCatalog: buildDeterministicOptionCatalog(input.currentSpec, {
        availablePayers,
      }),
    };
  }
  if (filterResult.ambiguousPayers) {
    return makeClarifyResult(
      input.currentSpec,
      availablePayers,
      filterResult.ambiguousPayers,
    );
  }
  if (filterResult.matchedAny) {
    matchedAny = true;
  }

  const groupByResult = extractGroupBy(message);
  if (groupByResult.matched) {
    nextSpec.groupBy = groupByResult.groupBy;
    if (groupByResult.groupBy.length === 0) {
      nextSpec.metrics = [];
    }
    changes.push(
      groupByResult.groupBy.length === 0
        ? "Switched to itemized expenses"
        : `Grouped by ${groupByResult.groupBy
            .map((d) => REPORT_GROUP_BY_LABELS[d] ?? d)
            .join(", ")}`,
    );
    matchedAny = true;
  } else if (
    /\b(?:monthly\s+trend|over\s+time)\b/i.test(message) ||
    /\b(?:compare\b.*\b(?:month|cycle)|this\s+month\s+(?:vs\.?|versus|and)\s+last\s+month|last\s+month\s+(?:vs\.?|versus|and)\s+this\s+month)\b/i.test(
      message,
    )
  ) {
    nextSpec.groupBy = [REPORT_GROUP_BY.CYCLE_SLUG];
    changes.push(
      `Grouped by ${REPORT_GROUP_BY_LABELS[REPORT_GROUP_BY.CYCLE_SLUG] ?? REPORT_GROUP_BY.CYCLE_SLUG}`,
    );
    matchedAny = true;
  } else {
    const topDimMatch = message.match(
      /\b(?:top|highest|biggest|largest)\s+(?:spending\s+)?(categor(?:y|ies)|payer(?:s)?|member(?:s)?|person)\b/i,
    );
    if (topDimMatch?.[1]) {
      const dim = topDimMatch[1].toLowerCase().startsWith("categor")
        ? REPORT_GROUP_BY.CATEGORY
        : REPORT_GROUP_BY.PAID_BY;
      nextSpec.groupBy = [dim];
      if (!nextSpec.metrics.includes(REPORT_METRIC.SUM_AMOUNT)) {
        nextSpec.metrics = [REPORT_METRIC.SUM_AMOUNT, ...nextSpec.metrics];
      }
      nextSpec.sort = {
        field: REPORT_SORT_FIELD.SUM_AMOUNT,
        direction: REPORT_SORT_DIRECTION.DESC,
      };
      changes.push(
        `Grouped by ${REPORT_GROUP_BY_LABELS[dim] ?? dim}, sorted by highest total`,
      );
      matchedAny = true;
    }
  }

  const metrics = extractMetrics(message);
  if (metrics.length > 0 && (!isQuickChat || matchedAny)) {
    nextSpec.metrics = metrics;
    if (!groupByResult.matched && nextSpec.groupBy.length === 0) {
      delete nextSpec.columns;
      nextSpec.sort = {
        field: metrics[0] as ReportSortField,
        direction: REPORT_SORT_DIRECTION.DESC,
      };
    } else if (isQuickChat && !groupByResult.matched && matchedAny === false) {
      nextSpec.groupBy = [];
      delete nextSpec.columns;
      nextSpec.sort = {
        field: metrics[0] as ReportSortField,
        direction: REPORT_SORT_DIRECTION.DESC,
      };
    }
    changes.push(`Metrics set to ${metrics.join(", ")}`);
    matchedAny = true;
  }

  const icon = extractIcon(message);
  if (icon) {
    nextSpec.icon = icon;
    changes.push(`Icon set to ${icon}`);
    matchedAny = true;
  }

  const iconColor = extractIconColor(message);
  if (iconColor) {
    nextSpec.iconColor = iconColor;
    changes.push(`Icon color set to ${iconColor}`);
    matchedAny = true;
  }

  const explicitDescription = extractDescriptionText(message);
  if (explicitDescription) {
    changes.push("Updated report description");
    matchedAny = true;
  }

  const sortPatch = extractSort(message, null, nextSpec.groupBy.length > 0);
  if (sortPatch) {
    if (nextSpec.groupBy.length > 0 && sortPatch.field) {
      const requiredMetric = SORT_FIELD_TO_METRIC[sortPatch.field];
      if (requiredMetric && !nextSpec.metrics.includes(requiredMetric)) {
        nextSpec.metrics = [...nextSpec.metrics, requiredMetric];
      }
    }
    nextSpec.sort = {
      field: sortPatch.field ?? nextSpec.sort.field,
      direction: sortPatch.direction ?? nextSpec.sort.direction,
    };
    changes.push(
      `Sorted by ${REPORT_SORT_FIELD_LABELS[nextSpec.sort.field] ?? nextSpec.sort.field} (${nextSpec.sort.direction})`,
    );
    matchedAny = true;
  }

  if (matchedAny) {
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes,
      ...(explicitDescription
        ? { suggestedDescription: explicitDescription }
        : {}),
    });
  }

  if (GENERIC_REPORT_CREATE_RE.test(message)) {
    return makeHandledResult({
      spec: nextSpec,
      anchorCycleSlug: input.anchorCycleSlug,
      availablePayers,
      changes: [],
    });
  }

  return makeNeedsAiResult(input.currentSpec, availablePayers);
}

export function makeInternalUnrecognizedReply(
  spec: ReportSpecRequest,
  availablePayers: Array<{ id: string; label: string }> = [],
  options?: { message?: string; mode?: "BUILDER" | "QUICK_CHAT" },
): InternalReportTurnResult {
  if (options?.message) {
    const nlu = REPORT_LOCAL_NLU.classify(options.message);
    if (nlu.topIntent && nlu.confidence >= 0.55) {
      if (
        nlu.topIntent === REPORT_NLU_INTENT.AMBIGUOUS_MONEY &&
        options.mode === "QUICK_CHAT"
      ) {
        return {
          outcome: AI_REPORT_INTERNAL_OUTCOME.CLARIFY,
          assistantMessage:
            "What money would you like to check? I can look up your total shared expenses this cycle, spending by category, or spending by payer. (Personal bank balances and net owed balances aren't in expense reports.)",
          suggestedName: null,
          suggestedDescription: null,
          spec: null,
          clarificationCandidates: [],
          quickChips: [
            "Total spend this month",
            "Spend by category",
            "Spend by payer",
          ],
          optionCatalog: buildDeterministicOptionCatalog(spec, {
            availablePayers,
          }),
          changeSummary: null,
        };
      }
      if (nlu.topIntent !== REPORT_NLU_INTENT.AMBIGUOUS_MONEY) {
        return makeUnsupportedResult(
          spec,
          availablePayers,
          REPORT_NLU_MESSAGES[nlu.topIntent],
        );
      }
    }
  }

  const isQuickChat = options?.mode === "QUICK_CHAT";
  return {
    outcome: AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED,
    assistantMessage: isQuickChat
      ? AI_REPORT_CLIENT_MESSAGES.OFFLINE_QUICK_CHAT_UNRECOGNIZED_MESSAGE
      : AI_REPORT_CLIENT_MESSAGES.OFFLINE_UNRECOGNIZED_MESSAGE,
    suggestedName: null,
    suggestedDescription: null,
    spec: null,
    clarificationCandidates: [],
    ...(isQuickChat
      ? {
          quickChips: [
            "Total spend this month",
            "Spend by category",
            "Spend by payer",
          ],
        }
      : {}),
    optionCatalog: buildDeterministicOptionCatalog(spec, { availablePayers }),
    changeSummary: null,
  };
}
