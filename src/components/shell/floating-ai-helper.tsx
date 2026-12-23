"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  HelperActionProposalResource,
  HelperHandoffContextRequest,
} from "@/dto/ai-helper";
import type {
  AssistantChatEntry,
  ChatEntry,
  UserChatEntry,
} from "@/utils/ai-helper-ui-types";
import {
  executeHelperActionProposal,
  type ActionPreviewStatus,
} from "./action-preview-card";
import { useActiveGroup } from "./active-group-context";
import type { ChatControllerMode } from "./ai-helper-chat-controller";
import { AiHelperInspectOverlay } from "./ai-helper-inspect-overlay";
import { FloatingAiHelperPanel } from "./floating-ai-helper-panel";
import { usePageSnapshot } from "./page-snapshot-context";
import {
  HELPER_CLIENT_MESSAGES,
  HELPER_FALLBACK_REASON,
  HELPER_RESPONSE_SOURCE,
  probeLiveAi,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperFallbackReason,
} from "./utils/ai-helper-client";
import { resolveAiHelperPageConfig } from "./utils/ai-helper-config";
import {
  hydrateFlowFromProposal,
  hydrateGuidedFlow,
  type GuidedFlowPromptMeta,
  type GuidedFlowSession,
} from "./utils/ai-helper-guided-flow";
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
  isGuidedFlowAction,
  parseGuidedFormValuesJson,
  truncateHandoffText,
} from "./utils/ai-helper-handoff";
import {
  captureElementPreview,
  explainInspectedElement,
  type InspectedTargetInfo,
} from "./utils/ai-helper-inspector";

export function FloatingAiHelper() {
  const router = useRouter();
  const { pathname, groups, activeGroupId, activeGroup, cycle, user } =
    useActiveGroup();
  const { snapshot } = usePageSnapshot();
  const pageConfig = resolveAiHelperPageConfig(pathname);
  const contextKey = `${pathname}|${activeGroupId}|${cycle}`;

  const [isOpen, setIsOpen] = React.useState(false);
  const [isInspecting, setIsInspecting] = React.useState(false);
  const [trackedContextKey, setTrackedContextKey] = React.useState(contextKey);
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
  const inputRef = React.useRef<HTMLInputElement>(null);

  if (trackedContextKey !== contextKey) {
    setTrackedContextKey(contextKey);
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

  const contextSyncRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      void contextKey;
      if (!node) return;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      requestSequenceRef.current += 1;
    },
    [contextKey],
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

  const handleClose = React.useCallback(() => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    requestSequenceRef.current += 1;
    setIsOpen(false);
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
      ...prev.map((entry) =>
        entry.id === entryId && entry.role === "assistant"
          ? {
              ...entry,
              proposalStatus: "CANCELLED" as const,
              proposalError: null,
            }
          : entry,
      ),
      {
        id: `assistant-${reqSeq}`,
        role: "assistant",
        responseSource: HELPER_RESPONSE_SOURCE.INTERNAL,
        resource: hydrated.reply,
        proposalStatus:
          hydrated.reply.kind === "ACTION_PROPOSAL" ? "READY" : undefined,
        proposalError: null,
      },
    ]);
  }, [activeProposalEntry, effectiveSnapshot]);

  const handleInspectSelect = React.useCallback(
    (info: InspectedTargetInfo, previewDataUrl?: string | null) => {
      if (!effectiveSnapshot) {
        setIsInspecting(false);
        setIsOpen(true);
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
      setIsOpen(true);
      setGuidedSession(null);
      setGuidedPromptMeta(null);
      setLastInspectedElement(buildInspectedElementContext(info, explanation));
      setMessages((prev) => [
        ...prev,
        {
          id: userEntryId,
          role: "user",
          content: `Explain ${explanation.title}`,
          previewLabel: explanation.title,
          previewSnippet: info.textSnippet,
          previewImageDataUrl: resolvedPreview ?? null,
          snapshot: {
            guidedSession: priorSession,
            guidedPromptMeta: priorMeta,
          },
        },
        {
          id: `assistant-${reqSeq}`,
          role: "assistant",
          responseSource: HELPER_RESPONSE_SOURCE.INTERNAL,
          resource: {
            kind: "EXPLANATION",
            message: explanation.body,
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
          },
        },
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
    [effectiveSnapshot, guidedPromptMeta, guidedSession],
  );

  const handleInspectCancel = React.useCallback(() => {
    setIsInspecting(false);
    setIsOpen(true);
  }, []);

  const sendMessage = React.useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSending || !effectiveSnapshot) return;
      if (!guidedSession && EXPLAIN_PAGE_TRIGGER_RE.test(trimmed)) {
        setDraft("");
        setErrorBanner(null);
        setIsOpen(false);
        setIsInspecting(true);
        return;
      }

      activeAbortRef.current?.abort();
      const abortController = new AbortController();
      activeAbortRef.current = abortController;
      const reqSeq = ++requestSequenceRef.current;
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
          id: `user-${reqSeq}`,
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
        if (reqSeq !== requestSequenceRef.current) return;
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
            setGuidedSession(
              hydrated.nextSession && hydrated.promptMeta
                ? hydrated.nextSession
                : null,
            );
            setGuidedPromptMeta(
              hydrated.nextSession && hydrated.promptMeta
                ? hydrated.promptMeta
                : null,
            );
          } else {
            setGuidedSession(null);
            setGuidedPromptMeta(null);
          }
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
            ? prev.map((entry) =>
                entry.id === supersededProposalId && entry.role === "assistant"
                  ? {
                      ...entry,
                      proposalStatus: "CANCELLED" as const,
                      proposalError: null,
                    }
                  : entry,
              )
            : prev),
          {
            id: `assistant-${reqSeq}`,
            role: "assistant",
            resource: result.data,
            responseSource: result.responseSource,
            proposalStatus:
              result.data.kind === "ACTION_PROPOSAL" ? "READY" : undefined,
            proposalError: null,
          },
        ]);
      } finally {
        if (activeAbortRef.current === abortController) {
          activeAbortRef.current = null;
        }
        if (reqSeq === requestSequenceRef.current) setIsSending(false);
      }
    },
    [
      activeProposalEntry,
      effectiveSnapshot,
      guidedPromptMeta,
      guidedSession,
      isSending,
      lastDeterministicSummary,
      lastInspectedElement,
      messages,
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
      requestSequenceRef.current += 1;
      setIsSending(false);
      setErrorBanner(null);
      setMessages(messages.slice(0, idx));
      setGuidedSession(target.snapshot.guidedSession);
      setGuidedPromptMeta(target.snapshot.guidedPromptMeta);
      setDraft(target.content);
      queueMicrotask(() => inputRef.current?.focus());
    },
    [messages],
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
    const patchProposal = (
      proposalStatus: ActionPreviewStatus,
      proposalError: string | null,
    ) =>
      setMessages((prev) =>
        prev.map((entry) =>
          entry.id === entryId && entry.role === "assistant"
            ? { ...entry, proposalStatus, proposalError }
            : entry,
        ),
      );
    patchProposal("EXECUTING", null);
    const outcome = await executeHelperActionProposal(proposal);
    if (outcome.ok) {
      patchProposal("COMPLETED", null);
      router.refresh();
    } else {
      patchProposal("FAILED", outcome.error);
    }
  }, [activeProposalEntry, router]);

  const handleCancelAction = React.useCallback(() => {
    if (!activeProposalEntry) return;
    const entryId = activeProposalEntry.id;
    setMessages((prev) =>
      prev.map((entry) =>
        entry.id === entryId && entry.role === "assistant"
          ? { ...entry, proposalStatus: "CANCELLED", proposalError: null }
          : entry,
      ),
    );
  }, [activeProposalEntry]);

  if (!pageConfig) return null;
  const isConfirmingAction =
    activeProposalEntry?.proposalStatus === "EXECUTING";
  const confirmFailed = activeProposalEntry?.proposalStatus === "FAILED";

  return (
    <>
      <AiHelperInspectOverlay
        active={isInspecting}
        onSelect={handleInspectSelect}
        onCancel={handleInspectCancel}
      />
      <div
        ref={contextSyncRef}
        data-ai-helper-root="true"
        className="pointer-events-none fixed inset-x-4 top-4 bottom-20 z-40 flex flex-col items-end justify-end gap-3 sm:right-6 sm:left-auto sm:w-96 lg:bottom-6"
      >
        <FloatingAiHelperPanel
          isOpen={isOpen}
          onMinimize={() => setIsOpen(false)}
          onClose={handleClose}
          controllerMode={controllerMode}
          quickChips={pageConfig.quickChips}
          draft={draft}
          onDraftChange={setDraft}
          onSendMessage={(value) => void sendMessage(value)}
          isSending={isSending}
          inputRef={inputRef}
          guidedPromptMeta={guidedPromptMeta}
          onCancelGuidedFlow={handleCancelFlow}
          isConfirmingAction={isConfirmingAction}
          confirmFailed={confirmFailed}
          onConfirmAction={() => void handleConfirmAction()}
          onCancelAction={handleCancelAction}
          canEditInForm={canEditInForm}
          onEditInForm={handleEditInForm}
          fallbackReason={fallbackReason}
          pageDisplayName={pageConfig.displayName}
          isReconnecting={isReconnecting}
          onReconnect={() => void handleReconnect()}
          reconnectFeedback={reconnectFeedback}
          messages={messages}
          onRevertMessage={handleRevertMessage}
          errorBanner={errorBanner}
          onDismissErrorBanner={() => setErrorBanner(null)}
        />

        <Button
          id="floating-ai-helper-launcher"
          data-testid="floating-ai-helper-launcher"
          variant="primary"
          size="md"
          aria-label="Toggle LedgerSplit Helper"
          aria-expanded={isOpen}
          aria-controls="floating-ai-helper-panel"
          leftIcon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
          onClick={() => setIsOpen((prev) => !prev)}
          className="floating-panel-shadow pointer-events-auto shrink-0"
        >
          Ask Helper
        </Button>
      </div>
    </>
  );
}
