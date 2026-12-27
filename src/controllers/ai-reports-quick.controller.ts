import { z } from "zod";
import {
  AiReportStatusResource,
  type AiQuickChatRequest,
  type AiQuickChatResponse,
  type AiReportStatusResponse,
} from "@/dto/ai-reports";
import { ReportSpecResource } from "@/dto/report-templates";
import type { DispatchContext } from "@/lib/api/dispatch";
import { getLlmHealthSnapshot, isLlmConfigured } from "@/lib/llm";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import {
  createActiveMembershipLoader,
  createReportEntityResolver,
} from "@/lib/transform/hydration";
import { executeLiveReportQuery } from "@/lib/transform/report-live-execution";
import { getDefaultAnchorCycleSlug } from "@/lib/transform/report-time-window";
import { parseInput } from "@/lib/validation";
import { formatQuickReportSummary } from "@/utils/report-summary";
import { aiReportsQuickService } from "@/services/ai-reports-quick.service";
import { groupMembersService } from "@/services/group-members.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  AI_CHAT_ROLE,
  AI_CHAT_STATUS,
  AI_REPORT_LIMITS,
  AI_REPORT_STATUS_REASON,
  COMMON_DEFAULT,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_STATUS,
  REPORT_ENTITY_TYPE,
  REPORT_TEMPLATE_LIMITS,
  type Group,
} from "@/types";

async function quickChat(
  rawInput: unknown,
  context?: DispatchContext,
): Promise<AiQuickChatResponse> {
  const userId = await authSession.getUserId();
  const request: AiQuickChatRequest = parseInput(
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
      activeGroupId: z.uuid().nullable().optional(),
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
  if (request.activeGroupId) {
    const activeGroupId = request.activeGroupId;
    try {
      await assertActiveGroupMember(
        async () => userId,
        (uid) => groupMembersService.getByGroupAndUser(activeGroupId, uid),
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

  const anchorCycleSlug = request.anchorCycleSlug ?? getDefaultAnchorCycleSlug();
  const resolveEntities = createReportEntityResolver(
    userId,
    MEMBER_STATUS.ACTIVE,
    REPORT_ENTITY_TYPE.GROUP,
    REPORT_TEMPLATE_LIMITS.MAX_ENTITY_RESOLUTION_CANDIDATES,
    request.groups,
    createActiveMembershipLoader(userId, MEMBER_STATUS.ACTIVE, groupMembersService.listByUser),
    groupMembersService.listByGroups,
    usersService.listByIds,
  );
  const interpretation = await aiReportsQuickService.interpretQuickChatPrompt({
    messages: request.messages.slice(-REPORT_TEMPLATE_LIMITS.MAX_CHAT_TURNS),
    activeGroupId: request.activeGroupId ?? null,
    anchorCycleSlug,
    resolveEntities,
    ...(context?.signal ? { signal: context.signal } : {}),
  });

  if (
    interpretation.status === AI_CHAT_STATUS.READY &&
    interpretation.spec !== null
  ) {
    const effectiveGroupId =
      interpretation.scopeOverride?.groupId ??
      request.activeGroupId ??
      undefined;
    if (effectiveGroupId && effectiveGroupId !== request.activeGroupId) {
      try {
        await assertActiveGroupMember(
          async () => userId,
          (uid) => groupMembersService.getByGroupAndUser(effectiveGroupId, uid),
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
    const effectiveCycleSlug =
      interpretation.scopeOverride?.cycleSlug ?? anchorCycleSlug;
    const execution = await executeLiveReportQuery(
      userId,
      interpretation.spec,
      {
        groupId: effectiveGroupId,
        cycleSlug: effectiveCycleSlug,
        page: 1,
        pageSize: REPORT_TEMPLATE_LIMITS.MAX_QUICK_CHAT_ROWS,
        exportAll: false,
      },
      {
        getByGroupAndUser: groupMembersService.getByGroupAndUser,
        listMembersByUser: groupMembersService.listByUser,
        ...(request.groups
          ? {
              listGroupsByIds: async (
                ids: string[],
              ): Promise<
                Array<Pick<Group, "id" | "name" | "status" | "base_currency">>
              > =>
                request
                  .groups!.filter((g) => ids.includes(g.id))
                  .map((g) => ({
                    id: g.id,
                    name: g.name,
                    status: g.status,
                    base_currency: g.baseCurrency ?? COMMON_DEFAULT.CURRENCY,
                  })),
            }
          : {}),
        listUsersByIds: usersService.listByIds,
        runExpenseReportQuery: transactionsService.runExpenseReportQuery,
      },
    );

    const groundedSummary = formatQuickReportSummary({
      rows: execution.data.rows,
      totalCount: execution.meta?.totalCount ?? execution.data.rows.length,
      cycleSlug: effectiveCycleSlug,
      timeWindow: interpretation.spec.timeWindow,
      entities: execution.data.entities,
      groupBy: interpretation.spec.groupBy,
      filterCategories: interpretation.spec.filters.categories,
      sortField: interpretation.spec.sort.field,
      sortDirection: interpretation.spec.sort.direction,
    });
    const groundedMessage = groundedSummary;

    return {
      data: {
        status: interpretation.status,
        assistantMessage: groundedMessage,
        suggestedName: interpretation.suggestedName,
        suggestedDescription: interpretation.suggestedDescription,
        spec: ReportSpecResource.from(interpretation.spec),
        scopeOverride: interpretation.scopeOverride,
        resolvedEntities: interpretation.resolvedEntities,
        clarificationCandidates: interpretation.clarificationCandidates,
        columns: execution.data.columns,
        rows: execution.data.rows,
        filters: execution.data.filters,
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

async function status(): Promise<AiReportStatusResponse> {
  await authSession.getUserId();
  const hasKey = isLlmConfigured();
  if (!hasKey) {
    return {
      data: AiReportStatusResource.from({
        liveAvailable: false,
        reason: AI_REPORT_STATUS_REASON.MISSING_API_KEY,
      }),
    };
  }
  const health = getLlmHealthSnapshot();
  if (!health.isAnyModelAvailable) {
    return {
      data: AiReportStatusResource.from({
        liveAvailable: false,
        reason: AI_REPORT_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
      }),
    };
  }
  return {
    data: AiReportStatusResource.from({
      liveAvailable: true,
      reason: AI_REPORT_STATUS_REASON.OK,
    }),
  };
}

export const aiReportsQuickController = {
  quickChat,
  status,
};
