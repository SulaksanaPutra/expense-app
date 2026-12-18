import type { ReportExecutionDataResource } from "@/dto/reports";
import {
  EXPENSE_CATEGORY,
  REPORT_ENTITY_TYPE,
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_KPI_LABEL,
  REPORT_LOCK_AGGREGATE_STATE,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  SPLIT_METHOD,
  type SplitMethod,
} from "@/types";
import {
  deriveReportColumns,
  deriveReportFilters,
  type ReportSpec,
} from "@/lib/transform/report-dataset-registry";
import { resolveTimeWindowCycles } from "@/lib/transform/report-time-window";

interface SampleExpenseRecord {
  expenseId: string;
  groupId: string;
  paidById: string;
  category: string;
  cycleSlug: string;
  expenseDate: string;
  description: string;
  splitMethod: SplitMethod;
  isLocked: boolean;
  currency: string;
  amountCents: number;
}

const SAMPLE_GROUP_HOME_ID = "00000000-0000-4000-8000-000000000101";
const SAMPLE_GROUP_TRIP_ID = "00000000-0000-4000-8000-000000000102";
const SAMPLE_USER_ALEX_ID = "00000000-0000-4000-8000-000000000201";
const SAMPLE_USER_MAYA_ID = "00000000-0000-4000-8000-000000000202";
const SAMPLE_USER_JORDAN_ID = "00000000-0000-4000-8000-000000000203";

const SAMPLE_ENTITIES: readonly ReportExecutionDataResource["entities"][number][] =
  [
    {
      entityType: REPORT_ENTITY_TYPE.GROUP,
      id: SAMPLE_GROUP_HOME_ID,
      label: "Apartment 4B",
      secondaryLabel: "USD",
      avatarUrl: null,
    },
    {
      entityType: REPORT_ENTITY_TYPE.GROUP,
      id: SAMPLE_GROUP_TRIP_ID,
      label: "Lisbon Getaway",
      secondaryLabel: "EUR",
      avatarUrl: null,
    },
    {
      entityType: REPORT_ENTITY_TYPE.USER,
      id: SAMPLE_USER_ALEX_ID,
      label: "Alex Rivera",
      secondaryLabel: "alex@example.com",
      avatarUrl: null,
    },
    {
      entityType: REPORT_ENTITY_TYPE.USER,
      id: SAMPLE_USER_MAYA_ID,
      label: "Maya Chen",
      secondaryLabel: "maya@example.com",
      avatarUrl: null,
    },
    {
      entityType: REPORT_ENTITY_TYPE.USER,
      id: SAMPLE_USER_JORDAN_ID,
      label: "Jordan Lee",
      secondaryLabel: "jordan@example.com",
      avatarUrl: null,
    },
  ];

const SAMPLE_FIXTURES: ReadonlyArray<
  Omit<SampleExpenseRecord, "cycleSlug" | "expenseDate"> & {
    dayOfMonth: number;
    cycleOffset: number;
  }
> = [
  {
    expenseId: "00000000-0000-4000-8000-000000000301",
    groupId: SAMPLE_GROUP_HOME_ID,
    paidById: SAMPLE_USER_ALEX_ID,
    category: EXPENSE_CATEGORY.GROCERIES,
    dayOfMonth: 4,
    cycleOffset: 0,
    description: "Trader Joe's weekly market run",
    splitMethod: SPLIT_METHOD.EQUAL,
    isLocked: true,
    currency: "USD",
    amountCents: 14850,
  },
  {
    expenseId: "00000000-0000-4000-8000-000000000302",
    groupId: SAMPLE_GROUP_HOME_ID,
    paidById: SAMPLE_USER_MAYA_ID,
    category: EXPENSE_CATEGORY.HOUSING_UTILITIES,
    dayOfMonth: 8,
    cycleOffset: 0,
    description: "Electric & fiber internet bill",
    splitMethod: SPLIT_METHOD.PERCENTAGE,
    isLocked: true,
    currency: "USD",
    amountCents: 21500,
  },
  {
    expenseId: "00000000-0000-4000-8000-000000000303",
    groupId: SAMPLE_GROUP_HOME_ID,
    paidById: SAMPLE_USER_JORDAN_ID,
    category: EXPENSE_CATEGORY.DINING_SOCIAL,
    dayOfMonth: 12,
    cycleOffset: 0,
    description: "Friday ramen night",
    splitMethod: SPLIT_METHOD.EXACT,
    isLocked: false,
    currency: "USD",
    amountCents: 9420,
  },
  {
    expenseId: "00000000-0000-4000-8000-000000000304",
    groupId: SAMPLE_GROUP_TRIP_ID,
    paidById: SAMPLE_USER_ALEX_ID,
    category: EXPENSE_CATEGORY.TRAVEL_FUEL,
    dayOfMonth: 15,
    cycleOffset: 1,
    description: "Airport rail passes",
    splitMethod: SPLIT_METHOD.EQUAL,
    isLocked: true,
    currency: "EUR",
    amountCents: 12600,
  },
  {
    expenseId: "00000000-0000-4000-8000-000000000305",
    groupId: SAMPLE_GROUP_TRIP_ID,
    paidById: SAMPLE_USER_MAYA_ID,
    category: EXPENSE_CATEGORY.DINING_SOCIAL,
    dayOfMonth: 18,
    cycleOffset: 1,
    description: "Tapas dinner by the river",
    splitMethod: SPLIT_METHOD.SHARES,
    isLocked: false,
    currency: "EUR",
    amountCents: 17250,
  },
  {
    expenseId: "00000000-0000-4000-8000-000000000306",
    groupId: SAMPLE_GROUP_HOME_ID,
    paidById: SAMPLE_USER_ALEX_ID,
    category: EXPENSE_CATEGORY.GROCERIES,
    dayOfMonth: 21,
    cycleOffset: 2,
    description: "Farmers market produce",
    splitMethod: SPLIT_METHOD.EQUAL,
    isLocked: false,
    currency: "USD",
    amountCents: 7840,
  },
];

export function generateSampleReportPreview(
  spec: ReportSpec,
  anchorCycleSlug: string,
): ReportExecutionDataResource {
  const cycles = resolveTimeWindowCycles(anchorCycleSlug, spec.timeWindow);
  const columns = deriveReportColumns(spec);
  const filters = deriveReportFilters(spec);

  const reversedCycles = [...cycles].reverse();
  const requestedPaidBy = spec.filters.paidByIds ?? [];
  const sampleUserIds = new Set<string>([
    SAMPLE_USER_ALEX_ID,
    SAMPLE_USER_MAYA_ID,
    SAMPLE_USER_JORDAN_ID,
  ]);
  const hasExternalPaidBy =
    requestedPaidBy.length > 0 &&
    requestedPaidBy.every((id) => !sampleUserIds.has(id));
  const specFilters = spec.filters;
  const searchLower = specFilters.search?.trim().toLowerCase() ?? "";

  const expenses: SampleExpenseRecord[] = SAMPLE_FIXTURES.map(
    (fixture, index): SampleExpenseRecord => {
      const cycleSlug =
        reversedCycles[fixture.cycleOffset % reversedCycles.length] ??
        reversedCycles[0];
      const day = String(fixture.dayOfMonth).padStart(2, "0");
      return {
        expenseId: fixture.expenseId,
        groupId: fixture.groupId,
        paidById: hasExternalPaidBy
          ? requestedPaidBy[index % requestedPaidBy.length]
          : fixture.paidById,
        category: fixture.category,
        cycleSlug,
        expenseDate: `${cycleSlug}-${day}`,
        description: fixture.description,
        splitMethod: fixture.splitMethod,
        isLocked: fixture.isLocked,
        currency: fixture.currency,
        amountCents: fixture.amountCents,
      };
    },
  ).filter((item) => {
    if (
      specFilters.categories?.length &&
      !specFilters.categories.includes(item.category)
    )
      return false;
    if (
      specFilters.paidByIds?.length &&
      !specFilters.paidByIds.includes(item.paidById)
    )
      return false;
    if (
      specFilters.splitMethods?.length &&
      !specFilters.splitMethods.includes(item.splitMethod)
    )
      return false;
    if (
      typeof specFilters.isLocked === "boolean" &&
      item.isLocked !== specFilters.isLocked
    )
      return false;
    if (
      searchLower.length > 0 &&
      !item.description.toLowerCase().includes(searchLower)
    )
      return false;
    return true;
  });

  let rows: ReportExecutionDataResource["rows"];
  if (spec.groupBy.length === 0) {
    rows = expenses.map(
      (item): ReportExecutionDataResource["rows"][number] => ({
        rowKey: item.expenseId,
        ...item,
      }),
    );
  } else {
    const buckets = new Map<
      string,
      {
        sample: SampleExpenseRecord;
        sumAmountCents: number;
        count: number;
        lockedCount: number;
        maxExpenseDate: string;
      }
    >();
    for (const item of expenses) {
      const dimParts = spec.groupBy.map((dim) => {
        if (dim === REPORT_GROUP_BY.GROUP_ID) return item.groupId;
        if (dim === REPORT_GROUP_BY.PAID_BY) return item.paidById;
        if (dim === REPORT_GROUP_BY.CATEGORY) return item.category;
        if (dim === REPORT_GROUP_BY.CYCLE_SLUG) return item.cycleSlug;
        if (dim === REPORT_GROUP_BY.SPLIT_METHOD) return item.splitMethod;
        return item.isLocked ? "true" : "false";
      });
      const key = [...dimParts, item.currency].join("|");
      const existing = buckets.get(key);
      if (!existing) {
        buckets.set(key, {
          sample: item,
          sumAmountCents: item.amountCents,
          count: 1,
          lockedCount: item.isLocked ? 1 : 0,
          maxExpenseDate: item.expenseDate,
        });
      } else {
        existing.sumAmountCents += item.amountCents;
        existing.count += 1;
        existing.lockedCount += item.isLocked ? 1 : 0;
        if (item.expenseDate > existing.maxExpenseDate)
          existing.maxExpenseDate = item.expenseDate;
      }
    }

    rows = [...buckets.entries()].map(
      ([rowKey, bucket]): ReportExecutionDataResource["rows"][number] => {
        const row: ReportExecutionDataResource["rows"][number] = {
          rowKey,
          currency: bucket.sample.currency,
          sumAmountCents: bucket.sumAmountCents,
          count: bucket.count,
          avgAmountCents: Math.round(bucket.sumAmountCents / bucket.count),
          maxExpenseDate: bucket.maxExpenseDate,
        };
        for (const dim of spec.groupBy) {
          if (dim === REPORT_GROUP_BY.GROUP_ID)
            row.groupId = bucket.sample.groupId;
          if (dim === REPORT_GROUP_BY.PAID_BY)
            row.paidById = bucket.sample.paidById;
          if (dim === REPORT_GROUP_BY.CATEGORY)
            row.category = bucket.sample.category;
          if (dim === REPORT_GROUP_BY.CYCLE_SLUG)
            row.cycleSlug = bucket.sample.cycleSlug;
          if (dim === REPORT_GROUP_BY.SPLIT_METHOD)
            row.splitMethod = bucket.sample.splitMethod;
          if (dim === REPORT_GROUP_BY.IS_LOCKED)
            row.isLocked = bucket.sample.isLocked;
        }
        if (!spec.groupBy.includes(REPORT_GROUP_BY.IS_LOCKED)) {
          row.lockState =
            bucket.lockedCount === 0
              ? REPORT_LOCK_AGGREGATE_STATE.OPEN
              : bucket.lockedCount === bucket.count
                ? REPORT_LOCK_AGGREGATE_STATE.ALL_LOCKED
                : REPORT_LOCK_AGGREGATE_STATE.PARTIAL;
        }
        return row;
      },
    );
  }

  const dir = spec.sort.direction === REPORT_SORT_DIRECTION.ASC ? 1 : -1;
  const field = spec.sort.field;
  rows.sort((left, right) => {
    if (
      field === REPORT_SORT_FIELD.AMOUNT_CENTS ||
      field === REPORT_SORT_FIELD.SUM_AMOUNT ||
      field === REPORT_SORT_FIELD.AVG_AMOUNT
    ) {
      const currencyCmp = (left.currency ?? "").localeCompare(
        right.currency ?? "",
      );
      if (currencyCmp !== 0) return currencyCmp;
      const leftVal =
        field === REPORT_SORT_FIELD.AMOUNT_CENTS
          ? (left.amountCents ?? 0)
          : field === REPORT_SORT_FIELD.SUM_AMOUNT
            ? (left.sumAmountCents ?? 0)
            : (left.avgAmountCents ?? 0);
      const rightVal =
        field === REPORT_SORT_FIELD.AMOUNT_CENTS
          ? (right.amountCents ?? 0)
          : field === REPORT_SORT_FIELD.SUM_AMOUNT
            ? (right.sumAmountCents ?? 0)
            : (right.avgAmountCents ?? 0);
      return (
        (leftVal - rightVal) * dir || left.rowKey.localeCompare(right.rowKey)
      );
    }
    if (field === REPORT_SORT_FIELD.COUNT) {
      return (
        ((left.count ?? 0) - (right.count ?? 0)) * dir ||
        left.rowKey.localeCompare(right.rowKey)
      );
    }
    const leftText =
      field === REPORT_SORT_FIELD.EXPENSE_DATE
        ? (left.expenseDate ?? "")
        : field === REPORT_SORT_FIELD.MAX_EXPENSE_DATE
          ? (left.maxExpenseDate ?? "")
          : field === REPORT_SORT_FIELD.CATEGORY
            ? (left.category ?? "")
            : field === REPORT_SORT_FIELD.DESCRIPTION
              ? (left.description ?? "")
              : field === REPORT_SORT_FIELD.CYCLE_SLUG
                ? (left.cycleSlug ?? "")
                : field === REPORT_SORT_FIELD.SPLIT_METHOD
                  ? (left.splitMethod ?? "")
                  : field === REPORT_SORT_FIELD.CURRENCY
                    ? (left.currency ?? "")
                    : field === REPORT_SORT_FIELD.IS_LOCKED
                      ? left.isLocked
                        ? "1"
                        : "0"
                      : left.rowKey;
    const rightText =
      field === REPORT_SORT_FIELD.EXPENSE_DATE
        ? (right.expenseDate ?? "")
        : field === REPORT_SORT_FIELD.MAX_EXPENSE_DATE
          ? (right.maxExpenseDate ?? "")
          : field === REPORT_SORT_FIELD.CATEGORY
            ? (right.category ?? "")
            : field === REPORT_SORT_FIELD.DESCRIPTION
              ? (right.description ?? "")
              : field === REPORT_SORT_FIELD.CYCLE_SLUG
                ? (right.cycleSlug ?? "")
                : field === REPORT_SORT_FIELD.SPLIT_METHOD
                  ? (right.splitMethod ?? "")
                  : field === REPORT_SORT_FIELD.CURRENCY
                    ? (right.currency ?? "")
                    : field === REPORT_SORT_FIELD.IS_LOCKED
                      ? right.isLocked
                        ? "1"
                        : "0"
                      : right.rowKey;
    return (
      leftText.localeCompare(rightText) * dir ||
      left.rowKey.localeCompare(right.rowKey)
    );
  });

  const requestedKpis = spec.kpis.slice(
    0,
    REPORT_TEMPLATE_LIMITS.MAX_KPI_CARDS,
  );
  const totalsByCurrency = new Map<
    string,
    { amountCents: number; count: number }
  >();
  const spenderByCurrency = new Map<
    string,
    Map<string, { amountCents: number; count: number }>
  >();
  for (const item of expenses) {
    const curr = totalsByCurrency.get(item.currency) ?? {
      amountCents: 0,
      count: 0,
    };
    curr.amountCents += item.amountCents;
    curr.count += 1;
    totalsByCurrency.set(item.currency, curr);

    const byUser = spenderByCurrency.get(item.currency) ?? new Map();
    const userCurr = byUser.get(item.paidById) ?? { amountCents: 0, count: 0 };
    userCurr.amountCents += item.amountCents;
    userCurr.count += 1;
    byUser.set(item.paidById, userCurr);
    spenderByCurrency.set(item.currency, byUser);
  }

  const sortedCurrencies = [...totalsByCurrency.keys()].sort((a, b) =>
    a.localeCompare(b),
  );
  const summary: ReportExecutionDataResource["summary"] = [];
  for (const kpiKey of requestedKpis) {
    if (kpiKey === REPORT_KPI_KEY.TOTAL_SPEND) {
      for (const currency of sortedCurrencies) {
        const entry = totalsByCurrency.get(currency);
        if (!entry) continue;
        summary[summary.length] = {
          kpiKey: REPORT_KPI_KEY.TOTAL_SPEND,
          label: REPORT_KPI_LABEL.TOTAL_SPEND,
          currency,
          amountCents: entry.amountCents,
          count: entry.count,
        };
      }
    } else if (kpiKey === REPORT_KPI_KEY.TOP_SPENDER) {
      for (const currency of sortedCurrencies) {
        const byUser = spenderByCurrency.get(currency);
        if (!byUser) continue;
        let topUserId: string | undefined;
        let topAmount = -1;
        let topCount = 0;
        for (const [userId, stats] of byUser.entries()) {
          if (
            stats.amountCents > topAmount ||
            (stats.amountCents === topAmount &&
              topUserId !== undefined &&
              userId.localeCompare(topUserId) < 0)
          ) {
            topUserId = userId;
            topAmount = stats.amountCents;
            topCount = stats.count;
          }
        }
        if (topUserId !== undefined) {
          summary.push({
            kpiKey: REPORT_KPI_KEY.TOP_SPENDER,
            label: REPORT_KPI_LABEL.TOP_SPENDER,
            currency,
            amountCents: topAmount,
            count: topCount,
            entityId: topUserId,
            entityType: REPORT_ENTITY_TYPE.USER,
            otherCurrencyCount: Math.max(0, sortedCurrencies.length - 1),
          });
        }
      }
    } else if (kpiKey === REPORT_KPI_KEY.LOCK_COVERAGE) {
      const lockedCount = expenses.filter((e) => e.isLocked).length;
      summary.push({
        kpiKey: REPORT_KPI_KEY.LOCK_COVERAGE,
        label: REPORT_KPI_LABEL.LOCK_COVERAGE,
        count: lockedCount,
        totalCount: expenses.length,
        percentage:
          expenses.length === 0
            ? 0
            : Math.round((lockedCount / expenses.length) * 100),
      });
    }
  }

  const referencedIds = new Set<string>();
  for (const row of rows) {
    if (row.groupId) referencedIds.add(row.groupId);
    if (row.paidById) referencedIds.add(row.paidById);
  }
  for (const kpi of summary) {
    if (kpi.entityId) referencedIds.add(kpi.entityId);
  }
  for (const paidById of requestedPaidBy) {
    if (paidById) referencedIds.add(paidById);
  }
  const knownById = new Map<
    string,
    ReportExecutionDataResource["entities"][number]
  >(SAMPLE_ENTITIES.map((entity) => [entity.id, entity]));
  const entities: ReportExecutionDataResource["entities"] = [...referencedIds]
    .sort((a, b) => a.localeCompare(b))
    .map(
      (id): ReportExecutionDataResource["entities"][number] =>
        knownById.get(id) ?? {
          entityType: REPORT_ENTITY_TYPE.USER,
          id,
          label: "Sample Member",
          secondaryLabel: null,
          avatarUrl: null,
        },
    );

  return { dataset: spec.dataset, columns, rows, filters, summary, entities };
}
