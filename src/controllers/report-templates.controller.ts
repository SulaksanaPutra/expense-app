import { z } from "zod";
import {
  type CreateReportTemplateRequest,
  type CreateReportTemplateResponse,
  type DeleteReportTemplateResponse,
  type GetReportTemplateResponse,
  type ListReportTemplatesRequest,
  type ListReportTemplatesResponse,
  ReportTemplateResource,
  type UpdateReportTemplateRequest,
  type UpdateReportTemplateResponse,
} from "@/dto/report-templates";
import { buildPaginationMeta } from "@/lib/api/pagination";
import { parseInput } from "@/lib/validation";
import { reportTemplatesService } from "@/services/report-templates.service";
import { authSession } from "@/lib/auth/session";
import {
  AI_REPORT_LIMITS,
  BOOLEAN_STRING,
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
  REPORT_TEMPLATE_DEFAULTS,
  REPORT_TEMPLATE_LIMITS,
  REPORT_TEMPLATE_SORT,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
} from "@/types";

async function list(
  rawInput: unknown = {},
): Promise<ListReportTemplatesResponse> {
  const request: ListReportTemplatesRequest = parseInput(
    z
      .object({
        page: z.coerce.number().int().positive().optional(),
        pageSize: z.coerce
          .number()
          .int()
          .min(1)
          .max(REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE)
          .optional(),
        search: z.string().trim().max(120).optional(),
        pinned: z
          .union([
            z.boolean(),
            z
              .enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE])
              .transform((v: string): boolean => v === BOOLEAN_STRING.TRUE),
          ])
          .optional(),
        sort: z
          .enum([
            REPORT_TEMPLATE_SORT.RECENT,
            REPORT_TEMPLATE_SORT.NAME,
            REPORT_TEMPLATE_SORT.ROWS,
          ])
          .optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await authSession.getUserId();
  const result = await reportTemplatesService.list(userId, request);

  return {
    data: ReportTemplateResource.fromMany(result.templates),
    meta: {
      pagination: buildPaginationMeta(
        result.totalCount,
        request.page,
        request.pageSize,
        {
          defaultPageSize: 20,
          maxPageSize: REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE,
        },
      ),
      totalCount: result.totalCount,
    },
  };
}

async function get(rawInput: unknown): Promise<GetReportTemplateResponse> {
  const request = parseInput(z.object({ templateId: z.uuid() }), rawInput);
  const userId = await authSession.getUserId();
  const template = await reportTemplatesService.get(request.templateId, userId);

  return { data: ReportTemplateResource.from(template) };
}

async function create(
  rawInput: unknown,
): Promise<CreateReportTemplateResponse> {
  const request: CreateReportTemplateRequest = parseInput(
    z.object({
      name: z.string().trim().min(1).max(120),
      description: z.string().trim().max(500).nullable().optional(),
      isPinned: z.boolean().optional(),
      spec: z
        .object({
          schemaVersion: z.literal(1).optional().default(1),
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
            .refine(
              (items: readonly string[]): boolean =>
                new Set(items).size === items.length,
            )
            .default([]),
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
            .refine(
              (items: readonly string[]): boolean =>
                new Set(items).size === items.length,
            )
            .default([]),
          columns: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
          filters: z
            .object({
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
              categories: z
                .array(
                  z
                    .string()
                    .trim()
                    .min(1)
                    .max(AI_REPORT_LIMITS.MAX_CATEGORY_LENGTH),
                )
                .max(AI_REPORT_LIMITS.MAX_CATEGORIES)
                .optional(),
              paidByIds: z.array(z.uuid()).max(100).optional(),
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
              search: z.string().trim().max(200).optional(),
            })
            .strict()
            .default({}),
          filterControls: z
            .array(
              z
                .object({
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
                })
                .strict(),
            )
            .max(10)
            .default([]),
          sort: z
            .object({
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
            })
            .strict()
            .default({
              field: REPORT_SORT_FIELD.EXPENSE_DATE,
              direction: REPORT_SORT_DIRECTION.DESC,
            }),
          sorts: z
            .array(
              z
                .object({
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
                })
                .strict(),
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
        .strict()
        .refine(
          (spec): boolean =>
            spec.groupBy.length === 0 || spec.metrics.length >= 1,
        ),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  const created = await reportTemplatesService.create(userId, request);

  return { data: ReportTemplateResource.from(created) };
}

async function update(
  rawInput: unknown,
): Promise<UpdateReportTemplateResponse> {
  const request: UpdateReportTemplateRequest = parseInput(
    z
      .object({
        templateId: z.uuid(),
        name: z.string().trim().min(1).max(120).optional(),
        description: z.string().trim().max(500).nullable().optional(),
        isPinned: z.boolean().optional(),
        lastRunAt: z.iso.datetime().nullable().optional(),
        lastRunRowCount: z.number().int().min(0).nullable().optional(),
        spec: z
          .object({
            schemaVersion: z.literal(1).optional().default(1),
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
              .refine(
                (items: readonly string[]): boolean =>
                  new Set(items).size === items.length,
              )
              .default([]),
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
              .refine(
                (items: readonly string[]): boolean =>
                  new Set(items).size === items.length,
              )
              .default([]),
            columns: z
              .array(z.string().trim().min(1).max(40))
              .max(20)
              .optional(),
            filters: z
              .object({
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
                categories: z
                  .array(
                    z
                      .string()
                      .trim()
                      .min(1)
                      .max(AI_REPORT_LIMITS.MAX_CATEGORY_LENGTH),
                  )
                  .max(AI_REPORT_LIMITS.MAX_CATEGORIES)
                  .optional(),
                paidByIds: z.array(z.uuid()).max(100).optional(),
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
                search: z.string().trim().max(200).optional(),
              })
              .strict()
              .default({}),
            filterControls: z
              .array(
                z
                  .object({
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
                  })
                  .strict(),
              )
              .max(10)
              .default([]),
            sort: z
              .object({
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
              })
              .strict()
              .default({
                field: REPORT_SORT_FIELD.EXPENSE_DATE,
                direction: REPORT_SORT_DIRECTION.DESC,
              }),
            sorts: z
              .array(
                z
                  .object({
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
                  })
                  .strict(),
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
          .strict()
          .refine(
            (spec): boolean =>
              spec.groupBy.length === 0 || spec.metrics.length >= 1,
          )
          .optional(),
      })
      .refine(
        (data): boolean =>
          data.name !== undefined ||
          data.description !== undefined ||
          data.isPinned !== undefined ||
          data.spec !== undefined ||
          data.lastRunAt !== undefined ||
          data.lastRunRowCount !== undefined,
      ),
    rawInput,
  );

  const userId = await authSession.getUserId();
  const updated = await reportTemplatesService.update(
    request.templateId,
    userId,
    {
      name: request.name,
      description: request.description,
      isPinned: request.isPinned,
      spec: request.spec,
      lastRunAt: request.lastRunAt,
      lastRunRowCount: request.lastRunRowCount,
    },
  );

  return { data: ReportTemplateResource.from(updated) };
}

async function duplicate(
  rawInput: unknown,
): Promise<CreateReportTemplateResponse> {
  const request = parseInput(z.object({ templateId: z.uuid() }), rawInput);
  const userId = await authSession.getUserId();
  const existing = await reportTemplatesService.get(request.templateId, userId);
  const suffix = REPORT_TEMPLATE_DEFAULTS.COPY_SUFFIX;
  const copyName = `${existing.name.slice(0, 120 - suffix.length).trimEnd()}${suffix}`;
  const created = await reportTemplatesService.create(userId, {
    name: copyName,
    description: existing.description,
    isPinned: false,
    spec: existing.spec_json,
  });

  return { data: ReportTemplateResource.from(created) };
}

async function remove(
  rawInput: unknown,
): Promise<DeleteReportTemplateResponse> {
  const request = parseInput(z.object({ templateId: z.uuid() }), rawInput);
  const userId = await authSession.getUserId();
  const deleted = await reportTemplatesService.remove(
    request.templateId,
    userId,
  );

  return { data: { deletedTemplateId: deleted.id } };
}

export const reportTemplatesController = {
  list,
  get,
  create,
  update,
  duplicate,
  remove,
};
