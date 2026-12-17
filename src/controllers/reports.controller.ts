import { z } from "zod";
import type { ReportExecutionResponse, ReportPreviewRequest } from "@/dto/reports";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import type { ReportSpec } from "@/lib/transform/report-dataset-registry";
import { executeLiveReportQuery } from "@/lib/transform/report-live-execution";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import { getDefaultAnchorCycleSlug } from "@/lib/transform/report-time-window";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { reportsService } from "@/services/reports.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  BOOLEAN_STRING,
  GROUP_MEMBER_ERROR_CODES,
  REPORT_DATASET,
  REPORT_GROUP_BY,
  REPORT_KPI_KEY,
  REPORT_LOCK_FILTER_SENTINEL,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_DIRECTION_LOWER,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
  type ReportSortDirection,
} from "@/types";

function resolveSortDirection(
  override: string | undefined,
  fallback: ReportSortDirection,
): ReportSortDirection {
  if (override === undefined) return fallback;
  return override === REPORT_SORT_DIRECTION.ASC || override === REPORT_SORT_DIRECTION_LOWER.ASC
    ? REPORT_SORT_DIRECTION.ASC
    : REPORT_SORT_DIRECTION.DESC;
}

async function preview(rawInput: unknown = {}): Promise<ReportExecutionResponse> {
  await sessionService.getUserId();
  const request: ReportPreviewRequest = parseInput(
    z.object({
      anchorCycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      spec: z
        .object({
          schemaVersion: z.literal(1),
          dataset: z.enum([REPORT_DATASET.EXPENSE_REPORTS]),
          timeWindow: z.enum([REPORT_TIME_WINDOW.SINGLE_CYCLE, REPORT_TIME_WINDOW.TRAILING_3_CYCLES, REPORT_TIME_WINDOW.TRAILING_6_CYCLES, REPORT_TIME_WINDOW.YEAR_TO_DATE]),
          groupBy: z.array(z.enum([REPORT_GROUP_BY.GROUP_ID, REPORT_GROUP_BY.PAID_BY, REPORT_GROUP_BY.CATEGORY, REPORT_GROUP_BY.CYCLE_SLUG, REPORT_GROUP_BY.SPLIT_METHOD, REPORT_GROUP_BY.IS_LOCKED])).max(REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS).refine((items) => new Set(items).size === items.length),
          metrics: z.array(z.enum([REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT, REPORT_METRIC.AVG_AMOUNT, REPORT_METRIC.MAX_EXPENSE_DATE])).max(4).refine((items) => new Set(items).size === items.length),
          filters: z.object({
            categories: z.array(z.string().min(1)).optional(),
            paidByIds: z.array(z.uuid()).optional(),
            splitMethods: z.array(z.enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES])).optional(),
            isLocked: z.boolean().nullable().optional(),
            search: z.string().max(200).optional(),
          }),
          sort: z.object({
            field: z.enum([REPORT_SORT_FIELD.EXPENSE_DATE, REPORT_SORT_FIELD.AMOUNT_CENTS, REPORT_SORT_FIELD.CATEGORY, REPORT_SORT_FIELD.DESCRIPTION, REPORT_SORT_FIELD.CYCLE_SLUG, REPORT_SORT_FIELD.SPLIT_METHOD, REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY, REPORT_SORT_FIELD.SUM_AMOUNT, REPORT_SORT_FIELD.COUNT, REPORT_SORT_FIELD.AVG_AMOUNT, REPORT_SORT_FIELD.MAX_EXPENSE_DATE]),
            direction: z.enum([REPORT_SORT_DIRECTION.ASC, REPORT_SORT_DIRECTION.DESC]),
          }),
          kpis: z.array(z.enum([REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.TOP_SPENDER, REPORT_KPI_KEY.LOCK_COVERAGE])).max(REPORT_TEMPLATE_LIMITS.MAX_KPI_CARDS).refine((items) => new Set(items).size === items.length),
        })
        .refine((spec) => spec.groupBy.length === 0 || spec.metrics.length >= 1),
    }),
    rawInput,
  );
  const cycleSlug = request.anchorCycleSlug ?? getDefaultAnchorCycleSlug();
  const data = generateSampleReportPreview(request.spec, cycleSlug);
  return {
    data,
    meta: { isMock: true, truncated: false, totalCount: data.rows.length, limit: data.rows.length, cycleSlug, lastSyncedAt: null },
  };
}

async function runTemplateReadOnly(rawInput: unknown): Promise<ReportExecutionResponse> {
  const userId = await sessionService.getUserId();
  const request = parseInput(
    z.object({
      templateId: z.uuid(),
      groupId: z.uuid().optional(),
      cycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().min(1).max(REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE).optional(),
      sortField: z.enum([REPORT_SORT_FIELD.EXPENSE_DATE, REPORT_SORT_FIELD.AMOUNT_CENTS, REPORT_SORT_FIELD.CATEGORY, REPORT_SORT_FIELD.DESCRIPTION, REPORT_SORT_FIELD.CYCLE_SLUG, REPORT_SORT_FIELD.SPLIT_METHOD, REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY, REPORT_SORT_FIELD.SUM_AMOUNT, REPORT_SORT_FIELD.COUNT, REPORT_SORT_FIELD.AVG_AMOUNT, REPORT_SORT_FIELD.MAX_EXPENSE_DATE]).optional(),
      sortDirection: z.enum([REPORT_SORT_DIRECTION.ASC, REPORT_SORT_DIRECTION.DESC, REPORT_SORT_DIRECTION_LOWER.ASC, REPORT_SORT_DIRECTION_LOWER.DESC]).optional(),
      export: z.union([z.boolean(), z.enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE]).transform((v) => v === BOOLEAN_STRING.TRUE)]).optional(),
      categories: z.union([z.array(z.string().trim().min(1)), z.string().transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean))]).optional(),
      paidById: z.union([z.literal("").transform((): string[] => []), z.array(z.uuid()), z.uuid().transform((v) => [v])]).optional(),
      splitMethod: z.union([z.literal(""), z.enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES])]).optional(),
      isLocked: z.union([z.boolean(), z.null(), z.enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE]).transform((v) => v === BOOLEAN_STRING.TRUE), z.enum([REPORT_LOCK_FILTER_SENTINEL.ALL, REPORT_LOCK_FILTER_SENTINEL.NULL]).transform(() => null)]).optional(),
      search: z.string().trim().max(200).optional(),
    }),
    rawInput,
  );
  if (request.groupId) {
    try {
      await groupMembersService.getByGroupAndUser(request.groupId, userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
      }
      throw err;
    }
  }
  const template = await reportsService.getTemplate(request.templateId, userId);
  const mergedSpec: ReportSpec = {
    ...template.spec_json,
    filters: {
      ...template.spec_json.filters,
      ...(request.categories !== undefined ? { categories: request.categories } : {}),
      ...(request.paidById !== undefined ? { paidByIds: request.paidById } : {}),
      ...(request.splitMethod !== undefined ? { splitMethods: request.splitMethod === "" ? [] : [request.splitMethod] } : {}),
      ...(request.isLocked !== undefined ? { isLocked: request.isLocked } : {}),
      ...(request.search !== undefined ? { search: request.search === "" ? undefined : request.search } : {}),
    },
    sort: {
      field: request.sortField ?? template.spec_json.sort.field,
      direction: resolveSortDirection(request.sortDirection, template.spec_json.sort.direction),
    },
  };
  return executeLiveReportQuery(
    userId,
    mergedSpec,
    {
      groupId: request.groupId,
      cycleSlug: request.cycleSlug,
      page: request.page,
      pageSize: request.pageSize,
      exportAll: Boolean(request.export),
    },
    {
      getByGroupAndUser: groupMembersService.getByGroupAndUser,
      listMembersByUser: groupMembersService.listByUser,
      listGroupsByIds: reportsService.listGroupsByIds,
      listUsersByIds: usersService.listByIds,
      runExpenseReportQuery: transactionsService.runExpenseReportQuery,
    },
  );
}

async function runTemplateExplicit(rawInput: unknown): Promise<ReportExecutionResponse> {
  const userId = await sessionService.getUserId();
  const request = parseInput(
    z.object({
      templateId: z.uuid(),
      groupId: z.uuid().optional(),
      cycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().min(1).max(REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE).optional(),
      sortField: z.enum([REPORT_SORT_FIELD.EXPENSE_DATE, REPORT_SORT_FIELD.AMOUNT_CENTS, REPORT_SORT_FIELD.CATEGORY, REPORT_SORT_FIELD.DESCRIPTION, REPORT_SORT_FIELD.CYCLE_SLUG, REPORT_SORT_FIELD.SPLIT_METHOD, REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY, REPORT_SORT_FIELD.SUM_AMOUNT, REPORT_SORT_FIELD.COUNT, REPORT_SORT_FIELD.AVG_AMOUNT, REPORT_SORT_FIELD.MAX_EXPENSE_DATE]).optional(),
      sortDirection: z.enum([REPORT_SORT_DIRECTION.ASC, REPORT_SORT_DIRECTION.DESC, REPORT_SORT_DIRECTION_LOWER.ASC, REPORT_SORT_DIRECTION_LOWER.DESC]).optional(),
      export: z.union([z.literal(false), z.literal(BOOLEAN_STRING.FALSE).transform(() => false)]).optional(),
    }),
    rawInput,
  );
  if (request.groupId) {
    try {
      await groupMembersService.getByGroupAndUser(request.groupId, userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
      }
      throw err;
    }
  }
  const template = await reportsService.getTemplate(request.templateId, userId);
  const spec: ReportSpec = {
    ...template.spec_json,
    sort: {
      field: request.sortField ?? template.spec_json.sort.field,
      direction: resolveSortDirection(request.sortDirection, template.spec_json.sort.direction),
    },
  };
  const response = await executeLiveReportQuery(
    userId,
    spec,
    {
      groupId: request.groupId,
      cycleSlug: request.cycleSlug,
      page: request.page,
      pageSize: request.pageSize,
      exportAll: false,
    },
    {
      getByGroupAndUser: groupMembersService.getByGroupAndUser,
      listMembersByUser: groupMembersService.listByUser,
      listGroupsByIds: reportsService.listGroupsByIds,
      listUsersByIds: usersService.listByIds,
      runExpenseReportQuery: transactionsService.runExpenseReportQuery,
    },
  );
  await reportsService.recordTemplateRun(
    request.templateId,
    userId,
    response.meta?.totalCount ?? 0,
  );
  return response;
}

async function executeUnsaved(rawInput: unknown): Promise<ReportExecutionResponse> {
  const userId = await sessionService.getUserId();
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      cycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().min(1).max(REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE).optional(),
      export: z.union([z.boolean(), z.enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE]).transform((v) => v === BOOLEAN_STRING.TRUE)]).optional(),
      spec: z
        .object({
          schemaVersion: z.literal(1),
          dataset: z.enum([REPORT_DATASET.EXPENSE_REPORTS]),
          timeWindow: z.enum([REPORT_TIME_WINDOW.SINGLE_CYCLE, REPORT_TIME_WINDOW.TRAILING_3_CYCLES, REPORT_TIME_WINDOW.TRAILING_6_CYCLES, REPORT_TIME_WINDOW.YEAR_TO_DATE]),
          groupBy: z.array(z.enum([REPORT_GROUP_BY.GROUP_ID, REPORT_GROUP_BY.PAID_BY, REPORT_GROUP_BY.CATEGORY, REPORT_GROUP_BY.CYCLE_SLUG, REPORT_GROUP_BY.SPLIT_METHOD, REPORT_GROUP_BY.IS_LOCKED])).max(REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS).refine((items) => new Set(items).size === items.length),
          metrics: z.array(z.enum([REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT, REPORT_METRIC.AVG_AMOUNT, REPORT_METRIC.MAX_EXPENSE_DATE])).max(4).refine((items) => new Set(items).size === items.length),
          filters: z.object({
            categories: z.array(z.string().min(1)).optional(),
            paidByIds: z.array(z.uuid()).optional(),
            splitMethods: z.array(z.enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES])).optional(),
            isLocked: z.boolean().nullable().optional(),
            search: z.string().max(200).optional(),
          }),
          sort: z.object({
            field: z.enum([REPORT_SORT_FIELD.EXPENSE_DATE, REPORT_SORT_FIELD.AMOUNT_CENTS, REPORT_SORT_FIELD.CATEGORY, REPORT_SORT_FIELD.DESCRIPTION, REPORT_SORT_FIELD.CYCLE_SLUG, REPORT_SORT_FIELD.SPLIT_METHOD, REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY, REPORT_SORT_FIELD.SUM_AMOUNT, REPORT_SORT_FIELD.COUNT, REPORT_SORT_FIELD.AVG_AMOUNT, REPORT_SORT_FIELD.MAX_EXPENSE_DATE]),
            direction: z.enum([REPORT_SORT_DIRECTION.ASC, REPORT_SORT_DIRECTION.DESC]),
          }),
          kpis: z.array(z.enum([REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.TOP_SPENDER, REPORT_KPI_KEY.LOCK_COVERAGE])).max(REPORT_TEMPLATE_LIMITS.MAX_KPI_CARDS).refine((items) => new Set(items).size === items.length),
        })
        .refine((spec) => spec.groupBy.length === 0 || spec.metrics.length >= 1),
    }),
    rawInput,
  );
  if (request.groupId) {
    try {
      await groupMembersService.getByGroupAndUser(request.groupId, userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
      }
      throw err;
    }
  }
  return executeLiveReportQuery(
    userId,
    request.spec,
    {
      groupId: request.groupId,
      cycleSlug: request.cycleSlug,
      page: request.page,
      pageSize: request.pageSize,
      exportAll: Boolean(request.export),
    },
    {
      getByGroupAndUser: groupMembersService.getByGroupAndUser,
      listMembersByUser: groupMembersService.listByUser,
      listGroupsByIds: reportsService.listGroupsByIds,
      listUsersByIds: usersService.listByIds,
      runExpenseReportQuery: transactionsService.runExpenseReportQuery,
    },
  );
}

export const reportsController = { preview, runTemplateReadOnly, runTemplateExplicit, executeUnsaved };
