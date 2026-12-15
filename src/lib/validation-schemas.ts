import { z } from "zod";
import {
  BOOLEAN_STRING, EXPENSE_OWNERSHIP_FILTER, EXPENSE_SORT_BY, EXPENSE_STATUS_FILTER,
  FX_CONSTANTS, GROUP_CATEGORY, GROUP_STATUS, GROUP_TYPE, PAYMENT_RAIL, REPORT_DATASET,
  REPORT_GROUP_BY, REPORT_KPI_KEY, REPORT_METRIC, REPORT_SORT_DIRECTION, REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS, REPORT_TEMPLATE_SORT, REPORT_TIME_WINDOW,
  SETTLEMENT_HANDLE_PROVIDER, SPLIT_METHOD, SPLIT_MODE,
} from "@/types";

const ISO_DATE_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO_DATETIME_REGEX =
  /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const ISO_CURRENCY_REGEX = /^[A-Za-z]{3}$/;

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) return false;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function isValidIsoDateOrDateTime(value: string): boolean {
  if (isValidIsoDate(value)) return true;
  const dtMatch = ISO_DATETIME_REGEX.exec(value);
  if (!dtMatch) return false;
  return isValidIsoDate(dtMatch[1]) && Number.isFinite(Date.parse(value));
}

export const isoDateSchema = z.string().trim().refine(isValidIsoDate, {
  message: "Invalid ISO date (expected YYYY-MM-DD)",
});

export const isoDateOrDateTimeSchema = z.string().trim().refine(isValidIsoDateOrDateTime, {
  message: "Invalid ISO date or timestamp",
});

export const currencyCodeSchema = z
  .string()
  .trim()
  .regex(ISO_CURRENCY_REGEX, { message: "Invalid ISO 4217 currency code" })
  .transform((value: string): string => value.toUpperCase());

export const safeIntegerCentsSchema = z.number().int().refine(
  (value: number): boolean => Number.isSafeInteger(value),
  { message: "Amount must be a safe integer" },
);

export const safePositiveCentsSchema = safeIntegerCentsSchema.refine(
  (value: number): boolean => value > 0,
  { message: "Amount must be greater than zero" },
);

export const safeNonNegativeCentsSchema = safeIntegerCentsSchema.refine(
  (value: number): boolean => value >= 0,
  { message: "Amount must be non-negative" },
);

export const safeNonZeroCentsSchema = safeIntegerCentsSchema.refine(
  (value: number): boolean => value !== 0,
  { message: "Amount must be non-zero" },
);

const trimmedIdSchema = z.string().trim().min(1).max(128);

const splitMethodSchema = z.enum([
  SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES,
]);

const expenseSplitItemSchema = z.object({
  userId: z.uuid(),
  shareCents: safeIntegerCentsSchema,
  percentage: z.number().min(0).max(100).optional(),
  shares: z.number().min(0).optional(),
});

export const listExpensesSchema = z.object({
  groupId: z.string().optional(),
  cycleSlug: z.string().optional(),
  category: z.string().trim().max(80).optional(),
  ownership: z
    .enum([EXPENSE_OWNERSHIP_FILTER.ALL, EXPENSE_OWNERSHIP_FILTER.PAID_BY_ME, EXPENSE_OWNERSHIP_FILTER.SPLIT_WITH_ME])
    .optional(),
  status: z
    .enum([EXPENSE_STATUS_FILTER.ALL, EXPENSE_STATUS_FILTER.SETTLED, EXPENSE_STATUS_FILTER.PENDING])
    .optional(),
  searchQuery: z.string().trim().max(200).optional(),
  sortBy: z
    .enum([
      EXPENSE_SORT_BY.DATE_DESC, EXPENSE_SORT_BY.DATE_ASC,
      EXPENSE_SORT_BY.AMOUNT_DESC, EXPENSE_SORT_BY.AMOUNT_ASC, EXPENSE_SORT_BY.SHARE_DESC,
    ])
    .optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
});

export const createExpenseSchema = z.object({
  groupId: z.uuid(),
  paidBy: z.uuid().optional(),
  description: z.string().trim().min(1).max(500),
  category: z.string().trim().min(1).max(80),
  amountCents: safePositiveCentsSchema,
  expenseDate: isoDateOrDateTimeSchema.optional(),
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(expenseSplitItemSchema).optional(),
  receiptUrl: z.string().max(2048).nullable().optional(),
});

export const updateExpenseSchema = z.object({
  groupId: z.uuid(),
  expenseId: z.uuid(),
  paidBy: z.uuid().optional(),
  description: z.string().trim().min(1).max(500).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  amountCents: safePositiveCentsSchema.optional(),
  expenseDate: isoDateOrDateTimeSchema.optional(),
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(expenseSplitItemSchema).optional(),
  receiptUrl: z.string().max(2048).nullable().optional(),
});

export const expenseTargetSchema = z.object({ groupId: z.uuid(), expenseId: z.uuid() });

export const listExpenseAdjustmentsSchema = z.object({
  groupId: z.uuid(),
  expenseId: z.uuid().optional(),
});

export const createExpenseAdjustmentSchema = z.object({
  groupId: z.uuid(),
  expenseId: z.uuid(),
  paidBy: z.uuid().optional(),
  reason: z.string().trim().min(1).max(500),
  deltaCents: safeNonZeroCentsSchema,
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(expenseSplitItemSchema).optional(),
});

const groupCategorySchema = z.enum([
  GROUP_CATEGORY.HOME, GROUP_CATEGORY.TRIP, GROUP_CATEGORY.DINING,
  GROUP_CATEGORY.UTILITIES, GROUP_CATEGORY.OTHER,
]);

const groupSplitModeSchema = z.enum([
  SPLIT_MODE.EQUAL, SPLIT_MODE.PERCENTAGE, SPLIT_MODE.SHARES, SPLIT_MODE.CUSTOM,
]);

export const listGroupsSchema = z.object({
  status: z.enum([GROUP_STATUS.ACTIVE, GROUP_STATUS.NEEDS_RATIO_UPDATE, GROUP_STATUS.ARCHIVED]).optional(),
  cycleSlug: z.string().optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
});

export const groupIdSchema = z.object({ groupId: z.uuid() });

export const createGroupSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: groupCategorySchema,
  groupType: z.enum([GROUP_TYPE.RESIDENTIAL, GROUP_TYPE.TRIP, GROUP_TYPE.RECURRING]).optional(),
  baseCurrency: currencyCodeSchema,
  splitMode: groupSplitModeSchema,
  operationalBudgetCents: safeNonNegativeCentsSchema.nullable().optional(),
  billingCycleAnchorDay: z.number().int().min(1).max(28),
});

export const updateGroupSchema = z.object({
  groupId: z.uuid(),
  name: z.string().trim().min(1).max(120).optional(),
  category: groupCategorySchema.optional(),
  baseCurrency: currencyCodeSchema.optional(),
  splitMode: groupSplitModeSchema.optional(),
  cycleResetDay: z.number().int().min(1).max(28).optional(),
});

export const archiveGroupSchema = z.object({
  groupId: z.uuid(),
  tripAutoArchiveEnabled: z.boolean().optional(),
  tripAutoArchiveDays: z.number().int().min(1).max(365).optional(),
  residentialLeasePromptEnabled: z.boolean().optional(),
  snoozeLeasePromptDays: z.number().int().min(1).max(365).optional(),
});

export const listSettlementsSchema = z.object({
  groupId: trimmedIdSchema,
  cycleSlug: z.string().optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
});

export const createSettlementSchema = z.object({
  groupId: trimmedIdSchema,
  payerId: trimmedIdSchema,
  recipientId: trimmedIdSchema,
  amountCents: safePositiveCentsSchema,
  paymentRail: z
    .enum([
      PAYMENT_RAIL.VENMO, PAYMENT_RAIL.ZELLE, PAYMENT_RAIL.CASH_APP, PAYMENT_RAIL.CASH,
      PAYMENT_RAIL.BANK_SETTLEMENT, PAYMENT_RAIL.AUTO_SETTLED, PAYMENT_RAIL.APPLE_CARD,
      PAYMENT_RAIL.OTHER,
    ])
    .optional(),
  settlementHandleId: z.string().trim().max(128).nullable().optional(),
});

export const settlementActionSchema = z.object({ groupId: trimmedIdSchema, settlementId: trimmedIdSchema });

const settlementHandleProviderSchema = z.enum([
  SETTLEMENT_HANDLE_PROVIDER.VENMO, SETTLEMENT_HANDLE_PROVIDER.ZELLE,
  SETTLEMENT_HANDLE_PROVIDER.CASH_APP, SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
  SETTLEMENT_HANDLE_PROVIDER.WISE, SETTLEMENT_HANDLE_PROVIDER.REVOLUT,
  SETTLEMENT_HANDLE_PROVIDER.BANK_TRANSFER, SETTLEMENT_HANDLE_PROVIDER.CUSTOM,
]);

export const createSettlementHandleSchema = z.object({
  provider: settlementHandleProviderSchema,
  handle: z.string().trim().min(1).max(120),
  displayNote: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const updateSettlementHandleSchema = z.object({
  handleId: z.uuid(),
  provider: settlementHandleProviderSchema.optional(),
  handle: z.string().trim().min(1).max(120).optional(),
  displayNote: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const settlementHandleIdSchema = z.object({ handleId: z.uuid() });

export const reportSpecSchema = z
  .object({
    schemaVersion: z.literal(1).optional().default(1),
    dataset: z.enum([REPORT_DATASET.EXPENSE_REPORTS]),
    timeWindow: z.enum([
      REPORT_TIME_WINDOW.SINGLE_CYCLE, REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
      REPORT_TIME_WINDOW.TRAILING_6_CYCLES, REPORT_TIME_WINDOW.YEAR_TO_DATE,
    ]),
    groupBy: z
      .array(z.enum([
        REPORT_GROUP_BY.GROUP_ID, REPORT_GROUP_BY.PAID_BY, REPORT_GROUP_BY.CATEGORY,
        REPORT_GROUP_BY.CYCLE_SLUG, REPORT_GROUP_BY.SPLIT_METHOD, REPORT_GROUP_BY.IS_LOCKED,
      ]))
      .max(REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS)
      .refine((items: readonly string[]): boolean => new Set(items).size === items.length)
      .default([]),
    metrics: z
      .array(z.enum([
        REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT,
        REPORT_METRIC.AVG_AMOUNT, REPORT_METRIC.MAX_EXPENSE_DATE,
      ]))
      .max(4)
      .refine((items: readonly string[]): boolean => new Set(items).size === items.length)
      .default([]),
    filters: z
      .object({
        categories: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
        paidByIds: z.array(z.uuid()).max(100).optional(),
        splitMethods: z.array(splitMethodSchema).optional(),
        isLocked: z.boolean().nullable().optional(),
        search: z.string().trim().max(200).optional(),
      })
      .strict()
      .default({}),
    sort: z
      .object({
        field: z.enum([
          REPORT_SORT_FIELD.EXPENSE_DATE, REPORT_SORT_FIELD.AMOUNT_CENTS,
          REPORT_SORT_FIELD.CATEGORY, REPORT_SORT_FIELD.DESCRIPTION,
          REPORT_SORT_FIELD.CYCLE_SLUG, REPORT_SORT_FIELD.SPLIT_METHOD,
          REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY,
          REPORT_SORT_FIELD.SUM_AMOUNT, REPORT_SORT_FIELD.COUNT,
          REPORT_SORT_FIELD.AVG_AMOUNT, REPORT_SORT_FIELD.MAX_EXPENSE_DATE,
        ]),
        direction: z.enum([REPORT_SORT_DIRECTION.ASC, REPORT_SORT_DIRECTION.DESC]),
      })
      .strict()
      .default({ field: REPORT_SORT_FIELD.EXPENSE_DATE, direction: REPORT_SORT_DIRECTION.DESC }),
    kpis: z
      .array(z.enum([REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.TOP_SPENDER, REPORT_KPI_KEY.LOCK_COVERAGE]))
      .max(REPORT_TEMPLATE_LIMITS.MAX_KPI_CARDS)
      .refine((items: readonly string[]): boolean => new Set(items).size === items.length)
      .default([]),
  })
  .strict()
  .refine((spec): boolean => spec.groupBy.length === 0 || spec.metrics.length >= 1, {
    message: "Grouped reports require at least one metric",
  });

export const listReportTemplatesSchema = z
  .object({
    page: z.coerce.number().int().positive().optional(),
    pageSize: z.coerce.number().int().min(1).max(REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE).optional(),
    search: z.string().trim().max(120).optional(),
    pinned: z
      .union([
        z.boolean(),
        z.enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE]).transform((v: string): boolean => v === BOOLEAN_STRING.TRUE),
      ])
      .optional(),
    sort: z.enum([REPORT_TEMPLATE_SORT.RECENT, REPORT_TEMPLATE_SORT.NAME, REPORT_TEMPLATE_SORT.ROWS]).optional(),
  })
  .optional()
  .default({});

export const reportTemplateIdSchema = z.object({ templateId: z.uuid() });

export const createReportTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  isPinned: z.boolean().optional(),
  spec: reportSpecSchema,
});

export const updateReportTemplateSchema = z
  .object({
    templateId: z.uuid(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    isPinned: z.boolean().optional(),
    spec: reportSpecSchema.optional(),
  })
  .refine(
    (data): boolean =>
      data.name !== undefined || data.description !== undefined || data.isPinned !== undefined || data.spec !== undefined,
    { message: "At least one field must be provided for update" },
  );

export const fxRateQuerySchema = z.object({
  from: currencyCodeSchema.default(FX_CONSTANTS.DEFAULT_CURRENCY),
  to: currencyCodeSchema.default(FX_CONSTANTS.DEFAULT_CURRENCY),
});
