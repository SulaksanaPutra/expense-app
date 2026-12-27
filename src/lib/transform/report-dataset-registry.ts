import type { ReportExecutionDataResource } from "@/dto/reports";
import { ValidationError } from "@/lib/errors";
import {
  EXPENSE_REPORT_TABLE,
  REPORT_COLUMN_ALIGN,
  REPORT_COLUMN_TYPE,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
  REPORT_FILTER_CONTROL,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_FIELD,
  type ReportColumnAlign,
  type ReportColumnType,
  type ReportDataset,
  type ReportEntityType,
  type ReportFilterControl,
  type ReportFilterKey,
  type ReportGroupBy,
  type ReportMetric,
  type ReportSortField,
  type ReportTemplate,
} from "@/types";

const DOMAIN_ERROR_MESSAGES = {
  UNKNOWN_REPORT_DATASET: "Unknown report dataset",
} as const;

export type ReportSpec = ReportTemplate["spec_json"];

export interface ReportDatasetColumnDefinition {
  key: string;
  label: string;
  type: ReportColumnType;
  currencyKey?: string;
  align?: ReportColumnAlign;
  sortable: boolean;
  entityType?: ReportEntityType;
}

export interface ReportDatasetFilterDefinition {
  key: ReportFilterKey;
  label: string;
  control: ReportFilterControl;
}

export interface ReportDatasetHydrationKey {
  columnKey: string;
  entityType: ReportEntityType;
}

export interface ReportDatasetDefinition {
  dataset: ReportDataset;
  label: string;
  sourceTable: string;
  executionRpc: string;
  columns: readonly ReportDatasetColumnDefinition[];
  allowedGroupBy: readonly ReportGroupBy[];
  allowedMetrics: readonly ReportMetric[];
  allowedSortFields: readonly ReportSortField[];
  filters: readonly ReportDatasetFilterDefinition[];
  hydrationKeys: readonly ReportDatasetHydrationKey[];
}

export type ReportDatasetRegistry = Record<
  ReportDataset,
  ReportDatasetDefinition
>;

function formatColumnLabelFromKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b(?:Id|Cents)\b$/i, "")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

const ITEMIZED_EXPENSE_REPORT_COLUMNS: readonly ReportDatasetColumnDefinition[] =
  [
    {
      key: "expenseDate",
      label: formatColumnLabelFromKey("expenseDate"),
      type: REPORT_COLUMN_TYPE.DATE,
      align: REPORT_COLUMN_ALIGN.LEFT,
      sortable: true,
    },
    {
      key: "description",
      label: formatColumnLabelFromKey("description"),
      type: REPORT_COLUMN_TYPE.STRING,
      align: REPORT_COLUMN_ALIGN.LEFT,
      sortable: true,
    },
    {
      key: "groupId",
      label: formatColumnLabelFromKey("groupId"),
      type: REPORT_COLUMN_TYPE.STRING,
      align: REPORT_COLUMN_ALIGN.LEFT,
      sortable: false,
      entityType: REPORT_ENTITY_TYPE.GROUP,
    },
    {
      key: "category",
      label: formatColumnLabelFromKey("category"),
      type: REPORT_COLUMN_TYPE.STRING,
      align: REPORT_COLUMN_ALIGN.LEFT,
      sortable: true,
    },
    {
      key: "paidById",
      label: formatColumnLabelFromKey("paidById"),
      type: REPORT_COLUMN_TYPE.STRING,
      align: REPORT_COLUMN_ALIGN.LEFT,
      sortable: false,
      entityType: REPORT_ENTITY_TYPE.USER,
    },
    {
      key: "splitMethod",
      label: formatColumnLabelFromKey("splitMethod"),
      type: REPORT_COLUMN_TYPE.BADGE,
      align: REPORT_COLUMN_ALIGN.CENTER,
      sortable: true,
    },
    {
      key: "amountCents",
      label: formatColumnLabelFromKey("amountCents"),
      type: REPORT_COLUMN_TYPE.MONEY,
      currencyKey: "currency",
      align: REPORT_COLUMN_ALIGN.RIGHT,
      sortable: true,
    },
    {
      key: "isLocked",
      label: formatColumnLabelFromKey("isLocked"),
      type: REPORT_COLUMN_TYPE.BOOLEAN,
      align: REPORT_COLUMN_ALIGN.CENTER,
      sortable: true,
    },
  ];

const GROUP_BY_COLUMN_MAP: Record<
  ReportGroupBy,
  ReportDatasetColumnDefinition
> = {
  [REPORT_GROUP_BY.GROUP_ID]: {
    key: "groupId",
    label: "Group",
    type: REPORT_COLUMN_TYPE.STRING,
    align: REPORT_COLUMN_ALIGN.LEFT,
    sortable: false,
    entityType: REPORT_ENTITY_TYPE.GROUP,
  },
  [REPORT_GROUP_BY.PAID_BY]: {
    key: "paidById",
    label: "Paid By",
    type: REPORT_COLUMN_TYPE.STRING,
    align: REPORT_COLUMN_ALIGN.LEFT,
    sortable: false,
    entityType: REPORT_ENTITY_TYPE.USER,
  },
  [REPORT_GROUP_BY.CATEGORY]: {
    key: "category",
    label: "Category",
    type: REPORT_COLUMN_TYPE.STRING,
    align: REPORT_COLUMN_ALIGN.LEFT,
    sortable: true,
  },
  [REPORT_GROUP_BY.CYCLE_SLUG]: {
    key: "cycleSlug",
    label: formatColumnLabelFromKey("cycleSlug"),
    type: REPORT_COLUMN_TYPE.STRING,
    align: REPORT_COLUMN_ALIGN.LEFT,
    sortable: true,
  },
  [REPORT_GROUP_BY.SPLIT_METHOD]: {
    key: "splitMethod",
    label: formatColumnLabelFromKey("splitMethod"),
    type: REPORT_COLUMN_TYPE.BADGE,
    align: REPORT_COLUMN_ALIGN.CENTER,
    sortable: true,
  },
  [REPORT_GROUP_BY.IS_LOCKED]: {
    key: "isLocked",
    label: formatColumnLabelFromKey("isLocked"),
    type: REPORT_COLUMN_TYPE.BOOLEAN,
    align: REPORT_COLUMN_ALIGN.CENTER,
    sortable: true,
  },
};

const METRIC_COLUMN_MAP: Record<ReportMetric, ReportDatasetColumnDefinition> = {
  [REPORT_METRIC.SUM_AMOUNT]: {
    key: "sumAmountCents",
    label: formatColumnLabelFromKey("sumAmountCents"),
    type: REPORT_COLUMN_TYPE.MONEY,
    currencyKey: "currency",
    align: REPORT_COLUMN_ALIGN.RIGHT,
    sortable: true,
  },
  [REPORT_METRIC.COUNT]: {
    key: "count",
    label: formatColumnLabelFromKey("count"),
    type: REPORT_COLUMN_TYPE.NUMBER,
    align: REPORT_COLUMN_ALIGN.RIGHT,
    sortable: true,
  },
  [REPORT_METRIC.AVG_AMOUNT]: {
    key: "avgAmountCents",
    label: formatColumnLabelFromKey("avgAmountCents"),
    type: REPORT_COLUMN_TYPE.MONEY,
    currencyKey: "currency",
    align: REPORT_COLUMN_ALIGN.RIGHT,
    sortable: true,
  },
  [REPORT_METRIC.MAX_EXPENSE_DATE]: {
    key: "maxExpenseDate",
    label: formatColumnLabelFromKey("maxExpenseDate"),
    type: REPORT_COLUMN_TYPE.DATE,
    align: REPORT_COLUMN_ALIGN.LEFT,
    sortable: true,
  },
};

const GROUPED_CURRENCY_COLUMN: ReportDatasetColumnDefinition = {
  key: "currency",
  label: "Currency",
  type: REPORT_COLUMN_TYPE.STRING,
  align: REPORT_COLUMN_ALIGN.CENTER,
  sortable: true,
};

const GROUPED_LOCK_STATUS_COLUMN: ReportDatasetColumnDefinition = {
  key: "lockState",
  label: "Lock Status",
  type: REPORT_COLUMN_TYPE.BADGE,
  align: REPORT_COLUMN_ALIGN.CENTER,
  sortable: false,
};

export const REPORT_DATASET_REGISTRY: ReportDatasetRegistry = {
  [REPORT_DATASET.EXPENSE_REPORTS]: {
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    label: "Expense Reports",
    sourceTable: EXPENSE_REPORT_TABLE.EXPENSE_REPORTS,
    executionRpc: "run_expense_report_query",
    columns: ITEMIZED_EXPENSE_REPORT_COLUMNS,
    allowedGroupBy: [
      REPORT_GROUP_BY.GROUP_ID,
      REPORT_GROUP_BY.PAID_BY,
      REPORT_GROUP_BY.CATEGORY,
      REPORT_GROUP_BY.CYCLE_SLUG,
      REPORT_GROUP_BY.SPLIT_METHOD,
      REPORT_GROUP_BY.IS_LOCKED,
    ],
    allowedMetrics: [
      REPORT_METRIC.SUM_AMOUNT,
      REPORT_METRIC.COUNT,
      REPORT_METRIC.AVG_AMOUNT,
      REPORT_METRIC.MAX_EXPENSE_DATE,
    ],
    allowedSortFields: [
      REPORT_SORT_FIELD.EXPENSE_DATE,
      REPORT_SORT_FIELD.AMOUNT_CENTS,
      REPORT_SORT_FIELD.CATEGORY,
      REPORT_SORT_FIELD.DESCRIPTION,
      REPORT_SORT_FIELD.CYCLE_SLUG,
      REPORT_SORT_FIELD.SPLIT_METHOD,
      REPORT_SORT_FIELD.IS_LOCKED,
      REPORT_SORT_FIELD.CURRENCY,
      REPORT_SORT_FIELD.SUM_AMOUNT,
      REPORT_SORT_FIELD.COUNT,
      REPORT_SORT_FIELD.AVG_AMOUNT,
      REPORT_SORT_FIELD.MAX_EXPENSE_DATE,
    ],
    filters: [
      {
        key: "expenseDate",
        label: "Expense Date",
        control: REPORT_FILTER_CONTROL.DATE_RANGE,
      },
      {
        key: "categories",
        label: "Categories",
        control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
      },
      {
        key: "paidByIds",
        label: "Paid By",
        control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
      },
      {
        key: "splitMethods",
        label: "Split Method",
        control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
      },
      {
        key: "isLocked",
        label: "Locked Only",
        control: REPORT_FILTER_CONTROL.BOOLEAN,
      },
      {
        key: "search",
        label: "Search",
        control: REPORT_FILTER_CONTROL.SEARCH,
      },
    ],
    hydrationKeys: [
      { columnKey: "groupId", entityType: REPORT_ENTITY_TYPE.GROUP },
      { columnKey: "paidById", entityType: REPORT_ENTITY_TYPE.USER },
    ],
  },
};

export function getDatasetDefinition(
  dataset: ReportDataset,
): ReportDatasetDefinition {
  if (!Object.prototype.hasOwnProperty.call(REPORT_DATASET_REGISTRY, dataset)) {
    throw new ValidationError(DOMAIN_ERROR_MESSAGES.UNKNOWN_REPORT_DATASET, {
      dataset: String(dataset),
    });
  }
  return REPORT_DATASET_REGISTRY[dataset];
}

function toColumnResource(
  definition: ReportDatasetColumnDefinition,
): ReportExecutionDataResource["columns"][number] {
  return {
    key: definition.key,
    label: definition.label,
    type: definition.type,
    ...(definition.currencyKey !== undefined
      ? { currencyKey: definition.currencyKey }
      : {}),
    ...(definition.align !== undefined ? { align: definition.align } : {}),
    sortable: definition.sortable,
    ...(definition.entityType !== undefined
      ? { entityType: definition.entityType }
      : {}),
  };
}

function joinNonEmptyValues(
  values: readonly string[] | undefined,
): string | null {
  if (!values || values.length === 0) {
    return null;
  }
  const normalized = values
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return normalized.length > 0 ? normalized.join(", ") : null;
}

export function deriveReportColumns(
  spec: ReportSpec,
): ReportExecutionDataResource["columns"] {
  const definition = getDatasetDefinition(spec.dataset);

  const uniqueGroupBy: ReportGroupBy[] = [];
  for (const dimension of spec.groupBy) {
    if (
      Object.prototype.hasOwnProperty.call(GROUP_BY_COLUMN_MAP, dimension) &&
      !uniqueGroupBy.includes(dimension)
    ) {
      uniqueGroupBy.push(dimension);
    }
  }

  const uniqueMetrics: ReportMetric[] = [];
  for (const metric of spec.metrics) {
    if (
      Object.prototype.hasOwnProperty.call(METRIC_COLUMN_MAP, metric) &&
      !uniqueMetrics.includes(metric)
    ) {
      uniqueMetrics.push(metric);
    }
  }

  if (uniqueGroupBy.length === 0) {
    const baseColumns =
      uniqueMetrics.length > 0
        ? [
            GROUPED_CURRENCY_COLUMN,
            ...uniqueMetrics.map((metric) => METRIC_COLUMN_MAP[metric]),
          ].map(toColumnResource)
        : definition.columns.map(toColumnResource);
    if (spec.columns && spec.columns.length > 0) {
      const byKey = new Map(baseColumns.map((col) => [col.key, col]));
      const ordered = spec.columns
        .map((key) => byKey.get(key))
        .filter(
          (col): col is ReportExecutionDataResource["columns"][number] =>
            col !== undefined,
        );
      if (ordered.length > 0) return ordered;
    }
    return baseColumns;
  }

  const columns: ReportDatasetColumnDefinition[] = uniqueGroupBy.map(
    (dimension) => GROUP_BY_COLUMN_MAP[dimension],
  );
  columns.push(GROUPED_CURRENCY_COLUMN);

  const metrics: readonly ReportMetric[] =
    uniqueMetrics.length > 0
      ? uniqueMetrics
      : [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT];

  for (const metric of metrics) {
    columns.push(METRIC_COLUMN_MAP[metric]);
  }

  if (!uniqueGroupBy.includes(REPORT_GROUP_BY.IS_LOCKED)) {
    columns.push(GROUPED_LOCK_STATUS_COLUMN);
  }

  const derived = columns.map(toColumnResource);
  if (spec.columns && spec.columns.length > 0) {
    const byKey = new Map(derived.map((col) => [col.key, col]));
    const ordered = spec.columns
      .map((key) => byKey.get(key))
      .filter(
        (col): col is ReportExecutionDataResource["columns"][number] =>
          col !== undefined,
      );
    if (ordered.length > 0) return ordered;
  }
  return derived;
}

export function deriveReportFilters(
  spec: ReportSpec,
): ReportExecutionDataResource["filters"] {
  getDatasetDefinition(spec.dataset);
  const activeFilters = spec.filters ?? {};
  const controls = Array.isArray(spec.filterControls)
    ? spec.filterControls
    : [];

  return controls.map(
    (filterDef): ReportExecutionDataResource["filters"][number] => {
      if (filterDef.key === "expenseDate") {
        const rangeValue =
          filterDef.control === REPORT_FILTER_CONTROL.DATE
            ? activeFilters.date?.trim() || null
            : [activeFilters.dateFrom?.trim(), activeFilters.dateTo?.trim()]
                .filter(Boolean)
                .join(" – ") || null;
        return {
          key: filterDef.key,
          label: filterDef.label,
          control: filterDef.control,
          activeValue: rangeValue,
        };
      }
      if (filterDef.key === "categories") {
        return {
          key: filterDef.key,
          label: filterDef.label,
          control: filterDef.control,
          activeValue: joinNonEmptyValues(activeFilters.categories),
        };
      }
      if (filterDef.key === "paidByIds") {
        return {
          key: filterDef.key,
          label: filterDef.label,
          control: filterDef.control,
          activeValue: joinNonEmptyValues(activeFilters.paidByIds),
        };
      }
      if (filterDef.key === "splitMethods") {
        return {
          key: filterDef.key,
          label: filterDef.label,
          control: filterDef.control,
          activeValue: joinNonEmptyValues(activeFilters.splitMethods),
        };
      }
      if (filterDef.key === "isLocked") {
        return {
          key: filterDef.key,
          label: filterDef.label,
          control: filterDef.control,
          activeBoolean: activeFilters.isLocked ?? null,
        };
      }
      const trimmedSearch = activeFilters.search?.trim();
      return {
        key: filterDef.key,
        label: filterDef.label,
        control: filterDef.control,
        activeValue: trimmedSearch ? trimmedSearch : null,
      };
    },
  );
}
