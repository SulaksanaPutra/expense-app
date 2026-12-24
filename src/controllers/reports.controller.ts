import { z } from "zod";
import type {
  ReportExecutionResponse,
  ReportPreviewRequest,
} from "@/dto/reports";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { executeLiveReportQuery } from "@/lib/transform/report-live-execution";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import { getDefaultAnchorCycleSlug } from "@/lib/transform/report-time-window";
import { parseInput } from "@/lib/validation";
import { authSession } from "@/lib/auth/session";
import { groupMembersService } from "@/services/group-members.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  BOOLEAN_STRING,
  GROUP_MEMBER_ERROR_CODES,
  REPORT_DATASET,
  REPORT_FILTER_CONTROL,
  REPORT_FILTER_KEYS,
  REPORT_GROUP_BY,
  REPORT_ICON,
  REPORT_ICON_COLOR,
  REPORT_METRIC,
  REPORT_SEARCHABLE_FIELD,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
} from "@/types";

async function preview(
  rawInput: unknown = {},
): Promise<ReportExecutionResponse> {
  await authSession.getUserId();
  const request: ReportPreviewRequest = parseInput(
    z.object({
      anchorCycleSlug: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional(),
      spec: z
        .object({
          schemaVersion: z.literal(1),
          dataset: z.enum([REPORT_DATASET.EXPENSE_REPORTS]),
          icon: z
            .enum([
              REPORT_ICON.BAR_CHART,
              REPORT_ICON.PIE_CHART,
              REPORT_ICON.TRENDING_UP,
              REPORT_ICON.RECEIPT,
              REPORT_ICON.WALLET,
              REPORT_ICON.HOME,
              REPORT_ICON.PLANE,
              REPORT_ICON.UTENSILS,
              REPORT_ICON.SHOPPING_BAG,
              REPORT_ICON.ZAP,
              REPORT_ICON.USERS,
              REPORT_ICON.CALENDAR,
            ])
            .optional(),
          iconColor: z
            .enum([
              REPORT_ICON_COLOR.BLUE,
              REPORT_ICON_COLOR.EMERALD,
              REPORT_ICON_COLOR.AMBER,
              REPORT_ICON_COLOR.VIOLET,
              REPORT_ICON_COLOR.ROSE,
              REPORT_ICON_COLOR.TEAL,
              REPORT_ICON_COLOR.INDIGO,
              REPORT_ICON_COLOR.SLATE,
            ])
            .optional(),
          timeWindow: z.enum([
            REPORT_TIME_WINDOW.SINGLE_CYCLE,
            REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
            REPORT_TIME_WINDOW.TRAILING_6_CYCLES,
            REPORT_TIME_WINDOW.YEAR_TO_DATE,
          ]),
          groupBy: z
            .array(
              z.enum([
                REPORT_GROUP_BY.GROUP_ID,
                REPORT_GROUP_BY.PAID_BY,
                REPORT_GROUP_BY.CATEGORY,
                REPORT_GROUP_BY.CYCLE_SLUG,
                REPORT_GROUP_BY.SPLIT_METHOD,
                REPORT_GROUP_BY.IS_LOCKED,
              ]),
            )
            .max(REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS)
            .refine((items) => new Set(items).size === items.length),
          metrics: z
            .array(
              z.enum([
                REPORT_METRIC.SUM_AMOUNT,
                REPORT_METRIC.COUNT,
                REPORT_METRIC.AVG_AMOUNT,
                REPORT_METRIC.MAX_EXPENSE_DATE,
              ]),
            )
            .max(4)
            .refine((items) => new Set(items).size === items.length),
          columns: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
          filters: z.object({
            date: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            dateFrom: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            dateTo: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            categories: z.array(z.string().min(1)).optional(),
            paidByIds: z.array(z.uuid()).optional(),
            splitMethods: z
              .array(
                z.enum([
                  SPLIT_METHOD.EQUAL,
                  SPLIT_METHOD.PERCENTAGE,
                  SPLIT_METHOD.EXACT,
                  SPLIT_METHOD.SHARES,
                ]),
              )
              .optional(),
            isLocked: z.boolean().nullable().optional(),
            search: z.string().max(200).optional(),
          }),
          filterControls: z
            .array(
              z.object({
                key: z.enum(REPORT_FILTER_KEYS),
                label: z.string().trim().min(1).max(80),
                control: z.enum([
                  REPORT_FILTER_CONTROL.DATE,
                  REPORT_FILTER_CONTROL.DATE_RANGE,
                  REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
                  REPORT_FILTER_CONTROL.MEMBER_SELECT,
                  REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
                  REPORT_FILTER_CONTROL.BOOLEAN,
                  REPORT_FILTER_CONTROL.SEARCH,
                ]),
                searchFields: z
                  .array(
                    z.enum([
                      REPORT_SEARCHABLE_FIELD.DESCRIPTION,
                      REPORT_SEARCHABLE_FIELD.CATEGORY,
                      REPORT_SEARCHABLE_FIELD.AMOUNT_CENTS,
                      REPORT_SEARCHABLE_FIELD.CYCLE_SLUG,
                    ]),
                  )
                  .optional(),
              }),
            )
            .max(10)
            .default([]),
          sort: z.object({
            field: z.enum([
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
            ]),
            direction: z.enum([
              REPORT_SORT_DIRECTION.ASC,
              REPORT_SORT_DIRECTION.DESC,
            ]),
          }),
          sorts: z
            .array(
              z.object({
                field: z.enum([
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
                ]),
                direction: z.enum([
                  REPORT_SORT_DIRECTION.ASC,
                  REPORT_SORT_DIRECTION.DESC,
                ]),
              }),
            )
            .max(12)
            .optional(),
          allowedSortFields: z
            .array(
              z.enum([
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
              ]),
            )
            .max(12)
            .optional(),
        })
        .refine(
          (spec) => spec.groupBy.length === 0 || spec.metrics.length >= 1,
        ),
    }),
    rawInput,
  );
  const cycleSlug = request.anchorCycleSlug ?? getDefaultAnchorCycleSlug();
  const data = generateSampleReportPreview(request.spec, cycleSlug);
  return {
    data,
    meta: {
      isMock: true,
      truncated: false,
      totalCount: data.rows.length,
      limit: data.rows.length,
      cycleSlug,
      lastSyncedAt: null,
    },
  };
}

async function executeUnsaved(
  rawInput: unknown,
): Promise<ReportExecutionResponse> {
  const userId = await authSession.getUserId();
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      groupIds: z.array(z.uuid()).max(100).optional(),
      cycleSlug: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce
        .number()
        .int()
        .min(1)
        .max(REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE)
        .optional(),
      export: z
        .union([
          z.boolean(),
          z
            .enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE])
            .transform((v) => v === BOOLEAN_STRING.TRUE),
        ])
        .optional(),
      spec: z
        .object({
          schemaVersion: z.literal(1),
          dataset: z.enum([REPORT_DATASET.EXPENSE_REPORTS]),
          icon: z
            .enum([
              REPORT_ICON.BAR_CHART,
              REPORT_ICON.PIE_CHART,
              REPORT_ICON.TRENDING_UP,
              REPORT_ICON.RECEIPT,
              REPORT_ICON.WALLET,
              REPORT_ICON.HOME,
              REPORT_ICON.PLANE,
              REPORT_ICON.UTENSILS,
              REPORT_ICON.SHOPPING_BAG,
              REPORT_ICON.ZAP,
              REPORT_ICON.USERS,
              REPORT_ICON.CALENDAR,
            ])
            .optional(),
          iconColor: z
            .enum([
              REPORT_ICON_COLOR.BLUE,
              REPORT_ICON_COLOR.EMERALD,
              REPORT_ICON_COLOR.AMBER,
              REPORT_ICON_COLOR.VIOLET,
              REPORT_ICON_COLOR.ROSE,
              REPORT_ICON_COLOR.TEAL,
              REPORT_ICON_COLOR.INDIGO,
              REPORT_ICON_COLOR.SLATE,
            ])
            .optional(),
          timeWindow: z.enum([
            REPORT_TIME_WINDOW.SINGLE_CYCLE,
            REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
            REPORT_TIME_WINDOW.TRAILING_6_CYCLES,
            REPORT_TIME_WINDOW.YEAR_TO_DATE,
          ]),
          groupBy: z
            .array(
              z.enum([
                REPORT_GROUP_BY.GROUP_ID,
                REPORT_GROUP_BY.PAID_BY,
                REPORT_GROUP_BY.CATEGORY,
                REPORT_GROUP_BY.CYCLE_SLUG,
                REPORT_GROUP_BY.SPLIT_METHOD,
                REPORT_GROUP_BY.IS_LOCKED,
              ]),
            )
            .max(REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS)
            .refine((items) => new Set(items).size === items.length),
          metrics: z
            .array(
              z.enum([
                REPORT_METRIC.SUM_AMOUNT,
                REPORT_METRIC.COUNT,
                REPORT_METRIC.AVG_AMOUNT,
                REPORT_METRIC.MAX_EXPENSE_DATE,
              ]),
            )
            .max(4)
            .refine((items) => new Set(items).size === items.length),
          columns: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
          filters: z.object({
            date: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            dateFrom: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            dateTo: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            categories: z.array(z.string().min(1)).optional(),
            paidByIds: z.array(z.uuid()).optional(),
            splitMethods: z
              .array(
                z.enum([
                  SPLIT_METHOD.EQUAL,
                  SPLIT_METHOD.PERCENTAGE,
                  SPLIT_METHOD.EXACT,
                  SPLIT_METHOD.SHARES,
                ]),
              )
              .optional(),
            isLocked: z.boolean().nullable().optional(),
            search: z.string().max(200).optional(),
          }),
          filterControls: z
            .array(
              z.object({
                key: z.enum(REPORT_FILTER_KEYS),
                label: z.string().trim().min(1).max(80),
                control: z.enum([
                  REPORT_FILTER_CONTROL.DATE,
                  REPORT_FILTER_CONTROL.DATE_RANGE,
                  REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
                  REPORT_FILTER_CONTROL.MEMBER_SELECT,
                  REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
                  REPORT_FILTER_CONTROL.BOOLEAN,
                  REPORT_FILTER_CONTROL.SEARCH,
                ]),
                searchFields: z
                  .array(
                    z.enum([
                      REPORT_SEARCHABLE_FIELD.DESCRIPTION,
                      REPORT_SEARCHABLE_FIELD.CATEGORY,
                      REPORT_SEARCHABLE_FIELD.AMOUNT_CENTS,
                      REPORT_SEARCHABLE_FIELD.CYCLE_SLUG,
                    ]),
                  )
                  .optional(),
              }),
            )
            .max(10)
            .default([]),
          sort: z.object({
            field: z.enum([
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
            ]),
            direction: z.enum([
              REPORT_SORT_DIRECTION.ASC,
              REPORT_SORT_DIRECTION.DESC,
            ]),
          }),
          sorts: z
            .array(
              z.object({
                field: z.enum([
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
                ]),
                direction: z.enum([
                  REPORT_SORT_DIRECTION.ASC,
                  REPORT_SORT_DIRECTION.DESC,
                ]),
              }),
            )
            .max(12)
            .optional(),
          allowedSortFields: z
            .array(
              z.enum([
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
              ]),
            )
            .max(12)
            .optional(),
        })
        .refine(
          (spec) => spec.groupBy.length === 0 || spec.metrics.length >= 1,
        ),
    }),
    rawInput,
  );
  if (request.groupId) {
    try {
      await groupMembersService.getByGroupAndUser(request.groupId, userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({
          code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
        });
      }
      throw err;
    }
  }
  await transactionsService.processReportOutboxBatchAtomic({
    batchSize: 100,
    leaseTimeoutSeconds: 300,
  });
  return executeLiveReportQuery(
    userId,
    request.spec,
    {
      groupId: request.groupId,
      groupIds: request.groupIds,
      cycleSlug: request.cycleSlug,
      page: request.page,
      pageSize: request.pageSize,
      exportAll: Boolean(request.export),
    },
    {
      getByGroupAndUser: groupMembersService.getByGroupAndUser,
      listMembersByUser: groupMembersService.listByUser,
      listUsersByIds: usersService.listByIds,
      runExpenseReportQuery: transactionsService.runExpenseReportQuery,
    },
  );
}

export const reportsController = { preview, executeUnsaved };
