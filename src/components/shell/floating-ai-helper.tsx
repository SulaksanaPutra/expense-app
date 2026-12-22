"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, RefreshCw, RotateCcw, Sparkles } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { FloatingPanel } from "@/components/ui/floating-panel";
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
  ActionPreviewCard,
  executeHelperActionProposal,
  type ActionPreviewStatus,
} from "./action-preview-card";
import { useActiveGroup } from "./active-group-context";
import {
  AiHelperChatController,
  type ChatControllerMode,
} from "./ai-helper-chat-controller";
import { AiHelperInspectOverlay } from "./ai-helper-inspect-overlay";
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
  getFallbackNotice,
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

        const supersededProposalId =
          activeProposalEntry && result.data.kind === "ACTION_PROPOSAL"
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
    resetHelperLiveCooldown();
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
        <FloatingPanel
          open={isOpen}
          onMinimize={() => setIsOpen(false)}
          onClose={handleClose}
          title="LedgerSplit Helper"
          subtitle="Page guide and quick actions"
          headerIcon={
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
          }
          footer={
            <AiHelperChatController
              mode={controllerMode}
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
            />
          }
          id="floating-ai-helper-panel"
          testId="floating-ai-helper-panel"
          className="pointer-events-auto flex max-h-full min-h-0 w-full flex-col overflow-hidden"
        >
          <div
            data-testid="floating-ai-helper-thread"
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
          >
            <div className="flex flex-col items-start gap-1.5">
              <span className="text-xs font-semibold text-on-surface-variant">
                LedgerSplit Helper
              </span>
              <div
                data-testid="floating-ai-helper-welcome"
                title={
                  fallbackReason ? getFallbackNotice(fallbackReason) : undefined
                }
                className="w-fit max-w-xs self-start space-y-2 rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface"
              >
                <p className="leading-relaxed">
                  {fallbackReason
                    ? `${HELPER_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL} ${getFallbackNotice(fallbackReason)}`
                    : `Ask about any section of ${pageConfig.displayName} or choose a quick action below to get started.`}
                </p>
                {fallbackReason ? (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Button
                      id="floating-ai-helper-retry-live"
                      data-testid="floating-ai-helper-retry-live"
                      aria-label="Reconnect live AI"
                      variant="secondary"
                      size="sm"
                      loading={isReconnecting}
                      disabled={isSending || isReconnecting}
                      leftIcon={
                        !isReconnecting ? (
                          <RefreshCw
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                        ) : undefined
                      }
                      onClick={() => void handleReconnect()}
                      className="shrink-0"
                    >
                      {isReconnecting
                        ? HELPER_CLIENT_MESSAGES.RECONNECTING_LABEL
                        : HELPER_CLIENT_MESSAGES.RETRY_LIVE_LABEL}
                    </Button>
                    {reconnectFeedback ? (
                      <span
                        data-testid="floating-ai-helper-reconnect-feedback"
                        className="text-label-sm text-outline"
                      >
                        {reconnectFeedback}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {messages.map((entry) =>
              entry.role === "user" ? (
                <div
                  key={entry.id}
                  data-testid="floating-ai-helper-user-msg"
                  className="flex flex-col items-end gap-1"
                >
                  <div className="max-w-xs rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-sm text-on-primary">
                    {entry.previewLabel && entry.previewImageDataUrl ? (
                      <div
                        data-testid="floating-ai-helper-inspect-preview"
                        className="flex flex-col gap-1.5"
                      >
                        <Image
                          src={entry.previewImageDataUrl}
                          alt={entry.previewLabel || "Selected section"}
                          width={320}
                          height={160}
                          unoptimized
                          className="h-auto max-h-40 w-full rounded-xl bg-canvas object-contain"
                        />
                        <span className="text-label-sm text-on-primary-container">
                          {entry.previewLabel}
                        </span>
                      </div>
                    ) : (
                      <>
                        {entry.previewLabel ? (
                          <div
                            data-testid="floating-ai-helper-inspect-preview-chip"
                            className="mb-1.5 rounded-lg border border-on-primary/25 bg-on-primary/15 px-2.5 py-1.5 text-xs text-on-primary"
                          >
                            <p className="font-semibold leading-tight">
                              {entry.previewLabel}
                            </p>
                            {entry.previewSnippet ? (
                              <p className="mt-0.5 truncate text-label-sm text-on-primary-container">
                                {entry.previewSnippet}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        <span>{entry.content}</span>
                      </>
                    )}
                  </div>
                  <Button
                    id={`floating-ai-helper-revert-${entry.id}`}
                    data-testid="floating-ai-helper-revert-msg"
                    aria-label="Revert to this message"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRevertMessage(entry.id)}
                    className="h-6 w-6 rounded-full p-0 text-outline hover:text-on-surface"
                  >
                    <RotateCcw
                      className="h-3 w-3 shrink-0"
                      aria-hidden="true"
                    />
                  </Button>
                </div>
              ) : (
                <div
                  key={entry.id}
                  data-testid="floating-ai-helper-assistant-msg"
                  className="flex flex-col items-start gap-1.5"
                >
                  <span className="text-xs font-semibold text-on-surface-variant">
                    LedgerSplit Helper
                  </span>
                  <div className="w-fit max-w-xs self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2 text-sm text-on-surface">
                    <p className="leading-relaxed">{entry.resource.message}</p>
                  </div>
                  {entry.resource.kind === "ACTION_PROPOSAL" &&
                  entry.resource.actionProposal ? (
                    <div className="w-full max-w-xs">
                      <ActionPreviewCard
                        id={`floating-ai-helper-action-${entry.id}`}
                        proposal={{
                          ...entry.resource.actionProposal,
                          previewFields: entry.resource.actionPreviewFields,
                        }}
                        hideActions
                        status={entry.proposalStatus ?? "READY"}
                        errorMessage={entry.proposalError ?? null}
                      />
                    </div>
                  ) : null}
                  {entry.resource.redirectProposal ? (
                    <div
                      data-testid="floating-ai-helper-redirect-card"
                      className="w-full max-w-xs space-y-2 rounded-panel border border-hairline bg-canvas p-3"
                    >
                      <p className="text-xs text-on-surface-variant">
                        {entry.resource.redirectProposal.reason}
                      </p>
                      <Link
                        id={`floating-ai-helper-redirect-${entry.id}`}
                        data-testid="floating-ai-helper-redirect-link"
                        aria-label={entry.resource.redirectProposal.label}
                        href={entry.resource.redirectProposal.targetPath}
                        className="inline-flex items-center gap-1.5 rounded-pill border border-hairline bg-surface-container-low px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface-pearl motion-transition-interactive focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
                      >
                        <span>{entry.resource.redirectProposal.label}</span>
                        <ArrowRight
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      </Link>
                    </div>
                  ) : null}
                </div>
              ),
            )}

            {isSending ? (
              <div className="flex flex-col items-start gap-1.5">
                <span className="text-xs font-semibold text-on-surface-variant">
                  LedgerSplit Helper
                </span>
                <div
                  id="floating-ai-helper-loading-status"
                  data-testid="floating-ai-helper-loading-status"
                  role="status"
                  aria-label="LedgerSplit Helper is thinking"
                  className="inline-flex w-fit items-center gap-1.5 self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-4 py-3 text-outline"
                >
                  <span
                    className="typing-dot h-1.5 w-1.5 rounded-full bg-current"
                    aria-hidden="true"
                  />
                  <span
                    className="typing-dot h-1.5 w-1.5 rounded-full bg-current"
                    aria-hidden="true"
                  />
                  <span
                    className="typing-dot h-1.5 w-1.5 rounded-full bg-current"
                    aria-hidden="true"
                  />
                </div>
              </div>
            ) : null}

            {errorBanner ? (
              <AlertBanner
                id="floating-ai-helper-error-banner"
                data-testid="floating-ai-helper-error-banner"
                tone={errorBanner.tone}
                title={errorBanner.title}
                description={errorBanner.description}
                onDismiss={() => setErrorBanner(null)}
              />
            ) : null}
          </div>
        </FloatingPanel>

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
