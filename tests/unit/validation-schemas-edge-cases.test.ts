import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import {
  archiveGroupSchema,
  createExpenseAdjustmentSchema,
  createExpenseSchema,
  createGroupSchema,
  createReportTemplateSchema,
  createSettlementHandleSchema,
  createSettlementSchema,
  currencyCodeSchema,
  expenseTargetSchema,
  fxRateQuerySchema,
  groupIdSchema,
  isValidIsoDate,
  isoDateSchema,
  listExpenseAdjustmentsSchema,
  listExpensesSchema,
  listGroupsSchema,
  listReportTemplatesSchema,
  listSettlementsSchema,
  reportSpecSchema,
  reportTemplateIdSchema,
  safeIntegerCentsSchema,
  safeNonNegativeCentsSchema,
  safeNonZeroCentsSchema,
  safePositiveCentsSchema,
  settlementActionSchema,
  settlementHandleIdSchema,
  updateExpenseSchema,
  updateGroupSchema,
  updateReportTemplateSchema,
  updateSettlementHandleSchema,
} from "@/lib/validation-schemas";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  PAYMENT_RAIL,
  REPORT_DATASET,
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  SPLIT_MODE,
} from "@/types";
import { isValidCycleSlug } from "@/utils/cycles";
import { isValidCurrencyCode } from "@/utils/money";

const VALID_UUID_1 = "11111111-1111-4111-8111-111111111111";
const VALID_UUID_2 = "22222222-2222-4222-8222-222222222222";
const VALID_UUID_3 = "33333333-3333-4333-8333-333333333333";

function expectValidationFailure<T>(schema: z.ZodType<T>, input: unknown): ValidationError {
  try {
    parseInput(schema, input);
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationError);
    const validationErr = err as ValidationError;
    expect(validationErr.code).toBe("VALIDATION_ERROR");
    expect(validationErr.details).toBeDefined();
    return validationErr;
  }
  throw new Error(`Expected ValidationError for input: ${JSON.stringify(input)}`);
}

describe("parseInput", () => {
  it("returns parsed data on valid input and throws ValidationError with flattened details on invalid input", () => {
    const schema = z.object({
      name: z.string().trim().min(1, "Name is required"),
    });

    expect(parseInput(schema, { name: "  Alice  " })).toEqual({ name: "Alice" });

    const err = expectValidationFailure(schema, { name: "   " });
    expect(err.message).toBe("Name is required");
  });
});

describe("core validation primitives", () => {
  describe("isValidIsoDate & isoDateSchema", () => {
    it("accepts valid calendar ISO dates including leap years and trims whitespace", () => {
      expect(isValidIsoDate("2026-12-15")).toBe(true);
      expect(isValidIsoDate("2024-02-29")).toBe(true);
      expect(isValidIsoDate("2000-02-29")).toBe(true);
      expect(parseInput(isoDateSchema, "  2026-12-15  ")).toBe("2026-12-15");
    });

    it.each([
      "",
      "   ",
      "2026-02-29",
      "2026-02-30",
      "2026-04-31",
      "2100-02-29",
      "2026-00-10",
      "2026-13-01",
      "2026-01-00",
      "2026-01-32",
      "2026-1-5",
      "2026/12/15",
      "15-12-2026",
      "2026-12-15T00:00:00Z",
      "not-a-date",
    ])("rejects invalid ISO date %j", (badDate) => {
      expect(isValidIsoDate(badDate)).toBe(false);
      expectValidationFailure(isoDateSchema, badDate);
    });
  });

  describe("currencyCodeSchema & isValidCurrencyCode", () => {
    it("normalizes valid 3-letter currency codes to uppercase", () => {
      expect(parseInput(currencyCodeSchema, "USD")).toBe("USD");
      expect(parseInput(currencyCodeSchema, "usd")).toBe("USD");
      expect(parseInput(currencyCodeSchema, "  idr  ")).toBe("IDR");
      expect(isValidCurrencyCode("USD")).toBe(true);
      expect(isValidCurrencyCode("IDR")).toBe(true);
    });

    it.each([
      "",
      "   ",
      "US",
      "USDA",
      "123",
      "$US",
      "US1",
      "U-D",
      "!@#",
      "€UR",
    ])("rejects invalid currency code %j", (badCode) => {
      expectValidationFailure(currencyCodeSchema, badCode);
      expect(isValidCurrencyCode(badCode)).toBe(false);
    });

    it("isValidCurrencyCode requires uppercase ASCII letters", () => {
      expect(isValidCurrencyCode("usd")).toBe(false);
      expect(isValidCurrencyCode(" USD ")).toBe(false);
    });
  });

  describe("safe cents schemas", () => {
    it("accepts safe integer boundaries according to sign rules", () => {
      expect(parseInput(safePositiveCentsSchema, 1)).toBe(1);
      expect(parseInput(safePositiveCentsSchema, Number.MAX_SAFE_INTEGER)).toBe(
        Number.MAX_SAFE_INTEGER,
      );

      expect(parseInput(safeNonNegativeCentsSchema, 0)).toBe(0);
      expect(parseInput(safeNonNegativeCentsSchema, Number.MAX_SAFE_INTEGER)).toBe(
        Number.MAX_SAFE_INTEGER,
      );

      expect(parseInput(safeNonZeroCentsSchema, 1)).toBe(1);
      expect(parseInput(safeNonZeroCentsSchema, -1)).toBe(-1);
      expect(parseInput(safeNonZeroCentsSchema, Number.MIN_SAFE_INTEGER)).toBe(
        Number.MIN_SAFE_INTEGER,
      );

      expect(parseInput(safeIntegerCentsSchema, 0)).toBe(0);
      expect(parseInput(safeIntegerCentsSchema, -500)).toBe(-500);
    });

    it.each([
      0,
      -1,
      -100,
      1.5,
      0.01,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      Number.MIN_SAFE_INTEGER - 1,
      "100",
      null,
    ])("safePositiveCentsSchema rejects %j", (badAmount) => {
      expectValidationFailure(safePositiveCentsSchema, badAmount);
    });

    it.each([
      -1,
      -0.5,
      12.34,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ])("safeNonNegativeCentsSchema rejects %j", (badAmount) => {
      expectValidationFailure(safeNonNegativeCentsSchema, badAmount);
    });

    it.each([
      0,
      -0,
      1.25,
      -1.25,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      Number.MIN_SAFE_INTEGER - 1,
    ])("safeNonZeroCentsSchema rejects %j", (badAmount) => {
      expectValidationFailure(safeNonZeroCentsSchema, badAmount);
    });
  });

  describe("isValidCycleSlug", () => {
    it("accepts YYYY-MM cycle slugs and rejects out-of-range or malformed values", () => {
      expect(isValidCycleSlug("2026-01")).toBe(true);
      expect(isValidCycleSlug("2026-12")).toBe(true);
      expect(isValidCycleSlug("2026-00")).toBe(false);
      expect(isValidCycleSlug("2026-13")).toBe(false);
      expect(isValidCycleSlug("2026-1")).toBe(false);
      expect(isValidCycleSlug("26-12")).toBe(false);
      expect(isValidCycleSlug(" 2026-12 ")).toBe(false);
      expect(isValidCycleSlug("")).toBe(false);
      expect(isValidCycleSlug(null)).toBe(false);
      expect(isValidCycleSlug(undefined)).toBe(false);
    });
  });
});

describe("expenses validation schemas", () => {
  const validCreateInput = {
    groupId: VALID_UUID_1,
    paidBy: VALID_UUID_2,
    description: "  Weekly groceries  ",
    category: "  Groceries  ",
    amountCents: 4599,
    expenseDate: " 2026-12-15 ",
    splitMethod: SPLIT_METHOD.EQUAL,
    splitBreakdown: [
      { userId: VALID_UUID_2, shareCents: 2300, percentage: 50, shares: 1 },
      { userId: VALID_UUID_3, shareCents: 2299, percentage: 50, shares: 1 },
    ],
    receiptUrl: "receipts://user/group/receipt.jpg",
  };

  it("accepts valid createExpense payloads and trims string fields", () => {
    const parsed = parseInput(createExpenseSchema, validCreateInput);
    expect(parsed.description).toBe("Weekly groceries");
    expect(parsed.category).toBe("Groceries");
    expect(parsed.expenseDate).toBe("2026-12-15");
    expect(parsed.amountCents).toBe(4599);
  });

  it("accepts boundary lengths for description (500), category (80), and receiptUrl (2048)", () => {
    const parsed = parseInput(createExpenseSchema, {
      groupId: VALID_UUID_1,
      description: "a".repeat(500),
      category: "c".repeat(80),
      amountCents: 1,
      receiptUrl: "r".repeat(2048),
    });
    expect(parsed.description.length).toBe(500);
    expect(parsed.category.length).toBe(80);
    expect(parsed.receiptUrl?.length).toBe(2048);
  });

  it("rejects whitespace-only description and category on create and update", () => {
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      description: "   \t\n  ",
    });
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      category: "   ",
    });
    expectValidationFailure(updateExpenseSchema, {
      groupId: VALID_UUID_1,
      expenseId: VALID_UUID_2,
      description: "   ",
    });
    expectValidationFailure(updateExpenseSchema, {
      groupId: VALID_UUID_1,
      expenseId: VALID_UUID_2,
      category: "\t",
    });
  });

  it("rejects over-length description, category, receiptUrl, and list searchQuery", () => {
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      description: "a".repeat(501),
    });
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      category: "c".repeat(81),
    });
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      receiptUrl: "r".repeat(2049),
    });
    expectValidationFailure(listExpensesSchema, {
      searchQuery: "q".repeat(201),
    });
  });

  it("rejects invalid expenseDate values on create and update", () => {
    for (const badDate of ["", "   ", "2026-02-29", "2026-02-30", "2026-13-01", "yesterday"]) {
      expectValidationFailure(createExpenseSchema, {
        ...validCreateInput,
        expenseDate: badDate,
      });
      expectValidationFailure(updateExpenseSchema, {
        groupId: VALID_UUID_1,
        expenseId: VALID_UUID_2,
        expenseDate: badDate,
      });
    }
  });

  it("rejects non-positive, fractional, and unsafe-integer cents and invalid split percentages/shares", () => {
    for (const badAmount of [0, -100, 10.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expectValidationFailure(createExpenseSchema, {
        ...validCreateInput,
        amountCents: badAmount,
      });
    }

    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      splitBreakdown: [{ userId: VALID_UUID_2, shareCents: Number.MAX_SAFE_INTEGER + 1 }],
    });
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      splitBreakdown: [{ userId: VALID_UUID_2, shareCents: 100, percentage: -0.01 }],
    });
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      splitBreakdown: [{ userId: VALID_UUID_2, shareCents: 100, percentage: 100.01 }],
    });
    expectValidationFailure(createExpenseSchema, {
      ...validCreateInput,
      splitBreakdown: [{ userId: VALID_UUID_2, shareCents: 100, shares: -1 }],
    });
  });

  it("validates UUID targets on expenseTargetSchema", () => {
    expect(
      parseInput(expenseTargetSchema, { groupId: VALID_UUID_1, expenseId: VALID_UUID_2 }),
    ).toEqual({ groupId: VALID_UUID_1, expenseId: VALID_UUID_2 });
    expectValidationFailure(expenseTargetSchema, { groupId: "not-a-uuid", expenseId: VALID_UUID_2 });
  });
});

describe("expense adjustments validation schemas", () => {
  it("accepts positive and negative non-zero deltaCents and trims reason", () => {
    const credit = parseInput(createExpenseAdjustmentSchema, {
      groupId: VALID_UUID_1,
      expenseId: VALID_UUID_2,
      reason: "  Returned item credit  ",
      deltaCents: -1250,
    });
    expect(credit.reason).toBe("Returned item credit");
    expect(credit.deltaCents).toBe(-1250);

    const debit = parseInput(createExpenseAdjustmentSchema, {
      groupId: VALID_UUID_1,
      expenseId: VALID_UUID_2,
      reason: "Tip added",
      deltaCents: 350,
    });
    expect(debit.deltaCents).toBe(350);
  });

  it("rejects zero, fractional, and unsafe-integer deltaCents and whitespace/over-length reason", () => {
    for (const badDelta of [0, 1.5, -0.5, Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1]) {
      expectValidationFailure(createExpenseAdjustmentSchema, {
        groupId: VALID_UUID_1,
        expenseId: VALID_UUID_2,
        reason: "Valid reason",
        deltaCents: badDelta,
      });
    }

    expectValidationFailure(createExpenseAdjustmentSchema, {
      groupId: VALID_UUID_1,
      expenseId: VALID_UUID_2,
      reason: "   ",
      deltaCents: 100,
    });
    expectValidationFailure(createExpenseAdjustmentSchema, {
      groupId: VALID_UUID_1,
      expenseId: VALID_UUID_2,
      reason: "r".repeat(501),
      deltaCents: 100,
    });
    expectValidationFailure(listExpenseAdjustmentsSchema, { groupId: "bad-uuid" });
  });
});

describe("groups validation schemas", () => {
  const validGroupInput = {
    name: "  Bali Villa  ",
    category: GROUP_CATEGORY.HOME,
    groupType: GROUP_TYPE.RESIDENTIAL,
    baseCurrency: " idr ",
    splitMode: SPLIT_MODE.EQUAL,
    operationalBudgetCents: 0,
    billingCycleAnchorDay: 1,
  };

  it("accepts valid group creation and normalizes name and currency", () => {
    const parsed = parseInput(createGroupSchema, validGroupInput);
    expect(parsed.name).toBe("Bali Villa");
    expect(parsed.baseCurrency).toBe("IDR");
    expect(parsed.operationalBudgetCents).toBe(0);
  });

  it("rejects non-alphabetic or malformed baseCurrency on create and update", () => {
    for (const badCurrency of ["", "   ", "US", "USDX", "123", "$US", "U1D"]) {
      expectValidationFailure(createGroupSchema, {
        ...validGroupInput,
        baseCurrency: badCurrency,
      });
      expectValidationFailure(updateGroupSchema, {
        groupId: VALID_UUID_1,
        baseCurrency: badCurrency,
      });
    }
  });

  it("enforces name, budget, billingCycleAnchorDay, cycleResetDay, and archive day bounds", () => {
    expectValidationFailure(createGroupSchema, { ...validGroupInput, name: "   " });
    expectValidationFailure(createGroupSchema, { ...validGroupInput, name: "n".repeat(121) });
    expectValidationFailure(createGroupSchema, { ...validGroupInput, operationalBudgetCents: -1 });
    expectValidationFailure(createGroupSchema, {
      ...validGroupInput,
      operationalBudgetCents: Number.MAX_SAFE_INTEGER + 1,
    });
    expectValidationFailure(createGroupSchema, { ...validGroupInput, billingCycleAnchorDay: 0 });
    expectValidationFailure(createGroupSchema, { ...validGroupInput, billingCycleAnchorDay: 29 });
    expectValidationFailure(updateGroupSchema, { groupId: VALID_UUID_1, cycleResetDay: 0 });
    expectValidationFailure(updateGroupSchema, { groupId: VALID_UUID_1, cycleResetDay: 29 });
    expectValidationFailure(archiveGroupSchema, { groupId: VALID_UUID_1, tripAutoArchiveDays: 0 });
    expectValidationFailure(archiveGroupSchema, { groupId: VALID_UUID_1, tripAutoArchiveDays: 366 });
    expectValidationFailure(archiveGroupSchema, { groupId: VALID_UUID_1, snoozeLeasePromptDays: 0 });
    expectValidationFailure(archiveGroupSchema, { groupId: VALID_UUID_1, snoozeLeasePromptDays: 366 });
    expectValidationFailure(groupIdSchema, { groupId: "not-a-uuid" });

    expect(
      parseInput(listGroupsSchema, { status: GROUP_STATUS.ACTIVE, page: "2", pageSize: "20" }),
    ).toEqual({ status: GROUP_STATUS.ACTIVE, page: 2, pageSize: 20 });
  });
});

describe("settlements validation schemas", () => {
  it("accepts valid settlements and trims identifier whitespace", () => {
    const parsed = parseInput(createSettlementSchema, {
      groupId: `  ${VALID_UUID_1}  `,
      payerId: VALID_UUID_2,
      recipientId: VALID_UUID_3,
      amountCents: 2500,
      paymentRail: PAYMENT_RAIL.VENMO,
      settlementHandleId: null,
    });
    expect(parsed.groupId).toBe(VALID_UUID_1);
    expect(parsed.amountCents).toBe(2500);
    expect(parsed.settlementHandleId).toBeNull();
  });

  it("rejects whitespace-only or over-length IDs and invalid amounts", () => {
    expectValidationFailure(listSettlementsSchema, { groupId: "   " });
    expectValidationFailure(listSettlementsSchema, { groupId: "g".repeat(129) });
    expectValidationFailure(settlementActionSchema, { groupId: VALID_UUID_1, settlementId: "  " });
    expectValidationFailure(createSettlementSchema, {
      groupId: "   ",
      payerId: VALID_UUID_2,
      recipientId: VALID_UUID_3,
      amountCents: 100,
    });
    expectValidationFailure(createSettlementSchema, {
      groupId: VALID_UUID_1,
      payerId: "   ",
      recipientId: VALID_UUID_3,
      amountCents: 100,
    });
    expectValidationFailure(createSettlementSchema, {
      groupId: VALID_UUID_1,
      payerId: VALID_UUID_2,
      recipientId: "   ",
      amountCents: 100,
    });
    for (const badAmount of [0, -1, 12.5, Number.MAX_SAFE_INTEGER + 1]) {
      expectValidationFailure(createSettlementSchema, {
        groupId: VALID_UUID_1,
        payerId: VALID_UUID_2,
        recipientId: VALID_UUID_3,
        amountCents: badAmount,
      });
    }
    expectValidationFailure(createSettlementSchema, {
      groupId: VALID_UUID_1,
      payerId: VALID_UUID_2,
      recipientId: VALID_UUID_3,
      amountCents: 100,
      settlementHandleId: "h".repeat(129),
    });
  });
});

describe("settlement handles validation schemas", () => {
  it("accepts valid handle payloads and boundary 120-character values", () => {
    const created = parseInput(createSettlementHandleSchema, {
      provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      handle: `  ${"h".repeat(120)}  `,
      displayNote: "  Primary account  ",
      isDefault: true,
    });
    expect(created.handle.length).toBe(120);
    expect(created.displayNote).toBe("Primary account");

    const updated = parseInput(updateSettlementHandleSchema, {
      handleId: VALID_UUID_1,
      displayNote: null,
    });
    expect(updated.displayNote).toBeNull();
  });

  it("rejects whitespace-only handle, over-length handle/note, invalid provider, and invalid UUID", () => {
    expectValidationFailure(createSettlementHandleSchema, {
      provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      handle: "   ",
    });
    expectValidationFailure(createSettlementHandleSchema, {
      provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      handle: "h".repeat(121),
    });
    expectValidationFailure(createSettlementHandleSchema, {
      provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
      handle: "@alice",
      displayNote: "n".repeat(121),
    });
    expectValidationFailure(createSettlementHandleSchema, {
      provider: "BITCOIN",
      handle: "@alice",
    });
    expectValidationFailure(settlementHandleIdSchema, { handleId: "not-a-uuid" });
  });
});

describe("report templates validation schemas", () => {
  const validSpec = {
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [REPORT_GROUP_BY.CATEGORY],
    metrics: [REPORT_METRIC.SUM_AMOUNT],
    filters: {
      categories: ["  Groceries  "],
      paidByIds: [VALID_UUID_1],
      splitMethods: [SPLIT_METHOD.EQUAL],
      isLocked: false,
      search: "  milk  ",
    },
    sort: {
      field: REPORT_SORT_FIELD.SUM_AMOUNT,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    kpis: [REPORT_KPI_KEY.TOTAL_SPEND],
  };

  it("applies defaults and trims filter values on valid report template creation", () => {
    const parsed = parseInput(createReportTemplateSchema, {
      name: "  Monthly Spend  ",
      description: "  By category  ",
      spec: validSpec,
    });
    expect(parsed.name).toBe("Monthly Spend");
    expect(parsed.description).toBe("By category");
    expect(parsed.spec.schemaVersion).toBe(1);
    expect(parsed.spec.filters.categories).toEqual(["Groceries"]);
    expect(parsed.spec.filters.search).toBe("milk");
  });

  it("rejects grouped report with zero metrics, duplicate dimensions/metrics/kpis, and unknown strict keys", () => {
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      groupBy: [REPORT_GROUP_BY.CATEGORY],
      metrics: [],
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      groupBy: [REPORT_GROUP_BY.CATEGORY, REPORT_GROUP_BY.CATEGORY],
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      metrics: [REPORT_METRIC.COUNT, REPORT_METRIC.COUNT],
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      kpis: [REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.TOTAL_SPEND],
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      unknownKey: true,
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      filters: { ...validSpec.filters, injected: "nope" },
    });
  });

  it("enforces caps on template name, description, filter arrays, update non-emptiness, and list pagination", () => {
    expectValidationFailure(createReportTemplateSchema, {
      name: "   ",
      spec: validSpec,
    });
    expectValidationFailure(createReportTemplateSchema, {
      name: "n".repeat(121),
      spec: validSpec,
    });
    expectValidationFailure(createReportTemplateSchema, {
      name: "Valid",
      description: "d".repeat(501),
      spec: validSpec,
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      filters: { categories: ["   "] },
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      filters: { categories: Array.from({ length: 51 }, (_, i) => `cat-${i}`) },
    });
    expectValidationFailure(reportSpecSchema, {
      ...validSpec,
      filters: { paidByIds: ["not-a-uuid"] },
    });
    expectValidationFailure(updateReportTemplateSchema, {
      templateId: VALID_UUID_1,
    });
    expectValidationFailure(reportTemplateIdSchema, { templateId: "bad-uuid" });

    expect(
      parseInput(listReportTemplatesSchema, { pinned: "true", page: "1", pageSize: "25" }),
    ).toEqual({ pinned: true, page: 1, pageSize: 25 });
    expectValidationFailure(listReportTemplatesSchema, {
      pageSize: REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE + 1,
    });
  });
});

describe("FX query validation schema", () => {
  it("defaults omitted currencies to USD and normalizes lowercase/padded inputs", () => {
    expect(parseInput(fxRateQuerySchema, {})).toEqual({ from: "USD", to: "USD" });
    expect(parseInput(fxRateQuerySchema, { from: " eur ", to: "idr" })).toEqual({
      from: "EUR",
      to: "IDR",
    });
  });

  it("rejects whitespace-only and non-alphabetic 3-character currency inputs", () => {
    expectValidationFailure(fxRateQuerySchema, { from: "   ", to: "USD" });
    expectValidationFailure(fxRateQuerySchema, { from: "USD", to: "123" });
    expectValidationFailure(fxRateQuerySchema, { from: "$US", to: "EUR" });
  });
});
