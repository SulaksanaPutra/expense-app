import { z } from "zod";
import type {
  AiBuilderChatRequest,
  AiBuilderChatResponse,
  AiLivePreviewRequest,
} from "@/dto/ai-reports";
import { ReportSpecResource } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import type { DispatchContext } from "@/lib/api/dispatch";
import { aiReportsService } from "@/services/ai-reports.service";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import {
  createActiveMembershipLoader,
  createReportEntityResolver,
} from "@/lib/transform/hydration";
import { executeLiveReportQuery } from "@/lib/transform/report-live-execution";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import { getDefaultAnchorCycleSlug } from "@/lib/transform/report-time-window";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  AI_CHAT_ROLE,
  AI_CHAT_STATUS,
  AI_REPORT_LIMITS,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_STATUS,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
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
  type GroupMember,
} from "@/types";

async function createChatTurn(
  rawInput: unknown,
  context?: DispatchContext,
): Promise<AiBuilderChatResponse> {
  const userId = await authSession.getUserId();
  const request: AiBuilderChatRequest = parseInput(
    z.object({
      messages: z
        .array(
          z.object({
            role: z.enum([AI_CHAT_ROLE.USER, AI_CHAT_ROLE.ASSISTANT]),
            content: z
              .string()
              .trim()
              .min(1)
              .max(AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH),
          }),
        )
        .min(1)
        .max(AI_REPORT_LIMITS.MAX_MESSAGES),
      groupId: z.uuid().optional(),
      currentSpec: z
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
            .max(AI_REPORT_LIMITS.MAX_METRICS)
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
            search: z
              .string()
              .max(AI_REPORT_LIMITS.MAX_SEARCH_LENGTH)
              .optional(),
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
        .refine((spec) => spec.groupBy.length === 0 || spec.metrics.length >= 1)
        .nullable()
        .optional(),
      anchorCycleSlug: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional(),
      groups: z
        .array(
          z.object({
            id: z.uuid(),
            name: z.string().trim().min(1).max(120),
            status: z.enum([
              GROUP_STATUS.ACTIVE,
              GROUP_STATUS.NEEDS_RATIO_UPDATE,
              GROUP_STATUS.ARCHIVED,
            ]),
            baseCurrency: z.string().trim().min(1).max(10).optional(),
          }),
        )
        .max(200)
        .optional(),
    }),
    rawInput,
  );

  const targetGroupId = request.groupId;
  if (targetGroupId) {
    await assertActiveGroupMember(
      async () => userId,
      (uid) => groupMembersService.getByGroupAndUser(targetGroupId, uid),
    );
  }

  const recentMessages = request.messages.slice(
    -REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS,
  );
  const anchorCycleSlug =
    request.anchorCycleSlug ?? getDefaultAnchorCycleSlug();

  const getMemberships = createActiveMembershipLoader(userId, MEMBER_STATUS.ACTIVE, groupMembersService.listByUser);
  const resolveEntities = createReportEntityResolver(userId, MEMBER_STATUS.ACTIVE, REPORT_ENTITY_TYPE.GROUP, REPORT_TEMPLATE_LIMITS.MAX_ENTITY_RESOLUTION_CANDIDATES, request.groups, getMemberships, groupMembersService.listByGroups, usersService.listByIds);

  let allowedUserIds: Set<string> | undefined;
  if ((request.currentSpec?.filters.paidByIds?.length ?? 0) > 0) {
    const scopedGroupIds = targetGroupId
      ? [targetGroupId]
      : Array.from(new Set((await getMemberships()).map((m) => m.group_id)));
    const coMembers =
      scopedGroupIds.length > 0
        ? (
            (await loadOptionalRecord(() =>
              groupMembersService.listByGroups(scopedGroupIds),
            )) ?? []
          ).filter((m) => m.status === MEMBER_STATUS.ACTIVE)
        : [];
    allowedUserIds = new Set<string>([
      userId,
      ...coMembers.map((m) => m.user_id),
    ]);
  }

  const interpretation = await aiReportsService.interpretBuilderPrompt({
    messages: recentMessages,
    currentSpec: request.currentSpec ?? null,
    anchorCycleSlug,
    resolveEntities,
    ...(allowedUserIds ? { allowedUserIds } : {}),
    ...(context?.signal ? { signal: context.signal } : {}),
  });

  if (
    interpretation.status === AI_CHAT_STATUS.READY &&
    interpretation.spec !== null
  ) {
    const preview = generateSampleReportPreview(
      interpretation.spec,
      anchorCycleSlug,
    );
    return {
      data: {
        status: interpretation.status,
        assistantMessage: interpretation.assistantMessage,
        suggestedName: interpretation.suggestedName,
        suggestedDescription: interpretation.suggestedDescription,
        spec: ReportSpecResource.from(interpretation.spec),
        resolvedEntities: interpretation.resolvedEntities,
        clarificationCandidates: interpretation.clarificationCandidates,
        previewColumns: preview.columns,
        previewRows: preview.rows,
        previewFilters: preview.filters,
        previewEntities: preview.entities,
      },
      meta: {
        isMock: true,
        truncated: false,
        totalCount: preview.rows.length,
        limit: preview.rows.length,
        lastSyncedAt: null,
      },
    };
  }

  return {
    data: {
      status: interpretation.status,
      assistantMessage: interpretation.assistantMessage,
      suggestedName: interpretation.suggestedName,
      suggestedDescription: interpretation.suggestedDescription,
      spec: null,
      resolvedEntities: interpretation.resolvedEntities,
      clarificationCandidates: interpretation.clarificationCandidates,
      previewColumns: [],
      previewRows: [],
      previewFilters: [],
      previewEntities: [],
    },
    meta: {
      isMock: true,
      truncated: false,
      totalCount: 0,
      limit: 0,
      lastSyncedAt: null,
    },
  };
}

async function createLivePreview(
  rawInput: unknown,
): Promise<ReportExecutionResponse> {
  const userId = await authSession.getUserId();
  const request: AiLivePreviewRequest = parseInput(
    z.object({
      groupId: z.uuid().optional(),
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
      export: z.boolean().optional(),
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
            .max(AI_REPORT_LIMITS.MAX_METRICS)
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
            search: z
              .string()
              .max(AI_REPORT_LIMITS.MAX_SEARCH_LENGTH)
              .optional(),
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
      groups: z
        .array(
          z.object({
            id: z.uuid(),
            name: z.string().trim().min(1).max(120),
            status: z.enum([
              GROUP_STATUS.ACTIVE,
              GROUP_STATUS.NEEDS_RATIO_UPDATE,
              GROUP_STATUS.ARCHIVED,
            ]),
            baseCurrency: z.string().trim().min(1).max(10).optional(),
          }),
        )
        .max(200)
        .optional(),
    }),
    rawInput,
  );
  let verifiedMembership: GroupMember | null = null;
  if (request.groupId) {
    const targetGroupId = request.groupId;
    try {
      verifiedMembership = await assertActiveGroupMember(
        async () => userId,
        (uid) => groupMembersService.getByGroupAndUser(targetGroupId, uid),
        GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
      );
    } catch (err) {
      if (err instanceof RecordNotFoundError)
        throw new AccessDeniedError({
          code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
        });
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
      exportAll: request.export === true,
      verifiedMembership,
    },
    {
      getByGroupAndUser: groupMembersService.getByGroupAndUser,
      listMembersByUser: groupMembersService.listByUser,
      listUsersByIds: usersService.listByIds,
      runExpenseReportQuery: transactionsService.runExpenseReportQuery,
    },
  );
}

export const aiReportsController = {
  createChatTurn,
  createLivePreview,
};
