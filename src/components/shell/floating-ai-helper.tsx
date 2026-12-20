"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, RefreshCw, Send, Sparkles } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FloatingPanel } from "@/components/ui/floating-panel";
import { Input } from "@/components/ui/input";
import type { HelperChatResource, HelperChatTurnRequest, HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { ActionPreviewCard } from "./action-preview-card";
import { useActiveGroup } from "./active-group-context";
import { usePageSnapshot } from "./page-snapshot-context";
import {
  HELPER_CLIENT_MESSAGES,
  HELPER_FALLBACK_REASON,
  HELPER_RESPONSE_SOURCE,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperFallbackReason,
  type HelperResponseSource,
} from "./utils/ai-helper-client";
import { resolveAiHelperPageConfig } from "./utils/ai-helper-config";
import type { GuidedFlowPromptMeta, GuidedFlowSession } from "./utils/ai-helper-guided-flow";

const MAX_HISTORY_TURNS = 10;
const MAX_SNAPSHOT_ENTITIES = 50;

function getFallbackNotice(reason: HelperFallbackReason): string {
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

export function FloatingAiHelper() {
  const router = useRouter();
  const { pathname, groups, activeGroupId, activeGroup, cycle, user } = useActiveGroup();
  const { snapshot } = usePageSnapshot();

  const pageConfig = resolveAiHelperPageConfig(pathname);
  const contextKey = `${pathname}|${activeGroupId}|${cycle}`;

  const [isOpen, setIsOpen] = React.useState(false);
  const [trackedContextKey, setTrackedContextKey] = React.useState(contextKey);
  const [messages, setMessages] = React.useState<
    Array<
      | { id: string; role: "user"; content: string }
      | { id: string; role: "assistant"; resource: HelperChatResource; responseSource: HelperResponseSource }
    >
  >([]);
  const [draft, setDraft] = React.useState("");
  const [isSending, setIsSending] = React.useState(false);
  const [fallbackReason, setFallbackReason] = React.useState<HelperFallbackReason | null>(null);
  const [guidedSession, setGuidedSession] = React.useState<GuidedFlowSession | null>(null);
  const [guidedPromptMeta, setGuidedPromptMeta] = React.useState<GuidedFlowPromptMeta | null>(null);
  const [errorBanner, setErrorBanner] = React.useState<{ tone: "warning" | "error"; title: string; description: string } | null>(null);
  const requestSequenceRef = React.useRef(0);
  const lastUserPromptRef = React.useRef<string>("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  if (trackedContextKey !== contextKey) {
    setTrackedContextKey(contextKey);
    setMessages([]);
    setErrorBanner(null);
    setDraft("");
    setIsSending(false);
    setGuidedSession(null);
    setGuidedPromptMeta(null);
  }

  React.useEffect(() => {
    const handleOnline = () => {
      resetHelperLiveCooldown();
      setFallbackReason(null);
    };
    const handleOffline = () => setFallbackReason(HELPER_FALLBACK_REASON.OFFLINE);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const contextSyncRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      void contextKey;
      if (!node) return;
      requestSequenceRef.current += 1;
      lastUserPromptRef.current = "";
    },
    [contextKey],
  );

  const shellGroupSummaries = React.useMemo<NonNullable<HelperPageSnapshotRequest["groups"]>>(
    () =>
      groups
        .filter((group) => group.name.trim().length > 0)
        .slice(0, MAX_SNAPSHOT_ENTITIES)
        .map((group) => ({ id: group.id, name: group.name.trim(), status: group.status })),
    [groups],
  );

  const effectiveSnapshot = React.useMemo<HelperPageSnapshotRequest | null>(() => {
    if (!pageConfig) return null;
    if (snapshot && snapshot.pageId === pageConfig.pageId && snapshot.pathname === pageConfig.pathname) {
      return snapshot.groups ? snapshot : { ...snapshot, groups: shellGroupSummaries };
    }
    const normalizedGroupId = !activeGroupId || activeGroupId === ALL_GROUPS_VALUE ? null : activeGroupId;
    return {
      pageId: pageConfig.pageId,
      pathname: pageConfig.pathname,
      activeGroupId: normalizedGroupId,
      activeGroupName: activeGroup?.name ?? null,
      activeGroupStatus: activeGroup?.status ?? null,
      currentUserRole: activeGroup?.currentUserRole ?? null,
      cycleSlug: cycle || null,
      currency: activeGroup?.baseCurrency ?? user?.displayCurrency ?? user?.baseCurrency ?? null,
      isCycleLocked: false,
      visibleKpis: [],
      activeFilterSummary: null,
      groups: shellGroupSummaries,
    };
  }, [activeGroup, activeGroupId, cycle, pageConfig, shellGroupSummaries, snapshot, user]);

  const handleEditProposal = React.useCallback((proposal: { title: string }) => {
    setDraft(`Update details for ${proposal.title}: `);
    inputRef.current?.focus();
  }, []);

  const handleClose = React.useCallback(() => {
    requestSequenceRef.current += 1;
    setIsOpen(false);
    setMessages([]);
    setErrorBanner(null);
    setDraft("");
    setIsSending(false);
    setGuidedSession(null);
    setGuidedPromptMeta(null);
    lastUserPromptRef.current = "";
  }, []);

  const sendMessage = React.useCallback(
    async (rawText: string, options?: { forceLive?: boolean }) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSending || !effectiveSnapshot) return;

      const reqSeq = ++requestSequenceRef.current;
      const history: HelperChatTurnRequest[] = messages
        .map<HelperChatTurnRequest>((entry) =>
          entry.role === "user"
            ? { role: "user", content: entry.content }
            : { role: "assistant", content: entry.resource.message },
        )
        .slice(-MAX_HISTORY_TURNS);

      lastUserPromptRef.current = trimmed;
      setMessages((prev) => [...prev, { id: `user-${reqSeq}`, role: "user", content: trimmed }]);
      setDraft("");
      setErrorBanner(null);
      setIsSending(true);

      try {
        const result = await sendHelperChatMessage({
          request: { message: trimmed, pageSnapshot: effectiveSnapshot, history },
          guidedSession: options?.forceLive ? null : guidedSession,
          forceLive: options?.forceLive,
        });
        if (reqSeq !== requestSequenceRef.current) return;
        if (!result.ok) {
          setErrorBanner({ tone: result.tone, title: result.title, description: result.description });
          return;
        }
        setFallbackReason(result.fallbackReason);
        if (result.responseSource === HELPER_RESPONSE_SOURCE.GEMINI) {
          setGuidedSession(null);
          setGuidedPromptMeta(null);
        } else {
          setGuidedSession(result.nextGuidedSession);
          setGuidedPromptMeta(result.guidedPromptMeta);
        }
        setMessages((prev) => [
          ...prev,
          { id: `assistant-${reqSeq}`, role: "assistant", resource: result.data, responseSource: result.responseSource },
        ]);
      } finally {
        if (reqSeq === requestSequenceRef.current) setIsSending(false);
      }
    },
    [effectiveSnapshot, guidedSession, isSending, messages],
  );

  const handleRetryLive = React.useCallback(() => {
    resetHelperLiveCooldown();
    const prompt = lastUserPromptRef.current.trim();
    if (!prompt) {
      setFallbackReason(null);
      return;
    }
    void sendMessage(prompt, { forceLive: true });
  }, [sendMessage]);

  const handleCancelFlow = React.useCallback(() => {
    void sendMessage("cancel");
  }, [sendMessage]);

  if (!pageConfig) return null;

  const isOfflineMode =
    fallbackReason === HELPER_FALLBACK_REASON.OFFLINE ||
    fallbackReason === HELPER_FALLBACK_REASON.NETWORK_ERROR;
  const lastAssistantId = [...messages].reverse().find((entry) => entry.role === "assistant")?.id;

  const composerFooter = (
    <div className="flex shrink-0 flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        {pageConfig.quickChips.map((chip, index) => (
          <Button
            key={chip}
            id={`floating-ai-helper-quick-chip-${index}`}
            data-testid={`floating-ai-helper-quick-chip-${index}`}
            aria-label={chip}
            variant="secondary"
            size="sm"
            disabled={isSending}
            onClick={() => void sendMessage(chip)}
          >
            {chip}
          </Button>
        ))}
      </div>

      <form
        id="floating-ai-helper-form"
        data-testid="floating-ai-helper-form"
        aria-label="Ask LedgerSplit Helper"
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage(draft);
        }}
      >
        <Input
          ref={inputRef}
          id="floating-ai-helper-input"
          data-testid="floating-ai-helper-input"
          aria-label="Ask LedgerSplit Helper"
          placeholder={guidedPromptMeta?.placeholder ?? "Ask about this page or type an action..."}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={isSending}
          containerClassName="min-w-0 flex-1"
        />
        <Button
          id="floating-ai-helper-send"
          data-testid="floating-ai-helper-send"
          type="submit"
          variant="primary-icon-circle"
          size="lg"
          aria-label="Send message"
          loading={isSending}
          disabled={isSending || !draft.trim()}
          className="shrink-0"
        >
          {!isSending ? <Send className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
        </Button>
      </form>
    </div>
  );

  return (
    <div
      ref={contextSyncRef}
      className="fixed inset-x-4 top-4 bottom-20 z-40 flex flex-col items-end justify-end gap-3 pointer-events-none sm:left-auto sm:right-6 sm:w-96 lg:bottom-6"
    >
      <FloatingPanel
        open={isOpen}
        onMinimize={() => setIsOpen(false)}
        onClose={handleClose}
        title="LedgerSplit Helper"
        subtitle="Page guide & quick actions"
        headerIcon={
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
        }
        footer={composerFooter}
        id="floating-ai-helper-panel"
        testId="floating-ai-helper-panel"
        className="pointer-events-auto flex max-h-full w-full min-h-0 flex-col overflow-hidden"
      >
        <div data-testid="floating-ai-helper-thread" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {fallbackReason ? (
            <div
              data-testid="floating-ai-helper-mode-banner"
              title={getFallbackNotice(fallbackReason)}
              className="flex shrink-0 items-center justify-between gap-2 rounded-panel border border-hairline bg-surface-container-low px-3 py-2 text-xs text-on-surface-variant"
            >
              <Badge size="sm" tone={isOfflineMode ? "warning" : "info"} dot data-testid="floating-ai-helper-mode-pill">
                {isOfflineMode
                  ? HELPER_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL
                  : HELPER_CLIENT_MESSAGES.INTERNAL_MODE_ACTIVE_LABEL}
              </Badge>
              <Button
                id="floating-ai-helper-retry-live"
                data-testid="floating-ai-helper-retry-live"
                aria-label={HELPER_CLIENT_MESSAGES.RETRY_LIVE_LABEL}
                variant="secondary"
                size="sm"
                disabled={isSending}
                leftIcon={<RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />}
                onClick={handleRetryLive}
                className="shrink-0"
              >
                {HELPER_CLIENT_MESSAGES.RETRY_LIVE_LABEL}
              </Button>
            </div>
          ) : null}

          {messages.length === 0 ? (
            <div data-testid="floating-ai-helper-welcome" className="rounded-2xl border border-hairline bg-canvas p-3.5 text-sm text-on-surface-variant">
              Ask LedgerSplit Helper to explain what you see or prepare quick actions on {pageConfig.displayName}.
            </div>
          ) : null}

          {messages.map((entry) =>
            entry.role === "user" ? (
              <div key={entry.id} data-testid="floating-ai-helper-user-msg" className="flex justify-end">
                <div className="max-w-xs rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-sm text-white">{entry.content}</div>
              </div>
            ) : (
              <div key={entry.id} data-testid="floating-ai-helper-assistant-msg" className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-on-surface-variant">LedgerSplit Helper</span>
                  {entry.responseSource === HELPER_RESPONSE_SOURCE.INTERNAL ? (
                    <Badge size="sm" tone="neutral" data-testid="floating-ai-helper-internal-badge">
                      {HELPER_CLIENT_MESSAGES.INTERNAL_MODE_BADGE}
                    </Badge>
                  ) : null}
                </div>
                <div className="space-y-3 rounded-2xl border border-hairline bg-canvas p-3.5 text-sm text-on-surface">
                  {entry.id === lastAssistantId && guidedPromptMeta ? (
                    <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2 text-xs text-on-surface-variant">
                      <span className="font-medium">
                        Step {guidedPromptMeta.stepIndex + 1} of {guidedPromptMeta.totalSteps} · {guidedPromptMeta.flowTitle}
                      </span>
                      <button
                        type="button"
                        id="floating-ai-helper-cancel-flow"
                        data-testid="floating-ai-helper-cancel-flow"
                        aria-label="Cancel guided flow"
                        onClick={handleCancelFlow}
                        disabled={isSending}
                        className="font-semibold text-primary hover:underline disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : null}

                  <p className="leading-relaxed">{entry.resource.message}</p>

                  {entry.id === lastAssistantId &&
                  guidedPromptMeta?.inputKind === "select" &&
                  guidedPromptMeta.options &&
                  guidedPromptMeta.options.length > 0 ? (
                    <div data-testid="floating-ai-helper-guided-options" className="flex flex-wrap gap-1.5">
                      {guidedPromptMeta.options.map((option, optionIndex) => (
                        <Button
                          key={option.value}
                          id={`floating-ai-helper-guided-option-${entry.id}-${optionIndex}`}
                          data-testid="floating-ai-helper-guided-option"
                          aria-label={option.label}
                          variant="secondary"
                          size="sm"
                          disabled={isSending}
                          onClick={() => void sendMessage(option.label)}
                        >
                          {option.label}
                        </Button>
                      ))}
                    </div>
                  ) : null}

                  {entry.resource.capabilities.length > 0 && !(entry.id === lastAssistantId && guidedPromptMeta) ? (
                    <div data-testid="floating-ai-helper-capabilities" className="space-y-2 rounded-panel border border-hairline bg-surface-container-low p-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">WHAT YOU CAN DO HERE</p>
                      <ul className="list-disc space-y-1 pl-4 text-xs text-on-surface">
                        {entry.resource.capabilities.map((capability) => (
                          <li key={capability}>{capability}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {entry.resource.kind === "ACTION_PROPOSAL" && entry.resource.actionProposal ? (
                    <ActionPreviewCard
                      id={`floating-ai-helper-action-${entry.id}`}
                      proposal={{ ...entry.resource.actionProposal, previewFields: entry.resource.actionPreviewFields }}
                      onEditDetails={handleEditProposal}
                      onExecuted={() => router.refresh()}
                    />
                  ) : null}

                  {entry.resource.redirectProposal ? (
                    <div data-testid="floating-ai-helper-redirect-card" className="space-y-2.5 rounded-panel border border-hairline bg-surface-container-low p-3">
                      <p className="text-xs text-on-surface-variant">{entry.resource.redirectProposal.reason}</p>
                      <Link
                        id={`floating-ai-helper-redirect-${entry.id}`}
                        data-testid="floating-ai-helper-redirect-link"
                        aria-label={entry.resource.redirectProposal.label}
                        href={entry.resource.redirectProposal.targetPath}
                        className="inline-flex items-center gap-1.5 rounded-pill border border-hairline bg-canvas px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface-pearl motion-transition-interactive focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
                      >
                        <span>{entry.resource.redirectProposal.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      </Link>
                    </div>
                  ) : null}

                  {entry.resource.followUpChips.length > 0 && !(entry.id === lastAssistantId && guidedPromptMeta) ? (
                    <div data-testid="floating-ai-helper-followups" className="flex flex-wrap gap-1.5">
                      {entry.resource.followUpChips.map((chip, chipIndex) => (
                        <Button
                          key={chip}
                          id={`floating-ai-helper-followup-${entry.id}-${chipIndex}`}
                          data-testid="floating-ai-helper-followup-chip"
                          aria-label={chip}
                          variant="secondary"
                          size="sm"
                          disabled={isSending}
                          onClick={() => void sendMessage(chip)}
                        >
                          {chip}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ),
          )}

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
  );
}
