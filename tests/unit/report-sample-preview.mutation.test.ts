import { describe, expect, it } from "vitest";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import type { ReportSpec } from "@/lib/transform/report-dataset-registry";
import {
  EXPENSE_CATEGORY,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_KPI_LABEL,
  REPORT_LOCK_AGGREGATE_STATE,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
} from "@/types";

const SAMPLE_GROUP_HOME_ID = "00000000-0000-4000-8000-000000000101";
const SAMPLE_GROUP_TRIP_ID = "00000000-0000-4000-8000-000000000102";
const SAMPLE_USER_ALEX_ID = "00000000-0000-4000-8000-000000000201";
const EXTERNAL_USER_A = "00000000-0000-4000-8000-000000000901";
const EXTERNAL_USER_B = "00000000-0000-4000-8000-000000000902";

function makeSpec(overrides: Partial<ReportSpec> = {}): ReportSpec {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
    groupBy: [],
    metrics: [
      REPORT_METRIC.SUM_AMOUNT,
      REPORT_METRIC.COUNT,
      REPORT_METRIC.AVG_AMOUNT,
      REPORT_METRIC.MAX_EXPENSE_DATE,
    ],
    filters: {},
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    kpis: [
      REPORT_KPI_KEY.TOTAL_SPEND,
      REPORT_KPI_KEY.TOP_SPENDER,
      REPORT_KPI_KEY.LOCK_COVERAGE,
    ],
    ...overrides,
  };
}

describe("generateSampleReportPreview (mutation)", () => {
  it("applies category, paidByIds (known, mixed, & external), splitMethods, isLocked, and search filters", () => {
    const byCat = generateSampleReportPreview(
      makeSpec({ filters: { categories: [EXPENSE_CATEGORY.GROCERIES] } }),
      "2026-04",
    );
    expect(byCat.rows).toHaveLength(2);
    expect(
      byCat.rows.every((r) => r.category === EXPENSE_CATEGORY.GROCERIES),
    ).toBe(true);

    const byKnownAndExternal = generateSampleReportPreview(
      makeSpec({
        filters: { paidByIds: [SAMPLE_USER_ALEX_ID, EXTERNAL_USER_A] },
      }),
      "2026-04",
    );
    expect(byKnownAndExternal.rows).toHaveLength(3);
    expect(
      byKnownAndExternal.rows.every((r) => r.paidById === SAMPLE_USER_ALEX_ID),
    ).toBe(true);

    const byExternalPayers = generateSampleReportPreview(
      makeSpec({ filters: { paidByIds: [EXTERNAL_USER_A, EXTERNAL_USER_B] } }),
      "2026-04",
    );
    expect(byExternalPayers.rows).toHaveLength(6);
    expect(
      byExternalPayers.entities.find((e) => e.id === EXTERNAL_USER_A),
    ).toEqual({
      entityType: REPORT_ENTITY_TYPE.USER,
      id: EXTERNAL_USER_A,
      label: "Sample Member",
      secondaryLabel: null,
      avatarUrl: null,
    });

    const bySplit = generateSampleReportPreview(
      makeSpec({ filters: { splitMethods: [SPLIT_METHOD.SHARES] } }),
      "2026-04",
    );
    expect(bySplit.rows).toHaveLength(1);
    expect(bySplit.rows[0]?.splitMethod).toBe(SPLIT_METHOD.SHARES);

    const byLocked = generateSampleReportPreview(
      makeSpec({ filters: { isLocked: false } }),
      "2026-04",
    );
    expect(byLocked.rows).toHaveLength(3);
    expect(byLocked.rows.every((r) => r.isLocked === false)).toBe(true);

    const bySearch = generateSampleReportPreview(
      makeSpec({ filters: { search: "  RAMEN  " } }),
      "2026-04",
    );
    expect(bySearch.rows).toHaveLength(1);
    expect(bySearch.rows[0]?.description).toContain("ramen");

    const noMatches = generateSampleReportPreview(
      makeSpec({
        filters: {
          search: "no-such-expense",
          paidByIds: [EXTERNAL_USER_A, ""],
        },
      }),
      "2026-04",
    );
    expect(noMatches.rows).toEqual([]);
    expect(noMatches.entities).toEqual([
      {
        entityType: REPORT_ENTITY_TYPE.USER,
        id: EXTERNAL_USER_A,
        label: "Sample Member",
        secondaryLabel: null,
        avatarUrl: null,
      },
    ]);
    expect(noMatches.summary).toEqual([
      {
        kpiKey: REPORT_KPI_KEY.LOCK_COVERAGE,
        label: REPORT_KPI_LABEL.LOCK_COVERAGE,
        count: 0,
        totalCount: 0,
        percentage: 0,
      },
    ]);
  });

  it("groups individually across every groupBy dimension with exact rowKeys, fields, and lockStates", () => {
    const byGroup = generateSampleReportPreview(
      makeSpec({ groupBy: [REPORT_GROUP_BY.GROUP_ID] }),
      "2026-04",
    );
    const homeRow = byGroup.rows.find(
      (r) => r.groupId === SAMPLE_GROUP_HOME_ID,
    );
    const tripRow = byGroup.rows.find(
      (r) => r.groupId === SAMPLE_GROUP_TRIP_ID,
    );
    expect(homeRow?.rowKey).toBe(`${SAMPLE_GROUP_HOME_ID}|USD`);
    expect(homeRow?.lockState).toBe(REPORT_LOCK_AGGREGATE_STATE.PARTIAL);
    expect(homeRow?.paidById).toBeUndefined();
    expect(homeRow?.category).toBeUndefined();
    expect(homeRow?.cycleSlug).toBeUndefined();
    expect(homeRow?.splitMethod).toBeUndefined();
    expect(homeRow?.isLocked).toBeUndefined();
    expect(tripRow?.rowKey).toBe(`${SAMPLE_GROUP_TRIP_ID}|EUR`);
    expect(tripRow?.lockState).toBe(REPORT_LOCK_AGGREGATE_STATE.PARTIAL);

    const byPayer = generateSampleReportPreview(
      makeSpec({ groupBy: [REPORT_GROUP_BY.PAID_BY] }),
      "2026-04",
    );
    const alexUsd = byPayer.rows.find(
      (r) => r.paidById === SAMPLE_USER_ALEX_ID && r.currency === "USD",
    );
    expect(alexUsd?.rowKey).toBe(`${SAMPLE_USER_ALEX_ID}|USD`);
    expect(alexUsd?.groupId).toBeUndefined();

    const byCycle = generateSampleReportPreview(
      makeSpec({ groupBy: [REPORT_GROUP_BY.CYCLE_SLUG] }),
      "2026-04",
    );
    expect(byCycle.rows.map((r) => r.rowKey).sort()).toEqual([
      "2026-02|USD",
      "2026-03|EUR",
      "2026-04|USD",
    ]);
    expect(byCycle.rows.map((r) => r.cycleSlug).sort()).toEqual([
      "2026-02",
      "2026-03",
      "2026-04",
    ]);
    expect(byCycle.rows.every((r) => r.splitMethod === undefined)).toBe(true);

    const bySplit = generateSampleReportPreview(
      makeSpec({ groupBy: [REPORT_GROUP_BY.SPLIT_METHOD] }),
      "2026-04",
    );
    expect(bySplit.rows.map((r) => r.rowKey).sort()).toEqual([
      "EQUAL|EUR",
      "EQUAL|USD",
      "EXACT|USD",
      "PERCENTAGE|USD",
      "SHARES|EUR",
    ]);
    expect(bySplit.rows.every((r) => typeof r.splitMethod === "string")).toBe(
      true,
    );
    expect(bySplit.rows.every((r) => r.cycleSlug === undefined)).toBe(true);

    const byLocked = generateSampleReportPreview(
      makeSpec({ groupBy: [REPORT_GROUP_BY.IS_LOCKED] }),
      "2026-04",
    );
    expect(byLocked.rows.map((r) => r.rowKey).sort()).toEqual([
      "false|EUR",
      "false|USD",
      "true|EUR",
      "true|USD",
    ]);
    expect(byLocked.rows.every((r) => r.lockState === undefined)).toBe(true);
    expect(byLocked.rows.every((r) => typeof r.isLocked === "boolean")).toBe(
      true,
    );

    const byCategory = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        kpis: [REPORT_KPI_KEY.TOP_SPENDER],
      }),
      "2026-04",
    );
    expect(
      byCategory.entities.some(
        (e) =>
          e.entityType === REPORT_ENTITY_TYPE.USER &&
          e.id === SAMPLE_USER_ALEX_ID,
      ),
    ).toBe(true);
    expect(
      byCategory.entities.every(
        (e) => e.entityType === REPORT_ENTITY_TYPE.USER,
      ),
    ).toBe(true);
    const groceries = byCategory.rows.find(
      (r) => r.category === EXPENSE_CATEGORY.GROCERIES,
    );
    expect(groceries?.count).toBe(2);
    expect(groceries?.sumAmountCents).toBe(14850 + 7840);
    expect(groceries?.avgAmountCents).toBe(Math.round((14850 + 7840) / 2));
    expect(groceries?.lockState).toBe(REPORT_LOCK_AGGREGATE_STATE.PARTIAL);
    expect(groceries?.maxExpenseDate).toBe("2026-04-04");
    const housing = byCategory.rows.find(
      (r) => r.category === EXPENSE_CATEGORY.HOUSING_UTILITIES,
    );
    expect(housing?.lockState).toBe(REPORT_LOCK_AGGREGATE_STATE.ALL_LOCKED);
    const diningUsd = byCategory.rows.find(
      (r) =>
        r.category === EXPENSE_CATEGORY.DINING_SOCIAL && r.currency === "USD",
    );
    expect(diningUsd?.lockState).toBe(REPORT_LOCK_AGGREGATE_STATE.OPEN);
  });

  it("sorts deterministically across numeric, text, and fallback sort fields in ASC and DESC directions", () => {
    const amountAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.AMOUNT_CENTS,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(amountAsc.rows.map((r) => r.amountCents)).toEqual([
      12600, 17250, 7840, 9420, 14850, 21500,
    ]);

    const sumDesc = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.SUM_AMOUNT,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-04",
    );
    expect(sumDesc.rows.map((r) => r.sumAmountCents)).toEqual([
      17250, 12600, 22690, 21500, 9420,
    ]);

    const sumAsc = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.SUM_AMOUNT,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(sumAsc.rows.map((r) => r.sumAmountCents)).toEqual([
      12600, 17250, 9420, 21500, 22690,
    ]);

    const avgAsc = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.AVG_AMOUNT,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(avgAsc.rows.map((r) => r.avgAmountCents)).toEqual([
      12600, 17250, 9420, 11345, 21500,
    ]);

    const avgDesc = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.AVG_AMOUNT,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-04",
    );
    expect(avgDesc.rows.map((r) => r.avgAmountCents)).toEqual([
      17250, 12600, 21500, 11345, 9420,
    ]);

    const countAsc = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.COUNT,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(countAsc.rows.map((r) => r.rowKey)).toEqual([
      `${EXPENSE_CATEGORY.DINING_SOCIAL}|EUR`,
      `${EXPENSE_CATEGORY.DINING_SOCIAL}|USD`,
      `${EXPENSE_CATEGORY.HOUSING_UTILITIES}|USD`,
      `${EXPENSE_CATEGORY.TRAVEL_FUEL}|EUR`,
      `${EXPENSE_CATEGORY.GROCERIES}|USD`,
    ]);

    const countDesc = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.COUNT,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-04",
    );
    expect(countDesc.rows[0]?.count).toBe(2);
    expect(countDesc.rows[0]?.category).toBe(EXPENSE_CATEGORY.GROCERIES);

    const dateAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.EXPENSE_DATE,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(dateAsc.rows[0]?.expenseDate).toBe("2026-02-21");
    expect(dateAsc.rows[5]?.expenseDate).toBe("2026-04-12");

    const maxDateAsc = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.MAX_EXPENSE_DATE,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(maxDateAsc.rows[0]?.maxExpenseDate).toBe("2026-03-15");
    expect(maxDateAsc.rows[4]?.maxExpenseDate).toBe("2026-04-12");

    const catAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.CATEGORY,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(catAsc.rows[0]?.category).toBe(EXPENSE_CATEGORY.DINING_SOCIAL);
    expect(catAsc.rows[5]?.category).toBe(EXPENSE_CATEGORY.TRAVEL_FUEL);

    const descAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.DESCRIPTION,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(descAsc.rows[0]?.description).toBe("Airport rail passes");
    expect(descAsc.rows[5]?.description).toBe("Trader Joe's weekly market run");

    const cycleAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.CYCLE_SLUG,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(cycleAsc.rows[0]?.cycleSlug).toBe("2026-02");
    expect(cycleAsc.rows[5]?.cycleSlug).toBe("2026-04");

    const cycleDesc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.CYCLE_SLUG,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-04",
    );
    expect(cycleDesc.rows[0]?.cycleSlug).toBe("2026-04");
    expect(cycleDesc.rows[5]?.cycleSlug).toBe("2026-02");

    const splitAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.SPLIT_METHOD,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(splitAsc.rows[0]?.splitMethod).toBe(SPLIT_METHOD.EQUAL);
    expect(splitAsc.rows[5]?.splitMethod).toBe(SPLIT_METHOD.SHARES);

    const currAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.CURRENCY,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(currAsc.rows[0]?.currency).toBe("EUR");
    expect(currAsc.rows[5]?.currency).toBe("USD");

    const currDesc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.CURRENCY,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-04",
    );
    expect(currDesc.rows[0]?.currency).toBe("USD");
    expect(currDesc.rows[5]?.currency).toBe("EUR");

    const lockedAsc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.IS_LOCKED,
          direction: REPORT_SORT_DIRECTION.ASC,
        },
      }),
      "2026-04",
    );
    expect(lockedAsc.rows[0]?.isLocked).toBe(false);
    expect(lockedAsc.rows[5]?.isLocked).toBe(true);

    const lockedDesc = generateSampleReportPreview(
      makeSpec({
        sort: {
          field: REPORT_SORT_FIELD.IS_LOCKED,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-04",
    );
    expect(lockedDesc.rows[0]?.isLocked).toBe(true);
    expect(lockedDesc.rows[5]?.isLocked).toBe(false);

    const fallbackSort = generateSampleReportPreview(
      makeSpec({
        groupBy: [REPORT_GROUP_BY.GROUP_ID],
        sort: {
          field: "UNKNOWN_FIELD" as unknown as ReportSpec["sort"]["field"],
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-04",
    );
    expect(fallbackSort.rows.map((r) => r.groupId)).toEqual([
      SAMPLE_GROUP_TRIP_ID,
      SAMPLE_GROUP_HOME_ID,
    ]);
  });

  it("computes TOTAL_SPEND, TOP_SPENDER with otherCurrencyCount, LOCK_COVERAGE, caps KPIs, and returns sample entities", () => {
    const cappedKpis = generateSampleReportPreview(
      makeSpec({
        kpis: [
          REPORT_KPI_KEY.LOCK_COVERAGE,
          REPORT_KPI_KEY.LOCK_COVERAGE,
          REPORT_KPI_KEY.LOCK_COVERAGE,
          REPORT_KPI_KEY.LOCK_COVERAGE,
          REPORT_KPI_KEY.TOTAL_SPEND,
        ],
      }),
      "2026-04",
    );
    expect(
      cappedKpis.summary.some((s) => s.kpiKey === REPORT_KPI_KEY.TOTAL_SPEND),
    ).toBe(false);

    const res = generateSampleReportPreview(makeSpec(), "2026-04");
    const totalEur = res.summary.find(
      (s) => s.kpiKey === REPORT_KPI_KEY.TOTAL_SPEND && s.currency === "EUR",
    );
    const totalUsd = res.summary.find(
      (s) => s.kpiKey === REPORT_KPI_KEY.TOTAL_SPEND && s.currency === "USD",
    );
    expect(totalEur).toEqual({
      kpiKey: REPORT_KPI_KEY.TOTAL_SPEND,
      label: REPORT_KPI_LABEL.TOTAL_SPEND,
      currency: "EUR",
      amountCents: 12600 + 17250,
      count: 2,
    });
    expect(totalUsd).toEqual({
      kpiKey: REPORT_KPI_KEY.TOTAL_SPEND,
      label: REPORT_KPI_LABEL.TOTAL_SPEND,
      currency: "USD",
      amountCents: 14850 + 21500 + 9420 + 7840,
      count: 4,
    });

    const topUsd = res.summary.find(
      (s) => s.kpiKey === REPORT_KPI_KEY.TOP_SPENDER && s.currency === "USD",
    );
    expect(topUsd).toEqual({
      kpiKey: REPORT_KPI_KEY.TOP_SPENDER,
      label: REPORT_KPI_LABEL.TOP_SPENDER,
      currency: "USD",
      amountCents: 14850 + 7840,
      count: 2,
      entityId: SAMPLE_USER_ALEX_ID,
      entityType: REPORT_ENTITY_TYPE.USER,
      otherCurrencyCount: 1,
    });

    const lockCov = res.summary.find(
      (s) => s.kpiKey === REPORT_KPI_KEY.LOCK_COVERAGE,
    );
    expect(lockCov).toEqual({
      kpiKey: REPORT_KPI_KEY.LOCK_COVERAGE,
      label: REPORT_KPI_LABEL.LOCK_COVERAGE,
      count: 3,
      totalCount: 6,
      percentage: 50,
    });

    expect(res.entities).toEqual([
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
        id: "00000000-0000-4000-8000-000000000202",
        label: "Maya Chen",
        secondaryLabel: "maya@example.com",
        avatarUrl: null,
      },
      {
        entityType: REPORT_ENTITY_TYPE.USER,
        id: "00000000-0000-4000-8000-000000000203",
        label: "Jordan Lee",
        secondaryLabel: "jordan@example.com",
        avatarUrl: null,
      },
    ]);
  });
});
