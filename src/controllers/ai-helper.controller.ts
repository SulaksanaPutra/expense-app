import { z } from "zod";
import {
  HelperChatResource,
  type HelperActionProposalResource,
  type HelperChatResponse,
  type HelperEntityLookupOutput,
  type HelperEntityLookupRequest,
} from "@/dto/ai-helper";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { parseInput } from "@/lib/validation";
import { aiHelperService } from "@/services/ai-helper.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import {
  GROUP_STATUS,
  HELPER_CHAT_ROLE,
  HELPER_INTENT_PATTERN_SOURCE,
  HELPER_LIMITS,
  HELPER_MESSAGES,
  HELPER_PAGE_ID,
  HELPER_PROPOSAL_REJECT_REASON,
  HELPER_REGEX_FLAGS,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
} from "@/types";
import { isDangerZoneAction } from "@/utils/ai-helper-action-registry";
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

async function chat(rawInput: unknown): Promise<HelperChatResponse> {
  const userId = await sessionService.getUserId();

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
          currentUserRole: z.enum([MEMBER_ROLE.ADMIN, MEMBER_ROLE.MEMBER]).nullable(),
          cycleSlug: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable(),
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
    })
    .strict();

  const request = parseInput(helperChatRequestSchema, rawInput);

  const activeGroupId = request.pageSnapshot.activeGroupId;
  if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
    await assertActiveGroupMember(
      async () => userId,
      (uid) => groupMembersService.getByGroupAndUser(activeGroupId, uid),
    );
  }

  const pageEntry = HELPER_PAGE_REGISTRY[request.pageSnapshot.pageId];
  const message = request.message.trim();
  const snapshot = request.pageSnapshot;

  const dangerPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.DANGER_ZONE,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (isDangerZoneAction(message) || dangerPattern.test(message)) {
    return buildExplanationResponse(pageEntry, HELPER_MESSAGES.DANGER_ZONE_DECLINE);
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
          { activeGroupId: snapshot.activeGroupId, cycleSlug: snapshot.cycleSlug },
        ),
      }),
    };
  }

  const adminPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.ADMIN_ACTION,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (snapshot.currentUserRole === MEMBER_ROLE.MEMBER && adminPattern.test(message)) {
    return buildExplanationResponse(pageEntry, HELPER_MESSAGES.ADMIN_ROLE_DECLINE);
  }

  const mutationPattern = new RegExp(
    HELPER_INTENT_PATTERN_SOURCE.MUTATION,
    HELPER_REGEX_FLAGS.CASE_INSENSITIVE,
  );
  if (
    snapshot.activeGroupStatus === GROUP_STATUS.ARCHIVED &&
    snapshot.pageId !== HELPER_PAGE_ID.SETTINGS &&
    mutationPattern.test(message)
  ) {
    return buildExplanationResponse(pageEntry, HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE);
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
    snapshot.isCycleLocked &&
    snapshot.pageId === HELPER_PAGE_ID.EXPENSES &&
    expenseEditPattern.test(message) &&
    !expenseAdjustmentPattern.test(message)
  ) {
    return buildExplanationResponse(pageEntry, HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE, [
      HELPER_MESSAGES.LOCKED_CHIP_ADJUST,
      HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN,
    ]);
  }

  const output = await aiHelperService.generateReply(
    { request },
    (query: HelperEntityLookupRequest): Promise<HelperEntityLookupOutput> =>
      aiHelperService.resolveEntityLookup(query, {
        userId,
        activeGroupId: snapshot.activeGroupId,
        cycleSlug: snapshot.cycleSlug,
      }),
  );

  if (output.kind === HELPER_RESPONSE_KIND.ACTION_PROPOSAL && output.actionProposal) {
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
      const validatedProposal: HelperActionProposalResource = guardCheck.proposal;
      return {
        data: HelperChatResource.from({ ...output, actionPreviewFields: validatedProposal.previewFields }),
      };
    }
    if (guardCheck.reason === HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE) {
      return {
        data: HelperChatResource.from({
          kind: HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
          message: guardCheck.redirectProposal.reason,
          capabilities: [...pageEntry.capabilities],
          followUpChips: [...pageEntry.quickChips],
          actionProposal: null,
          actionPreviewFields: [],
          redirectProposal: guardCheck.redirectProposal,
        }),
      };
    }
    if (
      guardCheck.reason === HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE ||
      guardCheck.reason === HELPER_PROPOSAL_REJECT_REASON.UNKNOWN_ACTION
    ) {
      return buildExplanationResponse(pageEntry, HELPER_MESSAGES.DANGER_ZONE_DECLINE);
    }
  }

  return { data: HelperChatResource.from(output) };
}

export const aiHelperController = {
  chat,
};
