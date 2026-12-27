"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type {
  HelperActionProposalResource,
  HelperHandoffContextRequest,
} from "@/dto/ai-helper";
import type {
  AssistantChatEntry,
  ChatEntry,
  UserChatEntry,
} from "@/utils/ai-helper-ui-types";
import { executeHelperActionProposal } from "../action-preview-card";
import { useActiveGroup } from "../active-group-context";
import type { ChatControllerMode } from "../ai-helper-chat-controller";
import { usePageSnapshot } from "../page-snapshot-context";
import {
  HELPER_CLIENT_MESSAGES,
  HELPER_FALLBACK_REASON,
  HELPER_RESPONSE_SOURCE,
  probeLiveAi,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperFallbackReason,
} from "../utils/ai-helper-client";
import type { AI_HELPER_PAGE_CONFIGS } from "../utils/ai-helper-config";
import {
  buildAssistantChatEntry,
  buildInspectChatEntries,
  patchProposalChatEntries,
  resolveGeminiGuidedHandoff,
} from "../utils/ai-helper-entry-builders";
import {
  hydrateFlowFromProposal,
  type GuidedFlowPromptMeta,
  type GuidedFlowSession,
} from "../utils/ai-helper-guided-flow";
import {
  EDITABLE_PROPOSAL_ACTION_TYPES,
  EXPLAIN_PAGE_TRIGGER_RE,
  HELPER_UI_LIMITS,
  buildActiveProposalContext,
  buildEffectiveSnapshot,
  buildHandoffContext,
  buildHistoryTurns,
  buildInspectedElementContext,
  buildShellGroupSummaries,
  truncateHandoffText,
} from "../utils/ai-helper-handoff";
import {
  captureElementPreview,
  explainInspectedElement,
  type InspectedTargetInfo,
} from "../utils/ai-helper-inspector";

export function useAiHelperSession({
  pageConfig,
  onFocusInput,
  enableInspect = true,
  onStartInspect,
  onEndInspect,
}: {
  pageConfig:
    | (typeof AI_HELPER_PAGE_CONFIGS)[keyof typeof AI_HELPER_PAGE_CONFIGS]
    | null;
  onFocusInput?: () => void;
  enableInspect?: boolean;
  onStartInspect?: () => void;
  onEndInspect?: () => void;
}) {
  const router = useRouter();
  const { groups, activeGroupId, activeGroup, cycle, user } = useActiveGroup();
  const { snapshot } = usePageSnapshot();
  const currentPathname = pageConfig?.pathname ?? "";

  const [isInspecting, setIsInspecting] = React.useState(false);
  const [trackedPathname, setTrackedPathname] = React.useState(currentPathname);
  const [trackedGroupId, setTrackedGroupId] = React.useState(activeGroupId);
  const [trackedCycle, setTrackedCycle] = React.useState(cycle);
  const [contextResetEpoch, setContextResetEpoch] = React.useState(0);
  const [messages, setMessages] = React.useState<ChatEntry[]>([]);
  const [draft, setDraft] = React.useState("");
  const [isSending, setIsSending] = React.useState(false);
  const [isReconnecting, setIsReconnecting] = React.useState(false);
  const [reconnectFeedback, setReconnectFeedback] = React.useState<
    string | null
  >(null);
  const [fallbackReason, setFallbackReason] =
    React.useState<HelperFallbackReason | null>(null);
  const [guidedSession, setGuidedSession] =
    React.useState<GuidedFlowSession | null>(null);
  const [guidedPromptMeta, setGuidedPromptMeta] =
    React.useState<GuidedFlowPromptMeta | null>(null);
  const [lastInspectedElement, setLastInspectedElement] =
    React.useState<NonNullable<
      HelperHandoffContextRequest["lastInspectedElement"]
    > | null>(null);
  const [lastDeterministicSummary, setLastDeterministicSummary] =
    React.useState<string | null>(null);
  const [errorBanner, setErrorBanner] = React.useState<{
    tone: "warning" | "error";
    title: string;
    description: string;
  } | null>(null);

  const requestSequenceRef = React.useRef(0);
  const activeAbortRef = React.useRef<AbortController | null>(null);
  const pendingRequestRef = React.useRef<{
    userEntryId: string;
    draftText: string;
    reqSeq: number;
  } | null>(null);

  const pathnameChanged = trackedPathname !== currentPathname;
  const groupSwitched =
    trackedGroupId !== activeGroupId &&
    trackedGroupId.length > 0 &&
    activeGroupId.length > 0;
  const cycleSwitched =
    trackedCycle !== cycle && trackedCycle.length > 0 && cycle.length > 0;

  if (
    pathnameChanged ||
    trackedGroupId !== activeGroupId ||
    trackedCycle !== cycle
  ) {
    setTrackedPathname(currentPathname);
    setTrackedGroupId(activeGroupId);
    setTrackedCycle(cycle);
    if (pathnameChanged || groupSwitched || cycleSwitched) {
      setContextResetEpoch((prev) => prev + 1);
      setMessages([]);
      setErrorBanner(null);
      setDraft("");
      setIsSending(false);
      setIsInspecting(false);
      setGuidedSession(null);
      setGuidedPromptMeta(null);
      setLastInspectedElement(null);
      setLastDeterministicSummary(null);
      setReconnectFeedback(null);
    }
  }

  const subscribeConnectivity = React.useCallback(() => {
    if (typeof window === "undefined") return () => {};
    const handleOnline = () => {
      resetHelperLiveCooldown();
      setFallbackReason(null);
      setReconnectFeedback(null);
    };
    const handleOffline = () =>
      setFallbackReason(HELPER_FALLBACK_REASON.OFFLINE);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);
  React.useSyncExternalStore(
    subscribeConnectivity,
    () => 0,
    () => 0,
  );

  const lastSyncedResetEpochRef = React.useRef(contextResetEpoch);

  const bindContextSync = React.useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      if (lastSyncedResetEpochRef.current === contextResetEpoch) return;
      lastSyncedResetEpochRef.current = contextResetEpoch;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      pendingRequestRef.current = null;
      requestSequenceRef.current += 1;
    },
    [contextResetEpoch],
  );

  const shellGroupSummaries = React.useMemo(
    () => buildShellGroupSummaries(groups),
    [groups],
  );

  const effectiveSnapshot = React.useMemo(
    () =>
      buildEffectiveSnapshot({
        pageConfig,
        snapshot,
        shellGroupSummaries,
        activeGroupId,
        activeGroup,
        cycle,
        user,
      }),
    [
      activeGroup,
      activeGroupId,
      cycle,
      pageConfig,
      shellGroupSummaries,
      snapshot,
      user,
    ],
  );

  const activeProposalEntry = React.useMemo(() => {
    const last = [...messages]
      .reverse()
      .find(
        (entry): entry is AssistantChatEntry =>
          entry.role === "assistant" &&
          entry.resource.kind === "ACTION_PROPOSAL" &&
          Boolean(entry.resource.actionProposal),
      );
    if (!last) return null;
    const status = last.proposalStatus ?? "READY";
    return status === "COMPLETED" || status === "CANCELLED" ? null : last;
  }, [messages]);

  const canEditInForm = Boolean(
    activeProposalEntry?.resource.actionProposal &&
    EDITABLE_PROPOSAL_ACTION_TYPES.has(
      activeProposalEntry.resource.actionProposal.actionType,
    ),
  );

  const controllerMode: ChatControllerMode = activeProposalEntry
    ? "CONFIRMATION"
    : guidedPromptMeta
      ? "GUIDED_FORM"
      : messages.length === 0
        ? "STARTER"
        : "CHAT";

  const resetSession = React.useCallback(() => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    pendingRequestRef.current = null;
    requestSequenceRef.current += 1;
    setIsInspecting(false);
    setMessages([]);
    setErrorBanner(null);
    setDraft("");
    setIsSending(false);
    setGuidedSession(null);
    setGuidedPromptMeta(null);
    setLastInspectedElement(null);
    setLastDeterministicSummary(null);
    setReconnectFeedback(null);
    setFallbackReason(null);
  }, []);

  const handleCancelRequest = React.useCallback(() => {
    const pending = pendingRequestRef.current;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    pendingRequestRef.current = null;
    requestSequenceRef.current += 1;
    setIsSending(false);
    setErrorBanner(null);
    if (pending) {
      setMessages((prev) =>
        prev.filter((entry) => entry.id !== pending.userEntryId),
      );
      setDraft((prev) =>
        prev.trim().length === 0 ? pending.draftText : prev,
      );
    }
    onFocusInput?.();
  }, [onFocusInput]);

  const handleEditInForm = React.useCallback(() => {
    if (
      !activeProposalEntry ||
      !activeProposalEntry.resource.actionProposal ||
      !effectiveSnapshot
    ) {
      return;
    }
    const proposal: HelperActionProposalResource = {
      ...activeProposalEntry.resource.actionProposal,
      previewFields: activeProposalEntry.resource.actionPreviewFields,
    };
    const hydrated = hydrateFlowFromProposal(proposal, effectiveSnapshot);
    if (!hydrated) return;

    const entryId = activeProposalEntry.id;
    const reqSeq = ++requestSequenceRef.current;
    setGuidedSession(hydrated.nextSession);
    setGuidedPromptMeta(hydrated.promptMeta);
    setLastDeterministicSummary(
      truncateHandoffText(
        hydrated.reply.message.trim(),
        HELPER_UI_LIMITS.MAX_HANDOFF_EXPLANATION_LENGTH,
      ) || null,
    );
    setMessages((prev) => [
      ...patchProposalChatEntries(prev, entryId, "CANCELLED"),
      buildAssistantChatEntry(
        reqSeq,
        hydrated.reply,
        HELPER_RESPONSE_SOURCE.INTERNAL,
      ),
    ]);
  }, [activeProposalEntry, effectiveSnapshot]);

  const handleInspectSelect = React.useCallback(
    (info: InspectedTargetInfo, previewDataUrl?: string | null) => {
      if (!effectiveSnapshot) {
        setIsInspecting(false);
        onEndInspect?.();
        return;
      }
      const explanation = explainInspectedElement(info, effectiveSnapshot);
      const reqSeq = ++requestSequenceRef.current;
      const userEntryId = `user-${reqSeq}`;
      const resolvedPreview =
        previewDataUrl !== undefined
          ? previewDataUrl
          : info.previewImageDataUrl;
      const priorSession = guidedSession;
      const priorMeta = guidedPromptMeta;
      setIsInspecting(false);
      onEndInspect?.();
      setGuidedSession(null);
      setGuidedPromptMeta(null);
      const builtInspectedContext = buildInspectedElementContext(
        info,
        explanation,
      );
      const matchedSnapshotExpense = builtInspectedContext.expenseId
        ? effectiveSnapshot.expenses?.find(
            (expense) => expense.id === builtInspectedContext.expenseId,
          )
        : undefined;
      const resolvedGroupIdCandidate =
        builtInspectedContext.groupId ??
        matchedSnapshotExpense?.groupId ??
        effectiveSnapshot.activeGroupId ??
        undefined;
      const resolvedGroupId =
        resolvedGroupIdCandidate &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          resolvedGroupIdCandidate,
        )
          ? resolvedGroupIdCandidate
          : undefined;
      setLastInspectedElement({
        ...builtInspectedContext,
        ...(builtInspectedContext.expenseId && resolvedGroupId
          ? { groupId: resolvedGroupId }
          : {}),
      });
      setMessages((prev) => [
        ...prev,
        ...buildInspectChatEntries({
          reqSeq,
          userEntryId,
          info,
          explanation,
          previewImageDataUrl: resolvedPreview ?? null,
          priorSession,
          priorMeta,
        }),
      ]);

      if (
        resolvedPreview === undefined &&
        info.targetEl &&
        info.targetEl !== document.body
      ) {
        void captureElementPreview(info.targetEl).then((captured) => {
          if (!captured || reqSeq !== requestSequenceRef.current) return;
          setMessages((prev) =>
            prev.map((entry) =>
              entry.id === userEntryId && entry.role === "user"
                ? { ...entry, previewImageDataUrl: captured }
                : entry,
            ),
          );
        });
      }
    },
    [effectiveSnapshot, guidedPromptMeta, guidedSession, onEndInspect],
  );

  const handleInspectCancel = React.useCallback(() => {
    setIsInspecting(false);
    onEndInspect?.();
  }, [onEndInspect]);

  const sendMessage = React.useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSending || !effectiveSnapshot) return;
      if (enableInspect && !guidedSession && EXPLAIN_PAGE_TRIGGER_RE.test(trimmed)) {
        setDraft("");
        setErrorBanner(null);
        onStartInspect?.();
        setIsInspecting(true);
        return;
      }

      activeAbortRef.current?.abort();
      const abortController = new AbortController();
      activeAbortRef.current = abortController;
      const reqSeq = ++requestSequenceRef.current;
      const userEntryId = `user-${reqSeq}`;
      pendingRequestRef.current = {
        userEntryId,
        draftText: trimmed,
        reqSeq,
      };
      const history = buildHistoryTurns(messages);
      const activeProposalContext =
        buildActiveProposalContext(activeProposalEntry);
      const handoffContext = buildHandoffContext({
        lastInspectedElement,
        activeProposal: activeProposalContext,
        lastDeterministicSummary,
      });

      const userSnapshot = { guidedSession, guidedPromptMeta };
      setMessages((prev) => [
        ...prev,
        {
          id: userEntryId,
          role: "user",
          content: trimmed,
          snapshot: userSnapshot,
        },
      ]);
      setDraft("");
      setErrorBanner(null);
      setIsSending(true);

      try {
        const result = await sendHelperChatMessage({
          request: {
            message: trimmed,
            pageSnapshot: effectiveSnapshot,
            history,
            ...(handoffContext ? { handoffContext } : {}),
          },
          guidedSession,
          signal: abortController.signal,
          ...(activeProposalContext ? { preferLiveForRetweak: true } : {}),
        });
        if (
          abortController.signal.aborted ||
          reqSeq !== requestSequenceRef.current
        ) {
          return;
        }
        if (!result.ok) {
          setErrorBanner({
            tone: result.tone,
            title: result.title,
            description: result.description,
          });
          return;
        }
        setFallbackReason(result.fallbackReason);
        setReconnectFeedback(null);

        if (result.responseSource === HELPER_RESPONSE_SOURCE.GEMINI) {
          const { nextSession, nextPromptMeta } = resolveGeminiGuidedHandoff(
            result,
            effectiveSnapshot,
          );
          setGuidedSession(nextSession);
          setGuidedPromptMeta(nextPromptMeta);
        } else {
          setGuidedSession(result.nextGuidedSession);
          setGuidedPromptMeta(result.guidedPromptMeta);
          setLastDeterministicSummary(
            truncateHandoffText(
              result.data.message.trim(),
              HELPER_UI_LIMITS.MAX_HANDOFF_EXPLANATION_LENGTH,
            ) || null,
          );
        }

        const isRetweakCancel =
          Boolean(activeProposalEntry) &&
          result.responseSource === HELPER_RESPONSE_SOURCE.INTERNAL &&
          result.data.kind === "EXPLANATION" &&
          result.data.message === "Cancelled. What would you like to do next?";

        const supersededProposalId =
          activeProposalEntry &&
          (result.data.kind === "ACTION_PROPOSAL" || isRetweakCancel)
            ? activeProposalEntry.id
            : null;

        setMessages((prev) => [
          ...(supersededProposalId
            ? patchProposalChatEntries(prev, supersededProposalId, "CANCELLED")
            : prev),
          buildAssistantChatEntry(reqSeq, result.data, result.responseSource),
        ]);
      } finally {
        if (activeAbortRef.current === abortController) {
          activeAbortRef.current = null;
        }
        if (pendingRequestRef.current?.reqSeq === reqSeq) {
          pendingRequestRef.current = null;
        }
        if (reqSeq === requestSequenceRef.current) setIsSending(false);
      }
    },
    [
      activeProposalEntry,
      effectiveSnapshot,
      enableInspect,
      guidedPromptMeta,
      guidedSession,
      isSending,
      lastDeterministicSummary,
      lastInspectedElement,
      messages,
      onStartInspect,
    ],
  );

  const handleRevertMessage = React.useCallback(
    (messageId: string) => {
      const idx = messages.findIndex(
        (entry) => entry.id === messageId && entry.role === "user",
      );
      if (idx < 0) return;
      const target = messages[idx] as UserChatEntry;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      pendingRequestRef.current = null;
      requestSequenceRef.current += 1;
      setIsSending(false);
      setErrorBanner(null);
      setMessages(messages.slice(0, idx));
      setGuidedSession(target.snapshot.guidedSession);
      setGuidedPromptMeta(target.snapshot.guidedPromptMeta);
      setDraft(target.content);
      onFocusInput?.();
    },
    [messages, onFocusInput],
  );

  const handleReconnect = React.useCallback(async () => {
    if (!effectiveSnapshot || isReconnecting) return;
    setIsReconnecting(true);
    setReconnectFeedback(null);
    try {
      const probe = await probeLiveAi(effectiveSnapshot);
      if (probe.ok) {
        setFallbackReason(null);
        setReconnectFeedback(null);
      } else {
        setFallbackReason(probe.reason);
        setReconnectFeedback(HELPER_CLIENT_MESSAGES.STILL_OFFLINE_LABEL);
      }
    } finally {
      setIsReconnecting(false);
    }
  }, [effectiveSnapshot, isReconnecting]);

  const handleCancelFlow = React.useCallback(() => {
    void sendMessage("cancel");
  }, [sendMessage]);

  const handleConfirmAction = React.useCallback(async () => {
    if (!activeProposalEntry || !activeProposalEntry.resource.actionProposal)
      return;
    const entryId = activeProposalEntry.id;
    const proposal: HelperActionProposalResource = {
      ...activeProposalEntry.resource.actionProposal,
      previewFields: activeProposalEntry.resource.actionPreviewFields,
    };
    setMessages((prev) =>
      patchProposalChatEntries(prev, entryId, "EXECUTING", null),
    );
    const outcome = await executeHelperActionProposal(proposal);
    if (outcome.ok) {
      setMessages((prev) =>
        patchProposalChatEntries(prev, entryId, "COMPLETED", null),
      );
      router.refresh();
    } else {
      setMessages((prev) =>
        patchProposalChatEntries(prev, entryId, "FAILED", outcome.error),
      );
    }
  }, [activeProposalEntry, router]);

  const handleCancelAction = React.useCallback(() => {
    if (!activeProposalEntry) return;
    const entryId = activeProposalEntry.id;
    setMessages((prev) => patchProposalChatEntries(prev, entryId, "CANCELLED"));
  }, [activeProposalEntry]);

  return {
    bindContextSync,
    isInspecting,
    messages,
    draft,
    setDraft,
    isSending,
    isReconnecting,
    reconnectFeedback,
    fallbackReason,
    guidedPromptMeta,
    errorBanner,
    setErrorBanner,
    controllerMode,
    canEditInForm,
    isConfirmingAction: activeProposalEntry?.proposalStatus === "EXECUTING",
    confirmFailed: activeProposalEntry?.proposalStatus === "FAILED",
    resetSession,
    sendMessage,
    handleCancelRequest,
    handleEditInForm,
    handleInspectSelect,
    handleInspectCancel,
    handleRevertMessage,
    handleReconnect,
    handleCancelFlow,
    handleConfirmAction,
    handleCancelAction,
  };
}
