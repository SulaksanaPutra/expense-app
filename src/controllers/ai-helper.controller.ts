import { z } from "zod";
import {
  HelperChatResource,
  HelperStatusResource,
  type HelperActionProposalResource,
  type HelperChatResponse,
  type HelperEntityLookupOutput,
  type HelperEntityLookupRequest,
  type HelperRedirectProposalResource,
  type HelperStatusResponse,
} from "@/dto/ai-helper";
import type { DispatchContext } from "@/lib/api/dispatch";
import { getRouterHealthSnapshot } from "@/lib/api/gemini-model-router";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import { parseInput } from "@/lib/validation";
import { aiHelperService } from "@/services/ai-helper.service";
import { billingCyclesService } from "@/services/billing-cycles.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { usersService } from "@/services/users.service";
import {
  BILLING_CYCLE_STATUS,
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_CHAT_ROLE,
  HELPER_ENTITY_KIND,
  HELPER_GEMINI_CONFIG,
  HELPER_INTENT_PATTERN_SOURCE,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_PROPOSAL_REJECT_REASON,
  HELPER_REGEX_FLAGS,
  HELPER_RESPONSE_KIND,
  HELPER_RESPONSE_SOURCE,
  HELPER_STATUS_REASON,
  MEMBER_ROLE,
  SETTLEMENT_HANDLE_PROVIDER,
  SETTLEMENT_STATUS,
} from "@/types";
import {
  HELPER_ACTION_REGISTRY,
  isDangerZoneAction,
} from "@/utils/ai-helper-action-registry";
import {
  HELPER_PAGE_REGISTRY,
  buildHelperRedirectProposal,
  type HelperPageRegistryEntry,
} from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

function buildExplanationResponse(
  pageEntry: HelperPageRegistryEntry,
  message: string,
  followUpChips: readonly string[] = pageEntry.quickChips,
): HelperChatResponse {
  return {
    data: HelperChatResource.from({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message,
      capabilities: [...pageEntry.capabilities],
      followUpChips: [...followUpChips],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
    }),
  };
}

async function status(): Promise<HelperStatusResponse> {
  await authSession.getUserId();
  const hasKey = Boolean(process.env[HELPER_GEMINI_CONFIG.API_KEY_ENV]?.trim());
  if (!hasKey) {
    return {
      data: HelperStatusResource.from({
        liveAvailable: false,
        reason: HELPER_STATUS_REASON.MISSING_API_KEY,
      }),
    };
  }
  const health = getRouterHealthSnapshot();
  if (!health.isAnyModelAvailable) {
    return {
      data: HelperStatusResource.from({
        liveAvailable: false,
        reason: HELPER_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
      }),
    };
  }
  return {
    data: HelperStatusResource.from({
      liveAvailable: true,
      reason: HELPER_STATUS_REASON.OK,
    }),
  };
}

async function chat(
  rawInput: unknown,
  context?: DispatchContext,
): Promise<HelperChatResponse> {
  const userId = await authSession.getUserId();

  const helperChatRequestSchema = z
    .object({
      message: z.string().trim().min(1).max(HELPER_LIMITS.MAX_MESSAGE_LENGTH),
      pageSnapshot: z
        .object({
          pageId: z.enum([
            HELPER_PAGE_ID.DASHBOARD,
            HELPER_PAGE_ID.EXPENSES,
            HELPER_PAGE_ID.SPLIT_GROUPS,
            HELPER_PAGE_ID.SETTINGS,
          ]),
          pathname: z.string().trim().min(1).max(120),
          activeGroupId: z.uuid().nullable(),
          activeGroupName: z.string().trim().min(1).max(120).nullable(),
          activeGroupStatus: z
            .enum([
              GROUP_STATUS.ACTIVE,
              GROUP_STATUS.NEEDS_RATIO_UPDATE,
              GROUP_STATUS.ARCHIVED,
            ])
            .nullable(),
          currentUserRole: z
            .enum([MEMBER_ROLE.ADMIN, MEMBER_ROLE.MEMBER])
            .nullable(),
          cycleSlug: z
            .string()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
            .nullable(),
          currency: z
            .string()
            .trim()
            .regex(/^[A-Za-z]{3}$/)
            .transform((value: string): string => value.toUpperCase())
            .nullable(),
          isCycleLocked: z.boolean(),
          visibleKpis: z
            .array(
              z
                .object({
                  label: z.string().trim().min(1).max(80),
                  value: z.string().trim().min(1).max(120),
                })
                .strict(),
            )
            .max(8),
          activeFilterSummary: z.string().trim().max(200).nullable(),
          groups: z
            .array(
              z
                .object({
                  id: z.uuid(),
                  name: z.string().trim().min(1).max(120),
                  status: z.enum([
                    GROUP_STATUS.ACTIVE,
                    GROUP_STATUS.NEEDS_RATIO_UPDATE,
                    GROUP_STATUS.ARCHIVED,
                  ]),
                })
                .strict(),
            )
            .max(50)
            .optional(),
          expenses: z
            .array(
              z
                .object({
                  id: z.uuid(),
                  groupId: z.uuid().optional(),
                  description: z.string().trim().min(1).max(200),
                  amountCents: z.number().int(),
                })
                .strict(),
            )
            .max(50)
            .optional(),
          settlements: z
            .array(
              z
                .object({
                  id: z.uuid(),
                  groupId: z.uuid().optional(),
                  status: z.enum([
                    SETTLEMENT_STATUS.PENDING_CONFIRMATION,
                    SETTLEMENT_STATUS.CONFIRMED,
                  ]),
                  amountCents: z.number().int(),
                })
                .strict(),
            )
            .max(50)
            .optional(),
          settlementHandles: z
            .array(
              z
                .object({
                  id: z.uuid(),
                  handle: z.string().trim().min(1).max(120),
                  provider: z.enum([
                    SETTLEMENT_HANDLE_PROVIDER.VENMO,
                    SETTLEMENT_HANDLE_PROVIDER.ZELLE,
                    SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
                    SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
                    SETTLEMENT_HANDLE_PROVIDER.WISE,
                    SETTLEMENT_HANDLE_PROVIDER.REVOLUT,
                    SETTLEMENT_HANDLE_PROVIDER.BANK_TRANSFER,
                    SETTLEMENT_HANDLE_PROVIDER.CUSTOM,
                  ]),
                })
                .strict(),
            )
            .max(50)
            .optional(),
        })
        .strict(),
      history: z
        .array(
          z
            .object({
              role: z.enum([HELPER_CHAT_ROLE.USER, HELPER_CHAT_ROLE.ASSISTANT]),
              content: z.string().trim().min(1).max(2000),
            })
            .strict(),
        )
        .max(HELPER_LIMITS.MAX_HISTORY_TURNS),
      handoffContext: z
        .object({
          lastInspectedElement: z
            .object({
              label: z.string().trim().min(1).max(120),
              kind: z.string().trim().min(1).max(40),
              sectionTitle: z.string().trim().min(1).max(120).optional(),
              textSnippet: z
                .string()
                .trim()
                .max(HELPER_LIMITS.MAX_HANDOFF_TEXT_LENGTH)
                .optional(),
              explanation: z
                .string()
                .trim()
                .max(HELPER_LIMITS.MAX_HANDOFF_EXPLANATION_LENGTH)
                .optional(),
            })
            .strict()
            .nullable()
            .optional(),
          activeProposal: z
            .object({
              actionType: z.enum(HELPER_ACTION_TYPE),
              title: z.string().trim().min(1).max(120),
              payloadJson: z
                .string()
                .max(HELPER_LIMITS.MAX_HANDOFF_PAYLOAD_JSON_LENGTH),
              previewFields: z
                .array(
                  z
                    .object({
                      label: z.string().trim().min(1).max(80),
                      value: z
                        .string()
                        .trim()
                        .max(HELPER_LIMITS.MAX_HANDOFF_TEXT_LENGTH),
                    })
                    .strict(),
                )
                .max(HELPER_LIMITS.MAX_HANDOFF_PREVIEW_FIELDS),
              source: z
                .enum([
                  HELPER_RESPONSE_SOURCE.GEMINI,
                  HELPER_RESPONSE_SOURCE.INTERNAL,
                ])
                .optional(),
            })
            .strict()
            .nullable()
            .optional(),
          lastDeterministicSummary: z
            .string()
            .trim()
            .max(HELPER_LIMITS.MAX_HANDOFF_EXPLANATION_LENGTH)
            .nullable()
            .optional(),
        })
        .strict()
        .optional(),
    })
    .strict();

  const request = parseInput(helperChatRequestSchema, rawInput);

  const pageEntry = HELPER_PAGE_REGISTRY[request.pageSnapshot.pageId];
  const message = request.message.trim();
  const snapshot = request.pageSnapshot;

  const activeGroupId = snapshot.activeGroupId;
  let verifiedRole = snapshot.currentUserRole;
  let verifiedGroupStatus = snapshot.activeGroupStatus;
  let verifiedIsCycleLocked = false;
  if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
    const membership = await assertActiveGroupMember(
      async () => userId,
      (uid) => groupMembersService.getByGroupAndUser(activeGroupId, uid),
    );
    const [group, cycles] = await Promise.all([
      groupsService.getById(activeGroupId),
      snapshot.cycleSlug !== null
        ? billingCyclesService.listByGroup(activeGroupId)
        : null,
    ]);
    verifiedRole = membership.role;
    verifiedGroupStatus = group.status;
    if (snapshot.cycleSlug !== null && cycles !== null) {
      const cycleSlug = snapshot.cycleSlug;
      const matchingCycle = cycles.find((cycle) =>
        cycle.period_start.startsWith(cycleSlug),
      );
      verifiedIsCycleLocked =
        matchingCycle?.status === BILLING_CYCLE_STATUS.CLOSED;
    } else {
      verifiedIsCycleLocked = false;
    }
  }

  const serverVerifiedSnapshot = {
    ...snapshot,
    currentUserRole: verifiedRole,
    activeGroupStatus: verifiedGroupStatus,
    isCycleLocked: verifiedIsCycleLocked,
  };

  const dangerPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.DANGER_ZONE,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (isDangerZoneAction(message) || dangerPattern.test(message)) {
    return buildExplanationResponse(
      pageEntry,
      HELPER_MESSAGES.DANGER_ZONE_DECLINE,
    );
  }

  const reportPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.REPORT,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (reportPattern.test(message)) {
    return {
      data: HelperChatResource.from({
        kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
        message: HELPER_MESSAGES.REPORTS_REDIRECT_MESSAGE,
        capabilities: [...pageEntry.capabilities],
        followUpChips: [...pageEntry.quickChips],
        actionProposal: null,
        actionPreviewFields: [],
        redirectProposal: buildHelperRedirectProposal(
          HELPER_PAGE_ID.REPORTS,
          HELPER_MESSAGES.REPORTS_REDIRECT_REASON,
          {
            activeGroupId: snapshot.activeGroupId,
            cycleSlug: snapshot.cycleSlug,
          },
        ),
      }),
    };
  }

  const adminPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.ADMIN_ACTION,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (verifiedRole === MEMBER_ROLE.MEMBER && adminPattern.test(message)) {
    return buildExplanationResponse(
      pageEntry,
      HELPER_MESSAGES.ADMIN_ROLE_DECLINE,
    );
  }

  const mutationPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.MUTATION,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (
    verifiedGroupStatus === GROUP_STATUS.ARCHIVED &&
    snapshot.pageId !== HELPER_PAGE_ID.SETTINGS &&
    mutationPattern.test(message)
  ) {
    return buildExplanationResponse(
      pageEntry,
      HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE,
    );
  }

  const expenseEditPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.EXPENSE_EDIT,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  const expenseAdjustmentPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.EXPENSE_ADJUSTMENT,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (
    verifiedIsCycleLocked &&
    snapshot.pageId === HELPER_PAGE_ID.EXPENSES &&
    expenseEditPattern.test(message) &&
    !expenseAdjustmentPattern.test(message)
  ) {
    return buildExplanationResponse(
      pageEntry,
      HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE,
      [HELPER_MESSAGES.LOCKED_CHIP_ADJUST, HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN],
    );
  }

  const output = await aiHelperService.generateReply(
    {
      request: {
        ...request,
        pageSnapshot: serverVerifiedSnapshot,
      },
      ...(context?.signal ? { signal: context.signal } : {}),
    },
    async (
      query: HelperEntityLookupRequest,
    ): Promise<HelperEntityLookupOutput> => {
      if (query.entityKind === HELPER_ENTITY_KIND.GROUPS) {
        const searchTerm = query.search?.trim().toLowerCase() ?? "";
        const groups = snapshot.groups ?? [];
        const filtered =
          searchTerm.length > 0
            ? groups.filter((group) =>
                group.name.toLowerCase().includes(searchTerm),
              )
            : groups;
        return {
          entityKind: query.entityKind,
          items: filtered.slice(0, HELPER_LIMITS.ENTITY_LIMIT).map((group) => ({
            id: group.id,
            label: group.name,
            detail: group.status,
          })),
        };
      }

      if (query.entityKind === HELPER_ENTITY_KIND.MEMBERS) {
        const targetGroupId = query.groupId ?? snapshot.activeGroupId;
        if (!targetGroupId || targetGroupId === ALL_GROUPS_VALUE) {
          return { entityKind: query.entityKind, items: [] };
        }
        if (targetGroupId !== activeGroupId) {
          await assertActiveGroupMember(
            async () => userId,
            (uid) => groupMembersService.getByGroupAndUser(targetGroupId, uid),
          );
        }
        const result = await groupMembersService.listByGroup(targetGroupId, {
          page: 1,
          pageSize: HELPER_LIMITS.ENTITY_LIMIT,
        });
        const limited = result.members.slice(0, HELPER_LIMITS.ENTITY_LIMIT);
        const userIds = limited.map((member) => member.user_id);
        const users =
          userIds.length > 0 ? await usersService.listByIds(userIds) : [];
        const userById = new Map(users.map((user) => [user.id, user]));
        return {
          entityKind: query.entityKind,
          items: limited.map((member) => {
            const profile = userById.get(member.user_id);
            const fullName = profile?.full_name?.trim() ?? "";
            const email = profile?.email?.trim() ?? "";
            const label =
              fullName.length > 0
                ? fullName
                : email.length > 0
                  ? email
                  : member.user_id;
            return {
              id: member.user_id,
              label,
              detail: member.role,
            };
          }),
        };
      }

      if (query.entityKind === HELPER_ENTITY_KIND.EXPENSES) {
        const targetGroupId = query.groupId ?? snapshot.activeGroupId;
        const searchTerm = query.search?.trim().toLowerCase() ?? "";
        const expenses = snapshot.expenses ?? [];
        const filtered = expenses.filter((expense) => {
          if (
            targetGroupId &&
            targetGroupId !== ALL_GROUPS_VALUE &&
            expense.groupId &&
            expense.groupId !== targetGroupId
          ) {
            return false;
          }
          if (
            searchTerm.length > 0 &&
            !expense.description.toLowerCase().includes(searchTerm)
          ) {
            return false;
          }
          return true;
        });
        return {
          entityKind: query.entityKind,
          items: filtered
            .slice(0, HELPER_LIMITS.ENTITY_LIMIT)
            .map((expense) => ({
              id: expense.id,
              label: expense.description,
              detail: String(expense.amountCents),
            })),
        };
      }

      if (query.entityKind === HELPER_ENTITY_KIND.SETTLEMENTS) {
        const targetGroupId = query.groupId ?? snapshot.activeGroupId;
        if (!targetGroupId || targetGroupId === ALL_GROUPS_VALUE) {
          return { entityKind: query.entityKind, items: [] };
        }
        const settlements = snapshot.settlements ?? [];
        const filtered = settlements.filter(
          (settlement) =>
            !settlement.groupId || settlement.groupId === targetGroupId,
        );
        return {
          entityKind: query.entityKind,
          items: filtered
            .slice(0, HELPER_LIMITS.ENTITY_LIMIT)
            .map((settlement) => ({
              id: settlement.id,
              label: settlement.status,
              detail: String(settlement.amountCents),
            })),
        };
      }

      const searchTerm = query.search?.trim().toLowerCase() ?? "";
      const handles = snapshot.settlementHandles ?? [];
      const filteredHandles =
        searchTerm.length > 0
          ? handles.filter(
              (handle) =>
                handle.handle.toLowerCase().includes(searchTerm) ||
                handle.provider.toLowerCase().includes(searchTerm),
            )
          : handles;
      return {
        entityKind: query.entityKind,
        items: filteredHandles
          .slice(0, HELPER_LIMITS.ENTITY_LIMIT)
          .map((handle) => ({
            id: handle.id,
            label: handle.handle,
            detail: handle.provider,
          })),
      };
    },
  );

  if (
    output.kind === HELPER_RESPONSE_KIND.ACTION_PROPOSAL &&
    output.actionProposal
  ) {
    let parsedPayload: unknown = {};
    try {
      parsedPayload = JSON.parse(output.actionProposal.payloadJson);
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
    }
    const guardCheck = validateHelperActionProposal({
      currentPageId: snapshot.pageId,
      actionType: output.actionProposal.actionType,
      rawPayload: parsedPayload,
      previewFields: output.actionPreviewFields,
      activeGroupId: snapshot.activeGroupId,
      cycleSlug: snapshot.cycleSlug,
    });
    if (guardCheck.ok) {
      const validatedProposal: HelperActionProposalResource =
        guardCheck.proposal;
      const payloadObj =
        parsedPayload &&
        typeof parsedPayload === "object" &&
        !Array.isArray(parsedPayload)
          ? (parsedPayload as Record<string, unknown>)
          : null;
      const proposedGroupId =
        typeof payloadObj?.groupId === "string" ? payloadObj.groupId : null;
      if (proposedGroupId && proposedGroupId !== activeGroupId) {
        const proposedMembership = await assertActiveGroupMember(
          async () => userId,
          (uid) => groupMembersService.getByGroupAndUser(proposedGroupId, uid),
        );
        const entry = HELPER_ACTION_REGISTRY[validatedProposal.actionType];
        const targetCycleSlug =
          typeof payloadObj?.cycleSlug === "string"
            ? payloadObj.cycleSlug
            : typeof payloadObj?.expenseDate === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(payloadObj.expenseDate)
              ? payloadObj.expenseDate.slice(0, 7)
              : snapshot.cycleSlug;
        const [proposedGroup, proposedCycles] = await Promise.all([
          groupsService.getById(proposedGroupId),
          entry.blockedWhenLocked && targetCycleSlug !== null
            ? billingCyclesService.listByGroup(proposedGroupId)
            : null,
        ]);
        if (
          entry.requiresAdmin &&
          proposedMembership.role === MEMBER_ROLE.MEMBER
        ) {
          return buildExplanationResponse(
            pageEntry,
            HELPER_MESSAGES.ADMIN_ROLE_DECLINE,
          );
        }
        if (
          entry.blockedWhenArchived &&
          proposedGroup.status === GROUP_STATUS.ARCHIVED
        ) {
          return buildExplanationResponse(
            pageEntry,
            HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE,
          );
        }
        if (
          entry.blockedWhenLocked &&
          targetCycleSlug !== null &&
          proposedCycles !== null
        ) {
          const matchingCycle = proposedCycles.find((cycle) =>
            cycle.period_start.startsWith(targetCycleSlug),
          );
          if (matchingCycle?.status === BILLING_CYCLE_STATUS.CLOSED) {
            const isExpenses = snapshot.pageId === HELPER_PAGE_ID.EXPENSES;
            return buildExplanationResponse(
              pageEntry,
              isExpenses
                ? HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE
                : HELPER_MESSAGES.LOCKED_CYCLE_DECLINE,
              isExpenses
                ? [
                    HELPER_MESSAGES.LOCKED_CHIP_ADJUST,
                    HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN,
                  ]
                : pageEntry.quickChips,
            );
          }
        }
      }
      return {
        data: HelperChatResource.from({
          ...output,
          actionProposal: {
            actionType: validatedProposal.actionType,
            title: validatedProposal.title,
            targetMethod: validatedProposal.targetMethod,
            targetEndpoint: validatedProposal.targetEndpoint,
            confirmLabel: validatedProposal.confirmLabel,
            payloadJson: validatedProposal.payloadJson,
          },
          actionPreviewFields: validatedProposal.previewFields,
        }),
      };
    }
    if (guardCheck.reason === HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE) {
      const validatedRedirect: HelperRedirectProposalResource =
        guardCheck.redirectProposal;
      return {
        data: HelperChatResource.from({
          kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
          message: validatedRedirect.reason,
          capabilities: [...pageEntry.capabilities],
          followUpChips: [...pageEntry.quickChips],
          actionProposal: null,
          actionPreviewFields: [],
          redirectProposal: validatedRedirect,
        }),
      };
    }
    if (
      guardCheck.reason === HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE ||
      guardCheck.reason === HELPER_PROPOSAL_REJECT_REASON.UNKNOWN_ACTION
    ) {
      return buildExplanationResponse(
        pageEntry,
        HELPER_MESSAGES.DANGER_ZONE_DECLINE,
      );
    }
  }

  return { data: HelperChatResource.from(output) };
}

export const aiHelperController = {
  chat,
  status,
};
