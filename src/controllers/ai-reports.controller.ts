import { z } from "zod";
import type { AiBuilderChatRequest, AiBuilderChatResponse, AiLivePreviewRequest, AiQuickChatRequest, AiQuickChatResponse } from "@/dto/ai-reports";
import { ReportSpecResource } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import { getDefaultAnchorCycleSlug } from "@/lib/transform/report-time-window";
import { parseInput } from "@/lib/validation";
import { aiReportsService } from "@/services/ai-reports.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import {
  AI_CHAT_ROLE, AI_CHAT_STATUS, AI_REPORT_LIMITS, GROUP_MEMBER_ERROR_CODES, REPORT_DATASET,
  REPORT_GROUP_BY, REPORT_KPI_KEY, REPORT_METRIC, REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD, REPORT_TEMPLATE_LIMITS, REPORT_TIME_WINDOW, SPLIT_METHOD,
} from "@/types";

async function createChatTurn(rawInput: unknown): Promise<AiBuilderChatResponse> {
  const userId = await sessionService.getUserId();
  const request: AiBuilderChatRequest = parseInput(
    z.object({
      messages: z.array(z.object({ role: z.enum([AI_CHAT_ROLE.USER, AI_CHAT_ROLE.ASSISTANT]), content: z.string().trim().min(1).max(AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH) })).min(1).max(AI_REPORT_LIMITS.MAX_MESSAGES),
      currentSpec: z
        .object({
          schemaVersion: z.literal(1),
          dataset: z.enum([REPORT_DATASET.EXPENSE_REPORTS]),
          timeWindow: z.enum([REPORT_TIME_WINDOW.SINGLE_CYCLE, REPORT_TIME_WINDOW.TRAILING_3_CYCLES, REPORT_TIME_WINDOW.TRAILING_6_CYCLES, REPORT_TIME_WINDOW.YEAR_TO_DATE]),
          groupBy: z.array(z.enum([REPORT_GROUP_BY.GROUP_ID, REPORT_GROUP_BY.PAID_BY, REPORT_GROUP_BY.CATEGORY, REPORT_GROUP_BY.CYCLE_SLUG, REPORT_GROUP_BY.SPLIT_METHOD, REPORT_GROUP_BY.IS_LOCKED])).max(REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS).refine((items) => new Set(items).size === items.length),
          metrics: z.array(z.enum([REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT, REPORT_METRIC.AVG_AMOUNT, REPORT_METRIC.MAX_EXPENSE_DATE])).max(AI_REPORT_LIMITS.MAX_METRICS).refine((items) => new Set(items).size === items.length),
          filters: z.object({
            categories: z.array(z.string().min(1)).optional(),
            paidByIds: z.array(z.uuid()).optional(),
            splitMethods: z.array(z.enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES])).optional(),
            isLocked: z.boolean().nullable().optional(),
            search: z.string().max(AI_REPORT_LIMITS.MAX_SEARCH_LENGTH).optional(),
          }),
          sort: z.object({
            field: z.enum([REPORT_SORT_FIELD.EXPENSE_DATE, REPORT_SORT_FIELD.AMOUNT_CENTS, REPORT_SORT_FIELD.CATEGORY, REPORT_SORT_FIELD.DESCRIPTION, REPORT_SORT_FIELD.CYCLE_SLUG, REPORT_SORT_FIELD.SPLIT_METHOD, REPORT_SORT_FIELD.IS_LOCKED, REPORT_SORT_FIELD.CURRENCY, REPORT_SORT_FIELD.SUM_AMOUNT, REPORT_SORT_FIELD.COUNT, REPORT_SORT_FIELD.AVG_AMOUNT, REPORT_SORT_FIELD.MAX_EXPENSE_DATE]),
            direction: z.enum([REPORT_SORT_DIRECTION.ASC, REPORT_SORT_DIRECTION.DESC]),
          }),
          kpis: z.array(z.enum([REPORT_KPI_KEY.TOTAL_SPEND, REPORT_KPI_KEY.TOP_SPENDER, REPORT_KPI_KEY.LOCK_COVERAGE])).max(REPORT_TEMPLATE_LIMITS.MAX_KPI_CARDS).refine((items) => new Set(items).size === items.length),
        })
        .refine((spec) => spec.groupBy.length === 0 || spec.metrics.length >= 1)
        .nullable()
        .optional(),
      anchorCycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
    }),
    rawInput,
  );

  const recentMessages = request.messages.slice(-REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS);
  const anchorCycleSlug = request.anchorCycleSlug ?? getDefaultAnchorCycleSlug();
  const interpretation = await aiReportsService.interpretBuilderPrompt({
    messages: recentMessages,
    currentSpec: request.currentSpec ?? null,
    anchorCycleSlug,
    resolveEntities: aiReportsService.createEntityResolver(userId),
  });

  if (interpretation.status === AI_CHAT_STATUS.READY && interpretation.spec !== null) {
    const preview = generateSampleReportPreview(interpretation.spec, anchorCycleSlug);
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
        previewSummary: preview.summary,
        previewEntities: preview.entities,
      },
      meta: { isMock: true, truncated: false, totalCount: preview.rows.length, limit: preview.rows.length, lastSyncedAt: null },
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
      previewSummary: [],
      previewEntities: [],
    },
    meta: { isMock: true, truncated: false, totalCount: 0, limit: 0, lastSyncedAt: null },
  };
}

async function createLivePreview(rawInput: unknown): Promise<ReportExecutionResponse> {
  const userId = await sessionService.getUserId();
  const request: AiLivePreviewRequest = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      cycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().min(1).max(REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE).optional(),
      export: z.boolean().optional(),
      spec: z
        .object({
          schemaVersion: z.literal(1),
          dataset: z.enum([REPORT_DATASET.EXPENSE_REPORTS]),
          timeWindow: z.enum([REPORT_TIME_WINDOW.SINGLE_CYCLE, REPORT_TIME_WINDOW.TRAILING_3_CYCLES, REPORT_TIME_WINDOW.TRAILING_6_CYCLES, REPORT_TIME_WINDOW.YEAR_TO_DATE]),
          groupBy: z.array(z.enum([REPORT_GROUP_BY.GROUP_ID, REPORT_GROUP_BY.PAID_BY, REPORT_GROUP_BY.CATEGORY, REPORT_GROUP_BY.CYCLE_SLUG, REPORT_GROUP_BY.SPLIT_METHOD, REPORT_GROUP_BY.IS_LOCKED])).max(REPORT_TEMPLATE_LIMITS.MAX_GROUP_BY_DIMENSIONS).refine((items) => new Set(items).size === items.length),
          metrics: z.array(z.enum([REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT, REPORT_METRIC.AVG_AMOUNT, REPORT_METRIC.MAX_EXPENSE_DATE])).max(AI_REPORT_LIMITS.MAX_METRICS).refine((items) => new Set(items).size === items.length),
          filters: z.object({
            categories: z.array(z.string().min(1)).optional(),
            paidByIds: z.array(z.uuid()).optional(),
            splitMethods: z.array(z.enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES])).optional(),
            isLocked: z.boolean().nullable().optional(),
            search: z.string().max(AI_REPORT_LIMITS.MAX_SEARCH_LENGTH).optional(),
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
      if (err instanceof RecordNotFoundError) throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
      throw err;
    }
  }

  return aiReportsService.executeLiveQuery(userId, request.spec, {
    groupId: request.groupId,
    cycleSlug: request.cycleSlug,
    page: request.page,
    pageSize: request.pageSize,
    exportAll: request.export === true,
  });
}

async function quickChat(rawInput: unknown): Promise<AiQuickChatResponse> {
  const userId = await sessionService.getUserId();
  const request: AiQuickChatRequest = parseInput(
    z.object({
      messages: z.array(z.object({ role: z.enum([AI_CHAT_ROLE.USER, AI_CHAT_ROLE.ASSISTANT]), content: z.string().trim().min(1).max(AI_REPORT_LIMITS.MAX_MESSAGE_LENGTH) })).min(1).max(AI_REPORT_LIMITS.MAX_MESSAGES),
      activeGroupId: z.uuid().nullable().optional(),
      anchorCycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
    }),
    rawInput,
  );
  if (request.activeGroupId) {
    try {
      await groupMembersService.getByGroupAndUser(request.activeGroupId, userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
      throw err;
    }
  }

  const recentMessages = request.messages.slice(-REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS);
  const anchorCycleSlug = request.anchorCycleSlug ?? getDefaultAnchorCycleSlug();
  const interpretation = await aiReportsService.interpretQuickChatPrompt({
    messages: recentMessages,
    activeGroupId: request.activeGroupId ?? null,
    anchorCycleSlug,
    resolveEntities: aiReportsService.createEntityResolver(userId),
  });

  if (interpretation.status === AI_CHAT_STATUS.READY && interpretation.spec !== null) {
    const effectiveGroupId = interpretation.scopeOverride?.groupId ?? request.activeGroupId ?? undefined;
    if (effectiveGroupId && effectiveGroupId !== request.activeGroupId) {
      try {
        await groupMembersService.getByGroupAndUser(effectiveGroupId, userId);
      } catch (err) {
        if (err instanceof RecordNotFoundError) throw new AccessDeniedError({ code: GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED });
        throw err;
      }
    }
    const effectiveCycleSlug = interpretation.scopeOverride?.cycleSlug ?? anchorCycleSlug;
    const execution = await aiReportsService.executeLiveQuery(userId, interpretation.spec, {
      groupId: effectiveGroupId,
      cycleSlug: effectiveCycleSlug,
      page: 1,
      pageSize: REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
      exportAll: false,
    });

    return {
      data: {
        status: interpretation.status,
        assistantMessage: interpretation.assistantMessage,
        suggestedName: interpretation.suggestedName,
        suggestedDescription: interpretation.suggestedDescription,
        spec: ReportSpecResource.from(interpretation.spec),
        scopeOverride: interpretation.scopeOverride,
        resolvedEntities: interpretation.resolvedEntities,
        clarificationCandidates: interpretation.clarificationCandidates,
        columns: execution.data.columns,
        rows: execution.data.rows,
        filters: execution.data.filters,
        summary: execution.data.summary,
        entities: execution.data.entities,
      },
      meta: {
        isMock: false,
        truncated: execution.meta?.truncated ?? false,
        totalCount: execution.meta?.totalCount ?? 0,
        limit: REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
        ...(effectiveGroupId ? { groupId: effectiveGroupId } : {}),
        cycleSlug: effectiveCycleSlug,
        lastSyncedAt: execution.meta?.lastSyncedAt ?? null,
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
      scopeOverride: interpretation.scopeOverride,
      resolvedEntities: interpretation.resolvedEntities,
      clarificationCandidates: interpretation.clarificationCandidates,
      columns: [],
      rows: [],
      filters: [],
      summary: [],
      entities: [],
    },
    meta: {
      isMock: false,
      truncated: false,
      totalCount: 0,
      limit: REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
      ...(request.activeGroupId ? { groupId: request.activeGroupId } : {}),
      cycleSlug: anchorCycleSlug,
      lastSyncedAt: null,
    },
  };
}

export const aiReportsController = { createChatTurn, createLivePreview, quickChat };
