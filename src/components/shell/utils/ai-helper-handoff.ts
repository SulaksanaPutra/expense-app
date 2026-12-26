import type {
  HelperChatTurnRequest,
  HelperHandoffContextRequest,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import type {
  AssistantChatEntry,
  ChatEntry,
  GuidedFlowAction,
} from "@/utils/ai-helper-ui-types";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import {
  HELPER_CLIENT_MESSAGES,
  HELPER_FALLBACK_REASON,
  type HelperFallbackReason,
} from "./ai-helper-client";
import type { resolveAiHelperPageConfig } from "./ai-helper-config";
import type { InspectedTargetInfo } from "./ai-helper-inspector";

export const HELPER_UI_LIMITS = {
  MAX_HANDOFF_TEXT_LENGTH: 200,
  MAX_HANDOFF_EXPLANATION_LENGTH: 1000,
  MAX_HANDOFF_PREVIEW_FIELDS: 12,
  MAX_HANDOFF_PAYLOAD_JSON_LENGTH: 4000,
} as const;

const MAX_HISTORY_TURNS = 10;
const MAX_SNAPSHOT_ENTITIES = 50;
export const EXPLAIN_PAGE_TRIGGER_RE =
  /^(explain\s+this\s+page|inspect\s+this\s+page)$/i;

const GUIDED_FLOW_ACTION_SET = new Set<string>([
  "CREATE_EXPENSE",
  "CREATE_EXPENSE_ADJUSTMENT",
  "CREATE_GROUP",
  "ADD_SETTLEMENT_HANDLE",
  "UPDATE_USER_SETTINGS",
  "CONFIRM_SETTLEMENT",
  "EDIT_EXPENSE",
  "EDIT_GROUP",
  "EDIT_SETTLEMENT_HANDLE",
]);

export const EDITABLE_PROPOSAL_ACTION_TYPES = new Set<string>([
  "CREATE_EXPENSE",
  "ADD_EXPENSE_ADJUSTMENT",
  "CREATE_GROUP",
  "ADD_SETTLEMENT_HANDLE",
  "UPDATE_USER_SETTINGS",
  "CONFIRM_SETTLEMENT",
  "UPDATE_EXPENSE",
  "UPDATE_GROUP",
  "UPDATE_SETTLEMENT_HANDLE",
]);

export function isGuidedFlowAction(action: string): action is GuidedFlowAction {
  return GUIDED_FLOW_ACTION_SET.has(action);
}

export function truncateHandoffText(text: string, maxLength: number): string {
  return text.slice(0, maxLength);
}

export function parseGuidedFormValuesJson(
  valuesJson: string,
): Record<string, string> | null {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(valuesJson);
  } catch (parseErr) {
    console.warn("Failed to parse guidedFormHandoff valuesJson", parseErr);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "string") {
      return null;
    }
    result[key] = value;
  }
  return result;
}

export function getFallbackNotice(reason: HelperFallbackReason): string {
  switch (reason) {
    case HELPER_FALLBACK_REASON.OFFLINE:
      return HELPER_CLIENT_MESSAGES.INTERNAL_OFFLINE_NOTICE;
    case HELPER_FALLBACK_REASON.TIMEOUT:
      return HELPER_CLIENT_MESSAGES.INTERNAL_TIMEOUT_NOTICE;
    case HELPER_FALLBACK_REASON.NETWORK_ERROR:
      return HELPER_CLIENT_MESSAGES.INTERNAL_NETWORK_NOTICE;
    case HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE:
      return HELPER_CLIENT_MESSAGES.INTERNAL_UNAVAILABLE_NOTICE;
  }
}

const HANDOFF_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPENSE_ROW_TESTID_RE =
  /^expense-row-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function buildInspectedElementContext(
  info: InspectedTargetInfo,
  explanation: { title: string; body: string },
): NonNullable<HelperHandoffContextRequest["lastInspectedElement"]> {
  let expenseId =
    info.expenseId && HANDOFF_UUID_RE.test(info.expenseId.trim())
      ? info.expenseId.trim()
      : undefined;
  if (!expenseId) {
    for (const candidate of [info.testId, info.targetEl?.id]) {
      if (!candidate) continue;
      const match = EXPENSE_ROW_TESTID_RE.exec(candidate.trim());
      if (match?.[1]) {
        expenseId = match[1];
        break;
      }
    }
  }
  const groupId =
    info.groupId && HANDOFF_UUID_RE.test(info.groupId.trim())
      ? info.groupId.trim()
      : undefined;
  return {
    label: truncateHandoffText(explanation.title, 120),
    kind: truncateHandoffText(info.kind, 40),
    ...(info.sectionTitle
      ? { sectionTitle: truncateHandoffText(info.sectionTitle, 120) }
      : {}),
    ...(info.textSnippet
      ? {
          textSnippet: truncateHandoffText(
            info.textSnippet,
            HELPER_UI_LIMITS.MAX_HANDOFF_TEXT_LENGTH,
          ),
        }
      : {}),
    explanation: truncateHandoffText(
      explanation.body,
      HELPER_UI_LIMITS.MAX_HANDOFF_EXPLANATION_LENGTH,
    ),
    ...(expenseId ? { expenseId } : {}),
    ...(groupId ? { groupId } : {}),
  };
}

export function buildActiveProposalContext(
  activeProposalEntry: AssistantChatEntry | null,
): NonNullable<HelperHandoffContextRequest["activeProposal"]> | null {
  if (!activeProposalEntry || !activeProposalEntry.resource.actionProposal) {
    return null;
  }
  const proposal = activeProposalEntry.resource.actionProposal;
  return {
    actionType: proposal.actionType,
    title: truncateHandoffText(proposal.title, 120),
    payloadJson: truncateHandoffText(
      proposal.payloadJson,
      HELPER_UI_LIMITS.MAX_HANDOFF_PAYLOAD_JSON_LENGTH,
    ),
    previewFields: activeProposalEntry.resource.actionPreviewFields
      .slice(0, HELPER_UI_LIMITS.MAX_HANDOFF_PREVIEW_FIELDS)
      .map((field) => ({
        label: truncateHandoffText(field.label, 80),
        value: truncateHandoffText(
          field.value,
          HELPER_UI_LIMITS.MAX_HANDOFF_TEXT_LENGTH,
        ),
      })),
    source: activeProposalEntry.responseSource,
  };
}

export function buildHandoffContext(params: {
  lastInspectedElement: NonNullable<
    HelperHandoffContextRequest["lastInspectedElement"]
  > | null;
  activeProposal: NonNullable<
    HelperHandoffContextRequest["activeProposal"]
  > | null;
  lastDeterministicSummary: string | null;
}): HelperHandoffContextRequest | undefined {
  const { lastInspectedElement, activeProposal, lastDeterministicSummary } =
    params;
  if (!lastInspectedElement && !activeProposal && !lastDeterministicSummary) {
    return undefined;
  }
  return {
    ...(lastInspectedElement ? { lastInspectedElement } : {}),
    ...(activeProposal ? { activeProposal } : {}),
    ...(lastDeterministicSummary ? { lastDeterministicSummary } : {}),
  };
}

export function buildHistoryTurns(
  messages: ChatEntry[],
): HelperChatTurnRequest[] {
  return messages
    .map<HelperChatTurnRequest>((entry) =>
      entry.role === "user"
        ? { role: "user", content: entry.content }
        : { role: "assistant", content: entry.resource.message },
    )
    .slice(-MAX_HISTORY_TURNS);
}

export function buildShellGroupSummaries(
  groups: ReadonlyArray<{
    id: string;
    name: string;
    status: NonNullable<HelperPageSnapshotRequest["groups"]>[number]["status"];
  }>,
): NonNullable<HelperPageSnapshotRequest["groups"]> {
  return groups
    .filter((group) => group.name.trim().length > 0)
    .slice(0, MAX_SNAPSHOT_ENTITIES)
    .map((group) => ({
      id: group.id,
      name: group.name.trim(),
      status: group.status,
    }));
}

export function buildEffectiveSnapshot(params: {
  pageConfig: ReturnType<typeof resolveAiHelperPageConfig>;
  snapshot: HelperPageSnapshotRequest | null;
  shellGroupSummaries: NonNullable<HelperPageSnapshotRequest["groups"]>;
  activeGroupId: string;
  activeGroup: {
    name?: string | null;
    status?: HelperPageSnapshotRequest["activeGroupStatus"];
    currentUserRole?: HelperPageSnapshotRequest["currentUserRole"];
    baseCurrency?: string | null;
  } | null;
  cycle: string;
  user: {
    displayCurrency?: string | null;
    baseCurrency?: string | null;
  } | null;
}): HelperPageSnapshotRequest | null {
  const {
    pageConfig,
    snapshot,
    shellGroupSummaries,
    activeGroupId,
    activeGroup,
    cycle,
    user,
  } = params;
  if (!pageConfig) return null;
  if (
    snapshot &&
    snapshot.pageId === pageConfig.pageId &&
    snapshot.pathname === pageConfig.pathname
  ) {
    return snapshot.groups
      ? snapshot
      : { ...snapshot, groups: shellGroupSummaries };
  }
  const normalizedGroupId =
    !activeGroupId || activeGroupId === ALL_GROUPS_VALUE ? null : activeGroupId;
  return {
    pageId: pageConfig.pageId,
    pathname: pageConfig.pathname,
    activeGroupId: normalizedGroupId,
    activeGroupName: activeGroup?.name ?? null,
    activeGroupStatus: activeGroup?.status ?? null,
    currentUserRole: activeGroup?.currentUserRole ?? null,
    cycleSlug: cycle || null,
    currency:
      activeGroup?.baseCurrency ??
      user?.displayCurrency ??
      user?.baseCurrency ??
      null,
    isCycleLocked: false,
    visibleKpis: [],
    activeFilterSummary: null,
    groups: shellGroupSummaries,
  };
}
