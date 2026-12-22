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

export type {
  InternalReportTurnInput,
  InternalReportTurnResult,
} from "@/utils/ai-report-ui-types";

const REPORT_ENTITY_TYPE = {
  USER: "USER",
  GROUP: "GROUP",
} as const;

const UNSUPPORTED_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  message: string;
}> = [
  {
    pattern:
      /\b(net\s+balance(?:s)?|who\s+owes(?:\s+whom)?|owes\s+me|i\s+owe|debt\s+simplif\w*|balance\s+owed)\b/i,
    message:
      "Net balances and who-owes-whom calculations are not supported in expense reports yet. Reports cover base expenses, categories, payers, groups, cycles, split methods, and lock status.",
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
      /\b(between\s+\d{4}-\d{2}-\d{2}\s+and\s+\d{4}-\d{2}-\d{2}|from\s+\d{4}-\d{2}-\d{2}\s+(?:to|through|until)\s+\d{4}-\d{2}-\d{2}|custom\s+date\s+range)\b/i,
    message:
      "Custom start and end date ranges are not supported yet. Choose one of the built-in billing cycle windows: Single Cycle, Trailing 3 Cycles, Trailing 6 Cycles, or Year to Date.",
  },
  {
    pattern:
      /\b((?:min|max|minimum|maximum)\s+amount|amount\s+range|over\s+[$€£¥]?\d+|under\s+[$€£¥]?\d+|more\s+than\s+[$€£¥]?\d+|less\s+than\s+[$€£¥]?\d+|between\s+[$€£¥]?\d+\s+and\s+[$€£¥]?\d+)\b/i,
    message:
      "Min/max amount range filters are not supported in v1 expense reports. You can sort expenses by amount (highest or lowest) and filter by category, payer, split method, lock status, or search term.",
  },
];

const ANALYTICAL_INTENT_RE =
  /\b(why|explain\s+why|recommend|suggest|advice|forecast|predict|anomal(?:y|ies)|unusual|compare\s+trend(?:s)?|summarize\s+insights?|budget\s+plan)\b/i;

const META_QUESTION_RE =
  /(?:^\s*(?:hi|hello|hey|thanks?|thank\s+you|how\s+are\s+you|what\s+(?:columns?|filters?|fields?|options?|metrics?)|which\s+(?:columns?|filters?|fields?|options?|metrics?)|what\s+can\s+(?:you|i)|can\s+i\s+(?:add|filter|group|sort)|do\s+(?:we|you)\s+have)\b|\b(?:what\s+column(?:s)?\s+(?:we\s+have|are\s+available|can\s+i\s+add)|column(?:s)?\s+i\s+can\s+add|filter(?:s)?\s+i\s+can\s+add|what\s+filter(?:s)?\s+(?:we\s+have|are\s+available|can\s+i\s+add))\b)/i;

const GENERIC_REPORT_CREATE_RE =
  /^\s*(?:please\s+)?(?:create|build|make|start|new|generate|show(?:\s+me)?|open)\s+(?:a\s+|an\s+|new\s+)?(?:expense\s+)?report(?:\s+template|\s+builder)?\s*[.!?]?\s*$/i;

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
      /\b(dining|social|food|restaurant(?:s)?|dinner|lunch|breakfast|brunch|coffee|cafe|meal(?:s)?|drinks?|bar)\b/i,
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
      /\b(?:by|per|group(?:ed)?\s+by)\s+split(?:\s+method(?:s)?)?\b/i,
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
    pattern: /\b(total(?:s)?|sum(?:med)?|total\s+spend(?:ing)?)\b/i,
  },
  {
    metric: REPORT_METRIC.COUNT,
    pattern:
      /\b(count(?:s)?|number\s+of|how\s+many|expense\s+count|transaction\s+count)\b/i,
  },
  {
    metric: REPORT_METRIC.AVG_AMOUNT,
    pattern:
      /\b(average(?:s)?|avg|mean\s+(?:amount|spend(?:ing)?|value|cost|expense(?:s)?))\b/i,
  },
  {
    metric: REPORT_METRIC.MAX_EXPENSE_DATE,
    pattern: /\b(latest\s+date|most\s+recent(?:\s+date)?|last\s+expense\s+date)\b/i,
  },
];

const VALID_SORT_FIELDS = new Set<string>(Object.values(REPORT_SORT_FIELD));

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
    /\b(?:last|past|trailing)\s+(?:3|three)\s+(?:months?|cycles?)\b/i.test(
      message,
    )
  ) {
    return REPORT_TIME_WINDOW.TRAILING_3_CYCLES;
  }
  if (
    /\b(?:last|past|trailing)\s+(?:6|six)\s+(?:months?|cycles?)\b/i.test(
      message,
    )
  ) {
    return REPORT_TIME_WINDOW.TRAILING_6_CYCLES;
  }
  if (/\b(?:ytd|year[\s-]+to[\s-]+date|this\s+year)\b/i.test(message)) {
    return REPORT_TIME_WINDOW.YEAR_TO_DATE;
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
  const hasUnlocked =
    /\b(unlocked|open\s+(?:expenses?|cycles?)|not\s+locked|unfrozen)\b/i.test(
      message,
    );
  const hasLocked = /\b(?<!un)locked(?:\s+(?:expenses?|cycles?))?\b/i.test(
    message,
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

function extractGroupBy(message: string): {
  matched: boolean;
  groupBy: ReportGroupBy[];
} {
  if (ITEMIZED_RE.test(message)) {
    return { matched: true, groupBy: [] };
  }
  const matched: ReportGroupBy[] = [];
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

  if (/\b(?:by\s+count|most\s+frequent|fewest)\b/i.test(message)) {
    field = REPORT_SORT_FIELD.COUNT;
    if (/\bfewest\b/i.test(message)) {
      direction = REPORT_SORT_DIRECTION.ASC;
    } else if (!direction) {
      direction = REPORT_SORT_DIRECTION.DESC;
    }
  } else if (/\b(?:by\s+average|by\s+avg)\b/i.test(message)) {
    field = REPORT_SORT_FIELD.AVG_AMOUNT;
  } else if (/\b(?:by\s+amount|by\s+total|by\s+spend(?:ing)?)\b/i.test(message)) {
    field = isGrouped
      ? REPORT_SORT_FIELD.SUM_AMOUNT
      : REPORT_SORT_FIELD.AMOUNT_CENTS;
  } else if (/\b(?:by\s+date|sort\s+date)\b/i.test(message)) {
    field = isGrouped
      ? REPORT_SORT_FIELD.MAX_EXPENSE_DATE
      : REPORT_SORT_FIELD.EXPENSE_DATE;
  } else if (/\bsort\s+by\s+category\b/i.test(message)) {
    field = REPORT_SORT_FIELD.CATEGORY;
  } else if (/\bsort\s+by\s+cycle\b/i.test(message)) {
    field = REPORT_SORT_FIELD.CYCLE_SLUG;
  } else if (/\bsort\s+by\s+description\b/i.test(message)) {
    field = REPORT_SORT_FIELD.DESCRIPTION;
  } else if (/\bsort\s+by\s+split(?:\s+method)?\b/i.test(message)) {
    field = REPORT_SORT_FIELD.SPLIT_METHOD;
  }

  if (!field && !direction) {
    return null;
  }
  if (!field && direction) {
    return { direction };
  }
  if (field && !direction) {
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
      ? "Itemized Expenses"
      : `By ${spec.groupBy
          .map((dim) => REPORT_GROUP_BY_LABELS[dim] ?? dim)
          .join(" & ")}`;
  const suggestedName = `${prefix}Expenses ${modeLabel}`.slice(0, 80);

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
    /\bremove\b/i.test(message)
  ) {
    return targetKey as ReportFilterKey;
  }
  if (!/\bremove\b|\bdelete\b|\bhide\b/i.test(message)) {
    return null;
  }
  if (/\b(?:expense\s*)?date\b/i.test(message)) return "expenseDate";
  if (/\bcategor(?:y|ies)\b/i.test(message)) return "categories";
  if (/\bpaid\s*by\b|\bpayer\b/i.test(message)) return "paidByIds";
  if (/\bsplit(?:\s*method)?\b/i.test(message)) return "splitMethods";
  if (/\block(?:ed)?(?:\s*status)?\b/i.test(message)) return "isLocked";
  if (/\bsearch\b|\bdescription\b/i.test(message)) return "search";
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
    .replace(/[.!?]+$/, "")
    .replace(/^(?:add\s+)?filter\s+(?:for\s+|by\s+|on\s+)?/i, "")
    .trim();
  if (
    /^(?:add\s+)?(?:expense\s*)?date(?:\s+(?:single|range))?(?:\s+filter)?$/i.test(
      trimmed,
    )
  ) {
    return "expense_date";
  }
  if (/^(?:add\s+)?categor(?:y|ies)(?:\s+filter)?$/i.test(trimmed)) {
    return "category";
  }
  if (/^(?:add\s+)?(?:paid\s*by|payer)(?:\s+filter)?$/i.test(trimmed)) {
    return "paid_by";
  }
  if (/^(?:add\s+)?split(?:\s*method)?(?:\s+filter)?$/i.test(trimmed)) {
    return "split_method";
  }
  if (/^(?:add\s+)?lock(?:\s*status|\s*only)?(?:\s+filter)?$/i.test(trimmed)) {
    return "is_locked";
  }
  if (/^(?:add\s+)?(?:search|description)(?:\s+filter)?$/i.test(trimmed)) {
    return "description";
  }
  return null;
}

function extractRenameTitle(message: string): string | null {
  const match = message.match(
    /^\s*(?:rename(?:\s+(?:this\s+|the\s+)?report)?\s+(?:to|as)\s+|(?:set\s+)?title\s*(?::|to)\s+|call\s+it\s+)["']?(.+?)["']?\s*$/i,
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
    split_method: "splitMethod",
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
  if (!resolved) return null;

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
  matchedAny: boolean;
} {
  let matchedAny = false;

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
    return { ambiguousPayers: payerMatch.matches, matchedAny: true };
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

  return { ambiguousPayers: null, matchedAny };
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
    const removeKey = resolveRemoveFilterKey(message, target.targetKey);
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
    nextSpec.sort = {
      field: nextField,
      direction: nextDirection,
    };
    changes.push(
      `Sorted by ${nextSpec.sort.field} (${nextSpec.sort.direction})`,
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
  input: InternalReportTurnInput,
): InternalReportTurnResult {
  const message = input.message.trim();
  const availablePayers = input.availablePayers ?? [];

  if (!message) {
    return makeNeedsAiResult(input.currentSpec, availablePayers);
  }

  const unsupportedMessage = findUnsupportedReason(message);
  if (unsupportedMessage) {
    return makeUnsupportedResult(
      input.currentSpec,
      availablePayers,
      unsupportedMessage,
    );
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

  if (/^\s*add\s+column\s*$/i.test(message)) {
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
  }

  const globalRemoveKey = resolveRemoveFilterKey(
    message,
    input.selectedTarget?.targetKey,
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

  if (ANALYTICAL_INTENT_RE.test(message) || META_QUESTION_RE.test(message)) {
    return makeNeedsAiResult(input.currentSpec, availablePayers);
  }

  const nextSpec = cloneSpec(input.currentSpec);
  const changes: string[] = [];
  let matchedAny = false;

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
    changes.push(
      groupByResult.groupBy.length === 0
        ? "Switched to itemized expenses"
        : `Grouped by ${groupByResult.groupBy
            .map((d) => REPORT_GROUP_BY_LABELS[d] ?? d)
            .join(", ")}`,
    );
    matchedAny = true;
  }

  const metrics = extractMetrics(message);
  if (metrics.length > 0) {
    nextSpec.metrics = metrics;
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
    nextSpec.sort = {
      field: sortPatch.field ?? nextSpec.sort.field,
      direction: sortPatch.direction ?? nextSpec.sort.direction,
    };
    changes.push(
      `Sorted by ${nextSpec.sort.field} (${nextSpec.sort.direction})`,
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
): InternalReportTurnResult {
  return {
    outcome: AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED,
    assistantMessage: AI_REPORT_CLIENT_MESSAGES.OFFLINE_UNRECOGNIZED_MESSAGE,
    suggestedName: null,
    suggestedDescription: null,
    spec: null,
    clarificationCandidates: [],
    optionCatalog: buildDeterministicOptionCatalog(spec, { availablePayers }),
    changeSummary: null,
  };
}
