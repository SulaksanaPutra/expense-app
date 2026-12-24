import type { AssistantChatEntry, ChatEntry } from "@/utils/ai-helper-ui-types";
import {
  HELPER_RESPONSE_SOURCE,
  type sendHelperChatMessage,
} from "./ai-helper-client";
import {
  hydrateGuidedFlow,
  type GuidedFlowPromptMeta,
  type GuidedFlowSession,
} from "./ai-helper-guided-flow";
import {
  isGuidedFlowAction,
  parseGuidedFormValuesJson,
} from "./ai-helper-handoff";
import type {
  InspectedTargetInfo,
  explainInspectedElement,
} from "./ai-helper-inspector";

export function buildAssistantChatEntry(
  reqSeq: number,
  resource: AssistantChatEntry["resource"],
  responseSource: AssistantChatEntry["responseSource"],
): AssistantChatEntry {
  return {
    id: `assistant-${reqSeq}`,
    role: "assistant",
    resource,
    responseSource,
    proposalStatus:
      resource.kind === "ACTION_PROPOSAL" ? "READY" : undefined,
    proposalError: null,
  };
}

export function patchProposalChatEntries(
  prev: ChatEntry[],
  entryId: string,
  proposalStatus: NonNullable<AssistantChatEntry["proposalStatus"]>,
  proposalError: string | null = null,
): ChatEntry[] {
  return prev.map((entry) =>
    entry.id === entryId && entry.role === "assistant"
      ? { ...entry, proposalStatus, proposalError }
      : entry,
  );
}

export function buildInspectChatEntries(params: {
  reqSeq: number;
  userEntryId: string;
  info: InspectedTargetInfo;
  explanation: ReturnType<typeof explainInspectedElement>;
  previewImageDataUrl: string | null;
  priorSession: GuidedFlowSession | null;
  priorMeta: GuidedFlowPromptMeta | null;
}): ChatEntry[] {
  const {
    reqSeq,
    userEntryId,
    info,
    explanation,
    previewImageDataUrl,
    priorSession,
    priorMeta,
  } = params;
  return [
    {
      id: userEntryId,
      role: "user",
      content: `Explain ${explanation.title}`,
      previewLabel: explanation.title,
      previewSnippet: info.textSnippet,
      previewImageDataUrl,
      snapshot: {
        guidedSession: priorSession,
        guidedPromptMeta: priorMeta,
      },
    },
    buildAssistantChatEntry(
      reqSeq,
      {
        kind: "EXPLANATION",
        message: explanation.body,
        capabilities: [],
        followUpChips: [],
        actionProposal: null,
        actionPreviewFields: [],
        redirectProposal: null,
      },
      HELPER_RESPONSE_SOURCE.INTERNAL,
    ),
  ];
}

export function resolveGeminiGuidedHandoff(
  result: Extract<
    Awaited<ReturnType<typeof sendHelperChatMessage>>,
    { ok: true }
  >,
  effectiveSnapshot: Parameters<typeof hydrateGuidedFlow>[2],
): {
  nextSession: GuidedFlowSession | null;
  nextPromptMeta: GuidedFlowPromptMeta | null;
  resolvedReply: AssistantChatEntry["resource"] | null;
} {
  const handoff = result.data.guidedFormHandoff;
  const parsedValues =
    handoff && isGuidedFlowAction(handoff.action)
      ? parseGuidedFormValuesJson(handoff.valuesJson)
      : null;
  if (handoff && isGuidedFlowAction(handoff.action) && parsedValues) {
    const hydrated = hydrateGuidedFlow(
      handoff.action,
      parsedValues,
      effectiveSnapshot,
    );
    if (hydrated.nextSession && hydrated.promptMeta) {
      return {
        nextSession: hydrated.nextSession,
        nextPromptMeta: hydrated.promptMeta,
        resolvedReply: null,
      };
    }
    if (
      hydrated.reply.kind === "ACTION_PROPOSAL" &&
      hydrated.reply.actionProposal
    ) {
      return {
        nextSession: null,
        nextPromptMeta: null,
        resolvedReply: hydrated.reply,
      };
    }
  }
  return { nextSession: null, nextPromptMeta: null, resolvedReply: null };
}
