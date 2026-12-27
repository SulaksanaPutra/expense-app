import type { ReportSpecRequest } from "@/dto/report-templates";
import {
  AI_REPORT_LIMITS,
  EXPENSE_CATEGORY,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
  type DeterministicOptionGroup,
  type DeterministicOptionGroupKey,
  type DeterministicOptionItem,
  type DeterministicReportOptionCatalog,
  type ReportGroupBy,
  type ReportMetric,
  type ReportSortDirection,
  type ReportSortField,
  type ReportTimeWindow,
  type SplitMethod,
} from "@/utils/ai-report-ui-types";
import {
  REPORT_GROUP_BY_LABELS,
  REPORT_SPLIT_METHOD_LABELS,
  REPORT_TIME_WINDOW_LABELS,
} from "@/app/(app)/reports/utils/report-labels";

const REPORT_DATASET = {
  EXPENSE_REPORTS: "EXPENSE_REPORTS",
} as const;

const DEFAULT_CATEGORIES: readonly string[] = Object.values(EXPENSE_CATEGORY);

const ALL_SPLIT_METHODS: readonly SplitMethod[] = Object.values(SPLIT_METHOD);

const ALL_TIME_WINDOWS: readonly ReportTimeWindow[] =
  Object.values(REPORT_TIME_WINDOW);

const ALL_GROUP_BY_DIMENSIONS: readonly ReportGroupBy[] =
  Object.values(REPORT_GROUP_BY);

const ALL_METRICS: readonly ReportMetric[] = Object.values(REPORT_METRIC);

const METRIC_LABELS: Record<ReportMetric, string> = {
  [REPORT_METRIC.SUM_AMOUNT]: "Total Spend",
  [REPORT_METRIC.COUNT]: "Transactions",
  [REPORT_METRIC.AVG_AMOUNT]: "Average",
  [REPORT_METRIC.MAX_EXPENSE_DATE]: "Latest Expense",
};

const SORT_FIELD_LABELS: Record<ReportSortField, string> = {
  [REPORT_SORT_FIELD.EXPENSE_DATE]: "Date",
  [REPORT_SORT_FIELD.AMOUNT_CENTS]: "Amount",
  [REPORT_SORT_FIELD.CATEGORY]: "Category",
  [REPORT_SORT_FIELD.DESCRIPTION]: "Description",
  [REPORT_SORT_FIELD.CYCLE_SLUG]: "Cycle",
  [REPORT_SORT_FIELD.SPLIT_METHOD]: "Split Method",
  [REPORT_SORT_FIELD.IS_LOCKED]: "Locked",
  [REPORT_SORT_FIELD.CURRENCY]: "Currency",
  [REPORT_SORT_FIELD.SUM_AMOUNT]: "Total Spend",
  [REPORT_SORT_FIELD.COUNT]: "Transactions",
  [REPORT_SORT_FIELD.AVG_AMOUNT]: "Average",
  [REPORT_SORT_FIELD.MAX_EXPENSE_DATE]: "Latest Expense",
};

const ITEMIZED_SORT_FIELDS: readonly ReportSortField[] = [
  REPORT_SORT_FIELD.EXPENSE_DATE,
  REPORT_SORT_FIELD.AMOUNT_CENTS,
  REPORT_SORT_FIELD.CATEGORY,
  REPORT_SORT_FIELD.DESCRIPTION,
  REPORT_SORT_FIELD.CYCLE_SLUG,
  REPORT_SORT_FIELD.SPLIT_METHOD,
  REPORT_SORT_FIELD.IS_LOCKED,
  REPORT_SORT_FIELD.CURRENCY,
];

const GROUP_BY_TO_SORT_FIELD: Partial<Record<ReportGroupBy, ReportSortField>> = {
  [REPORT_GROUP_BY.CATEGORY]: REPORT_SORT_FIELD.CATEGORY,
  [REPORT_GROUP_BY.CYCLE_SLUG]: REPORT_SORT_FIELD.CYCLE_SLUG,
  [REPORT_GROUP_BY.SPLIT_METHOD]: REPORT_SORT_FIELD.SPLIT_METHOD,
  [REPORT_GROUP_BY.IS_LOCKED]: REPORT_SORT_FIELD.IS_LOCKED,
};

const METRIC_TO_SORT_FIELD: Record<ReportMetric, ReportSortField> = {
  [REPORT_METRIC.SUM_AMOUNT]: REPORT_SORT_FIELD.SUM_AMOUNT,
  [REPORT_METRIC.COUNT]: REPORT_SORT_FIELD.COUNT,
  [REPORT_METRIC.AVG_AMOUNT]: REPORT_SORT_FIELD.AVG_AMOUNT,
  [REPORT_METRIC.MAX_EXPENSE_DATE]: REPORT_SORT_FIELD.MAX_EXPENSE_DATE,
};

const LOCK_FILTER_VALUE = {
  ALL: "all",
  LOCKED: "true",
  OPEN: "false",
} as const;

function uniqueStrings<T extends string>(values: readonly T[]): T[] {
  const seen = new Set<T>();
  const result: T[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function getValidSortFields(spec: ReportSpecRequest): ReportSortField[] {
  if (spec.groupBy.length === 0 && spec.metrics.length === 0) {
    return [...ITEMIZED_SORT_FIELDS];
  }

  const fields: ReportSortField[] = [];
  for (const metric of spec.metrics) {
    fields.push(METRIC_TO_SORT_FIELD[metric]);
  }
  for (const dimension of spec.groupBy) {
    const mapped = GROUP_BY_TO_SORT_FIELD[dimension];
    if (mapped) {
      fields.push(mapped);
    }
  }
  fields.push(REPORT_SORT_FIELD.CURRENCY);
  return uniqueStrings(fields);
}

function normalizeStringArray(
  value: string | string[] | boolean | null,
): string[] {
  if (Array.isArray(value)) {
    return uniqueStrings(
      value.map((item) => item.trim()).filter((item) => item.length > 0),
    );
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? [trimmed] : [];
  }
  return [];
}

function toLockValueString(isLocked: boolean | null | undefined): string {
  if (isLocked === true) return LOCK_FILTER_VALUE.LOCKED;
  if (isLocked === false) return LOCK_FILTER_VALUE.OPEN;
  return LOCK_FILTER_VALUE.ALL;
}

function isInferred(
  inferredKeys:
    | Partial<Record<DeterministicOptionGroupKey, string[]>>
    | undefined,
  key: DeterministicOptionGroupKey,
  value: string,
): boolean {
  const entries = inferredKeys?.[key];
  return entries ? entries.includes(value) : false;
}

function buildCatalogSummary(spec: ReportSpecRequest): string {
  const parts: string[] = [
    REPORT_TIME_WINDOW_LABELS[spec.timeWindow] ?? spec.timeWindow,
  ];

  if (spec.groupBy.length > 0) {
    const labels = spec.groupBy.map(
      (dimension) => REPORT_GROUP_BY_LABELS[dimension] ?? dimension,
    );
    parts.push(`Grouped by ${labels.join(" & ")}`);
  } else {
    parts.push("Itemized expenses");
  }

  const activeFilters: string[] = [];
  if (spec.filters.date?.trim()) {
    activeFilters.push(`date ${spec.filters.date.trim()}`);
  } else if (spec.filters.dateFrom?.trim() || spec.filters.dateTo?.trim()) {
    activeFilters.push(
      `date ${[spec.filters.dateFrom?.trim(), spec.filters.dateTo?.trim()]
        .filter(Boolean)
        .join(" to ")}`,
    );
  }
  if (spec.filters.categories && spec.filters.categories.length > 0) {
    activeFilters.push(`${spec.filters.categories.length} categories`);
  }
  if (spec.filters.paidByIds && spec.filters.paidByIds.length > 0) {
    activeFilters.push(`${spec.filters.paidByIds.length} payers`);
  }
  if (spec.filters.splitMethods && spec.filters.splitMethods.length > 0) {
    activeFilters.push(`${spec.filters.splitMethods.length} split methods`);
  }
  if (spec.filters.isLocked === true) {
    activeFilters.push("locked only");
  } else if (spec.filters.isLocked === false) {
    activeFilters.push("open only");
  }
  if (spec.filters.search?.trim()) {
    activeFilters.push(`search "${spec.filters.search.trim()}"`);
  }

  if (activeFilters.length > 0) {
    parts.push(`Filters: ${activeFilters.join(", ")}`);
  }

  const sortLabel = SORT_FIELD_LABELS[spec.sort.field] ?? spec.sort.field;
  parts.push(
    `Sorted by ${sortLabel} (${spec.sort.direction === REPORT_SORT_DIRECTION.ASC ? "Ascending" : "Descending"})`,
  );

  return parts.join(" · ");
}

export function reconcileReportSpecBehavior(
  spec: ReportSpecRequest,
): ReportSpecRequest {
  const validGroupBy = uniqueStrings(
    spec.groupBy.filter((dimension): dimension is ReportGroupBy =>
      ALL_GROUP_BY_DIMENSIONS.includes(dimension),
    ),
  ).slice(0, REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS);

  let validMetrics = uniqueStrings(
    spec.metrics.filter((metric): metric is ReportMetric =>
      ALL_METRICS.includes(metric),
    ),
  ).slice(0, AI_REPORT_LIMITS.MAX_METRICS);

  if (validGroupBy.length > 0 && validMetrics.length === 0) {
    validMetrics = [REPORT_METRIC.SUM_AMOUNT];
  }

  const normalizedTimeWindow = ALL_TIME_WINDOWS.includes(spec.timeWindow)
    ? spec.timeWindow
    : REPORT_TIME_WINDOW.SINGLE_CYCLE;

  const normalizedFilters = {
    ...(spec.filters.date && spec.filters.date.trim().length > 0
      ? { date: spec.filters.date.trim() }
      : {}),
    ...(spec.filters.dateFrom && spec.filters.dateFrom.trim().length > 0
      ? { dateFrom: spec.filters.dateFrom.trim() }
      : {}),
    ...(spec.filters.dateTo && spec.filters.dateTo.trim().length > 0
      ? { dateTo: spec.filters.dateTo.trim() }
      : {}),
    ...(spec.filters.categories && spec.filters.categories.length > 0
      ? { categories: uniqueStrings(spec.filters.categories) }
      : {}),
    ...(spec.filters.paidByIds && spec.filters.paidByIds.length > 0
      ? { paidByIds: uniqueStrings(spec.filters.paidByIds) }
      : {}),
    ...(spec.filters.splitMethods && spec.filters.splitMethods.length > 0
      ? { splitMethods: uniqueStrings(spec.filters.splitMethods) }
      : {}),
    ...(spec.filters.isLocked !== undefined
      ? { isLocked: spec.filters.isLocked }
      : {}),
    ...(spec.filters.search && spec.filters.search.trim().length > 0
      ? { search: spec.filters.search.trim().slice(0, AI_REPORT_LIMITS.MAX_SEARCH_LENGTH) }
      : {}),
  };

  const interimSpec: ReportSpecRequest = {
    ...spec,
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: normalizedTimeWindow,
    groupBy: validGroupBy,
    metrics: validMetrics,
    filters: normalizedFilters,
    sort: spec.sort,
  };

  const validSortFields = getValidSortFields(interimSpec);
  const currentSortField = spec.sort?.field;
  let nextSortField: ReportSortField;

  if (currentSortField && validSortFields.includes(currentSortField)) {
    nextSortField = currentSortField;
  } else if (validGroupBy.length > 0 || validMetrics.length > 0) {
    nextSortField = validMetrics.includes(REPORT_METRIC.SUM_AMOUNT)
      ? REPORT_SORT_FIELD.SUM_AMOUNT
      : METRIC_TO_SORT_FIELD[validMetrics[0] ?? REPORT_METRIC.SUM_AMOUNT];
  } else {
    nextSortField = REPORT_SORT_FIELD.EXPENSE_DATE;
  }

  const nextSortDirection: ReportSortDirection =
    spec.sort?.direction === REPORT_SORT_DIRECTION.ASC ||
    spec.sort?.direction === REPORT_SORT_DIRECTION.DESC
      ? spec.sort.direction
      : REPORT_SORT_DIRECTION.DESC;

  return {
    ...interimSpec,
    sort: {
      field: nextSortField,
      direction: nextSortDirection,
    },
  };
}

export function buildDeterministicOptionCatalog(
  spec: ReportSpecRequest,
  options?: {
    availablePayers?: Array<{ id: string; label: string }>;
    inferredKeys?: Partial<Record<DeterministicOptionGroupKey, string[]>>;
  },
): DeterministicReportOptionCatalog {
  const reconciled = reconcileReportSpecBehavior(spec);
  const inferredKeys = options?.inferredKeys;
  const availablePayers = options?.availablePayers ?? [];

  const selectedCategories = reconciled.filters.categories ?? [];
  const allCategories = uniqueStrings([
    ...DEFAULT_CATEGORIES,
    ...selectedCategories,
  ]);

  const categoryItems: DeterministicOptionItem[] = allCategories.map(
    (category) => ({
      value: category,
      label: category,
      selected: selectedCategories.includes(category),
      ...(isInferred(inferredKeys, "categories", category)
        ? { inferred: true }
        : {}),
    }),
  );

  const selectedPaidByIds = reconciled.filters.paidByIds ?? [];
  const payerItems: DeterministicOptionItem[] = availablePayers.map(
    (payer) => ({
      value: payer.id,
      label: payer.label,
      selected: selectedPaidByIds.includes(payer.id),
      ...(isInferred(inferredKeys, "paidByIds", payer.id)
        ? { inferred: true }
        : {}),
    }),
  );

  const selectedSplitMethods = reconciled.filters.splitMethods ?? [];
  const splitMethodItems: DeterministicOptionItem[] = ALL_SPLIT_METHODS.map(
    (method) => ({
      value: method,
      label: REPORT_SPLIT_METHOD_LABELS[method] ?? method,
      selected: selectedSplitMethods.includes(method),
      ...(isInferred(inferredKeys, "splitMethods", method)
        ? { inferred: true }
        : {}),
    }),
  );

  const currentLockValue = toLockValueString(reconciled.filters.isLocked);
  const lockItems: DeterministicOptionItem[] = [
    {
      value: LOCK_FILTER_VALUE.ALL,
      label: "All",
      selected: currentLockValue === LOCK_FILTER_VALUE.ALL,
      ...(isInferred(inferredKeys, "isLocked", LOCK_FILTER_VALUE.ALL)
        ? { inferred: true }
        : {}),
    },
    {
      value: LOCK_FILTER_VALUE.LOCKED,
      label: "Locked only",
      selected: currentLockValue === LOCK_FILTER_VALUE.LOCKED,
      ...(isInferred(inferredKeys, "isLocked", LOCK_FILTER_VALUE.LOCKED)
        ? { inferred: true }
        : {}),
    },
    {
      value: LOCK_FILTER_VALUE.OPEN,
      label: "Open only",
      selected: currentLockValue === LOCK_FILTER_VALUE.OPEN,
      ...(isInferred(inferredKeys, "isLocked", LOCK_FILTER_VALUE.OPEN)
        ? { inferred: true }
        : {}),
    },
  ];

  const filters: DeterministicOptionGroup[] = [
    {
      key: "categories",
      section: "filter",
      label: "Categories",
      selectionMode: "multi",
      options: categoryItems,
    },
    {
      key: "paidByIds",
      section: "filter",
      label: "Paid By",
      selectionMode: "multi",
      options: payerItems,
    },
    {
      key: "splitMethods",
      section: "filter",
      label: "Split Method",
      selectionMode: "multi",
      options: splitMethodItems,
    },
    {
      key: "isLocked",
      section: "filter",
      label: "Lock Status",
      selectionMode: "toggle",
      options: lockItems,
    },
    {
      key: "search",
      section: "filter",
      label: "Description Search",
      selectionMode: "text",
      options: [],
      textValue: reconciled.filters.search ?? "",
    },
  ];

  const timeWindowItems: DeterministicOptionItem[] = ALL_TIME_WINDOWS.map(
    (window) => ({
      value: window,
      label: REPORT_TIME_WINDOW_LABELS[window] ?? window,
      selected: reconciled.timeWindow === window,
      ...(isInferred(inferredKeys, "timeWindow", window)
        ? { inferred: true }
        : {}),
    }),
  );

  const groupByItems: DeterministicOptionItem[] = ALL_GROUP_BY_DIMENSIONS.map(
    (dimension) => {
      const selected = reconciled.groupBy.includes(dimension);
      const disabled =
        !selected &&
        reconciled.groupBy.length >=
          REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS;
      return {
        value: dimension,
        label: REPORT_GROUP_BY_LABELS[dimension] ?? dimension,
        selected,
        ...(isInferred(inferredKeys, "groupBy", dimension)
          ? { inferred: true }
          : {}),
        ...(disabled ? { disabled: true } : {}),
      };
    },
  );

  const isGrouped = reconciled.groupBy.length > 0;
  const metricItems: DeterministicOptionItem[] = ALL_METRICS.map((metric) => {
    const selected = reconciled.metrics.includes(metric);
    const disabled =
      !isGrouped ||
      (!selected && reconciled.metrics.length >= AI_REPORT_LIMITS.MAX_METRICS);
    return {
      value: metric,
      label: METRIC_LABELS[metric],
      selected,
      ...(isInferred(inferredKeys, "metrics", metric)
        ? { inferred: true }
        : {}),
      ...(disabled ? { disabled: true } : {}),
    };
  });

  const validSortFields = getValidSortFields(reconciled);
  const sortFieldItems: DeterministicOptionItem[] = validSortFields.map(
    (field) => ({
      value: field,
      label: SORT_FIELD_LABELS[field],
      selected: reconciled.sort.field === field,
      ...(isInferred(inferredKeys, "sortField", field)
        ? { inferred: true }
        : {}),
    }),
  );

  const sortDirectionItems: DeterministicOptionItem[] = [
    {
      value: REPORT_SORT_DIRECTION.DESC,
      label: "Descending",
      selected: reconciled.sort.direction === REPORT_SORT_DIRECTION.DESC,
      ...(isInferred(inferredKeys, "sortDirection", REPORT_SORT_DIRECTION.DESC)
        ? { inferred: true }
        : {}),
    },
    {
      value: REPORT_SORT_DIRECTION.ASC,
      label: "Ascending",
      selected: reconciled.sort.direction === REPORT_SORT_DIRECTION.ASC,
      ...(isInferred(inferredKeys, "sortDirection", REPORT_SORT_DIRECTION.ASC)
        ? { inferred: true }
        : {}),
    },
  ];

  const behaviors: DeterministicOptionGroup[] = [
    {
      key: "timeWindow",
      section: "behavior",
      label: "Time Window",
      selectionMode: "single",
      options: timeWindowItems,
    },
    {
      key: "groupBy",
      section: "behavior",
      label: "Group By",
      selectionMode: "multi",
      maxSelections: REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS,
      options: groupByItems,
    },
    {
      key: "metrics",
      section: "behavior",
      label: "Metrics",
      selectionMode: "multi",
      maxSelections: AI_REPORT_LIMITS.MAX_METRICS,
      options: metricItems,
    },
    {
      key: "sortField",
      section: "behavior",
      label: "Sort By",
      selectionMode: "single",
      options: sortFieldItems,
    },
    {
      key: "sortDirection",
      section: "behavior",
      label: "Sort Direction",
      selectionMode: "single",
      options: sortDirectionItems,
    },
  ];

  return {
    filters,
    behaviors,
    summary: buildCatalogSummary(reconciled),
  };
}

export function applyDeterministicOptionChange(
  spec: ReportSpecRequest,
  key: DeterministicOptionGroupKey,
  value: string | string[] | boolean | null,
): { spec: ReportSpecRequest; changeSummary: string } {
  const nextFilters = { ...spec.filters };
  let nextSpec: ReportSpecRequest = {
    ...spec,
    groupBy: [...spec.groupBy],
    metrics: [...spec.metrics],
    filters: nextFilters,
    sort: { ...spec.sort },
  };
  let changeSummary = "Updated report configuration";

  switch (key) {
    case "categories": {
      const categories = normalizeStringArray(value);
      nextFilters.categories = categories.length > 0 ? categories : undefined;
      changeSummary =
        categories.length > 0
          ? `Set categories filter to ${categories.join(", ")}`
          : "Cleared categories filter";
      break;
    }
    case "paidByIds": {
      const paidByIds = normalizeStringArray(value);
      nextFilters.paidByIds = paidByIds.length > 0 ? paidByIds : undefined;
      changeSummary =
        paidByIds.length > 0
          ? `Filtered by ${paidByIds.length} payer${paidByIds.length === 1 ? "" : "s"}`
          : "Cleared payer filter";
      break;
    }
    case "splitMethods": {
      const rawMethods = normalizeStringArray(value);
      const splitMethods = rawMethods.filter((method): method is SplitMethod =>
        ALL_SPLIT_METHODS.includes(method as SplitMethod),
      );
      nextFilters.splitMethods =
        splitMethods.length > 0 ? splitMethods : undefined;
      changeSummary =
        splitMethods.length > 0
          ? `Set split method filter to ${splitMethods
              .map((method) => REPORT_SPLIT_METHOD_LABELS[method] ?? method)
              .join(", ")}`
          : "Cleared split method filter";
      break;
    }
    case "isLocked": {
      let nextLocked: boolean | null = null;
      if (value === true || value === LOCK_FILTER_VALUE.LOCKED) {
        nextLocked = true;
      } else if (value === false || value === LOCK_FILTER_VALUE.OPEN) {
        nextLocked = false;
      }
      nextFilters.isLocked = nextLocked;
      changeSummary =
        nextLocked === true
          ? "Filtered to locked expenses only"
          : nextLocked === false
            ? "Filtered to open expenses only"
            : "Cleared lock status filter";
      break;
    }
    case "search": {
      const trimmed = typeof value === "string" ? value.trim() : "";
      nextFilters.search = trimmed.length > 0 ? trimmed : undefined;
      changeSummary =
        trimmed.length > 0
          ? `Set description search to "${trimmed}"`
          : "Cleared description search";
      break;
    }
    case "timeWindow": {
      if (
        typeof value === "string" &&
        ALL_TIME_WINDOWS.includes(value as ReportTimeWindow)
      ) {
        nextSpec = { ...nextSpec, timeWindow: value as ReportTimeWindow };
        changeSummary = `Set time window to ${REPORT_TIME_WINDOW_LABELS[value] ?? value}`;
      }
      break;
    }
    case "groupBy": {
      const rawDimensions = normalizeStringArray(value);
      const dimensions = rawDimensions.filter((dim): dim is ReportGroupBy =>
        ALL_GROUP_BY_DIMENSIONS.includes(dim as ReportGroupBy),
      );
      nextSpec = {
        ...nextSpec,
        groupBy: dimensions,
        ...(dimensions.length === 0 ? { metrics: [] } : {}),
      };
      changeSummary =
        dimensions.length > 0
          ? `Grouped report by ${dimensions
              .map((dim) => REPORT_GROUP_BY_LABELS[dim] ?? dim)
              .join(" & ")}`
          : "Switched report to itemized expenses";
      break;
    }
    case "metrics": {
      const rawMetrics = normalizeStringArray(value);
      const metrics = rawMetrics.filter((metric): metric is ReportMetric =>
        ALL_METRICS.includes(metric as ReportMetric),
      );
      nextSpec = { ...nextSpec, metrics };
      changeSummary =
        metrics.length > 0
          ? `Set metrics to ${metrics.map((metric) => METRIC_LABELS[metric]).join(", ")}`
          : "Cleared metrics selection";
      break;
    }
    case "sortField": {
      if (
        typeof value === "string" &&
        Object.values(REPORT_SORT_FIELD).includes(value as ReportSortField)
      ) {
        const nextField = value as ReportSortField;
        nextSpec = {
          ...nextSpec,
          sort: { ...nextSpec.sort, field: nextField },
        };
        changeSummary = `Sorted report by ${SORT_FIELD_LABELS[nextField]}`;
      }
      break;
    }
    case "sortDirection": {
      if (
        value === REPORT_SORT_DIRECTION.ASC ||
        value === REPORT_SORT_DIRECTION.DESC
      ) {
        nextSpec = {
          ...nextSpec,
          sort: { ...nextSpec.sort, direction: value },
        };
        changeSummary = `Set sort direction to ${value === REPORT_SORT_DIRECTION.ASC ? "Ascending" : "Descending"}`;
      }
      break;
    }
  }

  return {
    spec: reconcileReportSpecBehavior(nextSpec),
    changeSummary,
  };
}
