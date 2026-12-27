"use client";

import * as React from "react";
import {
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
} from "lucide-react";
import { useOptionalActiveGroup } from "@/components/shell/active-group-context";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import type { ReportSpecResource } from "@/dto/report-templates";
import { AI_REPORT_CLIENT_MESSAGES } from "@/utils/ai-report-ui-types";
import { useQuickReportChat } from "@/app/(app)/reports/hooks/use-quick-report-chat";
import { QuickReportAnswerCard } from "@/app/(app)/reports/components/quick-report-answer-card";

export interface QuickReportChatDrawerProps {
  open: boolean;
  onClose: () => void;
  groupId?: string;
  cycleSlug?: string;
  onSavedTemplate?: () => void;
  onOpenInBuilder?: (spec: ReportSpecResource, suggestedTitle?: string) => void;
}

const QUICK_SUGGESTION_PROMPTS = [
  "Top food spend by member this month",
  "Locked vs open expenses last 3 months",
] as const;

export function QuickReportChatDrawer({
  open,
  onClose,
  groupId,
  cycleSlug,
  onSavedTemplate,
  onOpenInBuilder,
}: QuickReportChatDrawerProps) {
  const activeGroupCtx = useOptionalActiveGroup();
  const clientGroups = React.useMemo(
    () =>
      activeGroupCtx?.groups.map((g) => ({
        id: g.id,
        name: g.name,
        status: g.status,
        baseCurrency: g.baseCurrency,
      })),
    [activeGroupCtx?.groups],
  );

  const availablePayers = React.useMemo(() => {
    const groupsList = activeGroupCtx?.groups ?? [];
    const scopedGroups =
      groupId && groupId !== "ALL"
        ? groupsList.filter((g) => g.id === groupId)
        : groupsList;
    const byId = new Map<string, { id: string; label: string }>();
    for (const g of scopedGroups) {
      for (const m of g.members ?? []) {
        if (m.id && m.fullName && !byId.has(m.id)) {
          byId.set(m.id, { id: m.id, label: m.fullName });
        }
      }
    }
    return Array.from(byId.values());
  }, [activeGroupCtx?.groups, groupId]);

  const chat = useQuickReportChat({
    groupId,
    cycleSlug,
    groups: clientGroups,
    availablePayers,
    onSavedTemplate,
  });

  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const hasBanner = Boolean(chat.banner);
  const hasOfflineNotice = Boolean(chat.fallbackReason);
  const lastScrolledOpenRef = React.useRef<boolean>(open);
  const lastScrolledTurnCountRef = React.useRef<number>(chat.turns.length);
  const lastScrolledSubmittingRef = React.useRef<boolean>(chat.isSubmitting);
  const lastScrolledBannerRef = React.useRef<boolean>(hasBanner);
  const lastScrolledOfflineRef = React.useRef<boolean>(hasOfflineNotice);

  const scrollAnchorRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      const changed =
        lastScrolledOpenRef.current !== open ||
        lastScrolledTurnCountRef.current !== chat.turns.length ||
        lastScrolledSubmittingRef.current !== chat.isSubmitting ||
        lastScrolledBannerRef.current !== hasBanner ||
        lastScrolledOfflineRef.current !== hasOfflineNotice;
      if (!changed) return;

      lastScrolledOpenRef.current = open;
      lastScrolledTurnCountRef.current = chat.turns.length;
      lastScrolledSubmittingRef.current = chat.isSubmitting;
      lastScrolledBannerRef.current = hasBanner;
      lastScrolledOfflineRef.current = hasOfflineNotice;

      if (
        open &&
        (chat.turns.length > 0 ||
          chat.isSubmitting ||
          hasBanner ||
          hasOfflineNotice)
      ) {
        const scrollContainer =
          el.closest<HTMLElement>(".dialog-body-scroll") ??
          el.parentElement?.parentElement ??
          null;
        if (scrollContainer) {
          scrollContainer.scrollTop = scrollContainer.scrollHeight;
        }
        if (typeof el.scrollIntoView === "function") {
          el.scrollIntoView({ behavior: "smooth", block: "end" });
        }
      }
    },
    [open, chat.turns.length, chat.isSubmitting, hasBanner, hasOfflineNotice],
  );

  const handleOpenInBuilder = React.useCallback(
    (spec: ReportSpecResource, suggestedTitle?: string) => {
      onClose();
      onOpenInBuilder?.(spec, suggestedTitle);
    },
    [onClose, onOpenInBuilder],
  );

  const handleFormSubmit = React.useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      void chat.sendMessage(chat.inputValue);
    },
    [chat],
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      id="quick-report-chat-drawer"
      data-testid="quick-report-chat-drawer"
      title="Quick Report Chat"
      aria-label={`${"Quick Report Chat"}`}
      description="Ask a question about your expenses"
      className="chat-drawer-width"
      headerIcon={
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        </span>
      }
      headerActions={
        <Button
          id="quick-chat-clear-btn"
          data-testid="quick-chat-clear-btn"
          type="button"
          variant="secondary"
          size="sm"
          aria-label="Clear"
          disabled={chat.turns.length === 0 && !chat.banner}
          onClick={chat.clearChat}
        >
          Clear
        </Button>
      }
      bodyClassName="bg-canvas"
      footer={
        <div className="flex w-full flex-col gap-2.5">
          <div
            data-testid="quick-chat-suggestion-chips"
            className="flex flex-nowrap gap-1.5 overflow-x-auto scrollbar-none sm:flex-wrap"
          >
            {QUICK_SUGGESTION_PROMPTS.map((prompt, index) => (
              <Button
                key={prompt}
                id={`quick-chat-suggestion-${index}`}
                data-testid={`quick-chat-suggestion-${index}`}
                type="button"
                variant="secondary"
                size="sm"
                aria-label={prompt}
                disabled={chat.isSubmitting}
                onClick={() => void chat.sendMessage(prompt)}
                className="shrink-0"
              >
                {prompt}
              </Button>
            ))}
          </div>

          <form
            id="quick-chat-composer-form"
            aria-label="Quick report chat prompt"
            onSubmit={handleFormSubmit}
            className="flex items-center gap-2"
          >
            <Input
              ref={inputRef}
              id="quick-chat-composer-input"
              data-testid="quick-chat-composer-input"
              value={chat.inputValue}
              onChange={(e) => chat.setInputValue(e.target.value)}
              placeholder="Ask about spending by category, payer, or cycle..."
              aria-label="Ask a question about your expenses"
              disabled={chat.isSubmitting}
              containerClassName="min-w-0 flex-1"
            />
            {chat.isSubmitting ? (
              <Button
                id="quick-chat-stop-btn"
                data-testid="quick-chat-stop-btn"
                type="button"
                variant="primary-icon-circle"
                size="lg"
                aria-label="Stop request"
                onClick={() => {
                  chat.cancelRequest();
                  queueMicrotask(() => inputRef.current?.focus());
                }}
                className="shrink-0"
              >
                <Square
                  className="h-3.5 w-3.5 shrink-0 fill-current"
                  aria-hidden="true"
                />
              </Button>
            ) : (
              <Button
                id="quick-chat-send-btn"
                data-testid="quick-chat-send-btn"
                type="submit"
                variant="primary-icon-circle"
                size="lg"
                aria-label="Send question"
                disabled={chat.inputValue.trim().length === 0}
                className="shrink-0"
              >
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Button>
            )}
          </form>
        </div>
      }
    >
      <div
        id="quick-chat-log"
        role="log"
        aria-live="polite"
        aria-label="Quick report chat messages"
        className="flex flex-col gap-3"
      >
        {chat.banner && (
          <AlertBanner
            id="quick-chat-banner"
            data-testid="quick-chat-banner"
            tone={chat.banner.tone}
            title={chat.banner.title}
            aria-label="Quick report chat notification"
            description={chat.banner.description}
            onDismiss={() => chat.setBanner(null)}
          />
        )}

        <div className="flex flex-col items-start gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            LedgerSplit AI
          </span>
          <div
            data-testid="quick-chat-welcome"
            className="w-fit max-w-xs self-start space-y-2 rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface sm:max-w-md"
          >
            {chat.fallbackReason ? (
              <div
                data-testid="quick-report-chat-offline-notice"
                className="space-y-2"
              >
                <p className="leading-relaxed">
                  {`${AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL} (${AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_BADGE}). Pick a quick prompt below or reconnect live AI.`}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button
                    id="quick-report-chat-retry-live"
                    data-testid="quick-report-chat-retry-live"
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label={
                      chat.isReconnecting
                        ? AI_REPORT_CLIENT_MESSAGES.RECONNECTING_LABEL
                        : AI_REPORT_CLIENT_MESSAGES.RECONNECT_LABEL
                    }
                    loading={chat.isReconnecting}
                    disabled={chat.isSubmitting || chat.isReconnecting}
                    leftIcon={
                      !chat.isReconnecting ? (
                        <RefreshCw
                          className="h-3 w-3 shrink-0"
                          aria-hidden="true"
                        />
                      ) : undefined
                    }
                    onClick={() => void chat.handleReconnect()}
                    className="shrink-0"
                  >
                    {chat.isReconnecting
                      ? AI_REPORT_CLIENT_MESSAGES.RECONNECTING_LABEL
                      : AI_REPORT_CLIENT_MESSAGES.RECONNECT_LABEL}
                  </Button>
                  {chat.reconnectFeedback ? (
                    <span
                      data-testid="quick-report-chat-reconnect-feedback"
                      className="text-label-sm text-outline"
                    >
                      {chat.reconnectFeedback}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="leading-relaxed">
                Ask about your spending across categories, payers, groups, or
                cycles. Pick a prompt below or type your own question.
              </p>
            )}
          </div>
        </div>

        {chat.turns.map((turn, turnIdx) =>
          turn.role === "user" ? (
            <div
              key={turn.id}
              data-testid={`quick-chat-user-turn-${turn.id}`}
              className="flex flex-col items-end gap-1"
            >
              <div className="max-w-xs rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-sm text-on-primary sm:max-w-md">
                {turn.content}
              </div>
              <Button
                id={`quick-chat-revert-${turn.id}`}
                data-testid="quick-chat-revert-msg"
                type="button"
                aria-label="Revert to this message"
                variant="ghost"
                size="sm"
                onClick={() => {
                  chat.revertToTurn(turn.id);
                  queueMicrotask(() => inputRef.current?.focus());
                }}
                className="h-11 w-11 sm:h-7 sm:w-7 rounded-full p-0 text-outline hover:text-on-surface"
              >
                <RotateCcw
                  className="h-3 w-3 shrink-0"
                  aria-hidden="true"
                />
              </Button>
            </div>
          ) : (
            <div
              key={turn.id}
              data-testid={`quick-chat-assistant-turn-${turn.id}`}
              className="flex flex-col items-start gap-1.5"
            >
              <span className="text-xs font-semibold text-on-surface-variant">
                LedgerSplit AI
              </span>
              {turn.data ? (
                <div className="w-full">
                  <QuickReportAnswerCard
                    turnId={turn.id}
                    isLoading={false}
                    data={turn.data}
                    meta={turn.meta}
                    cycleSlug={cycleSlug}
                    isSaving={chat.savingTurnId === turn.id}
                    isSaved={Boolean(turn.isSaved)}
                    rejectedOffline={Boolean(turn.rejectedOffline)}
                    isLatestClarify={turnIdx === chat.turns.length - 1}
                    quickChips={turn.quickChips}
                    onCancelClarify={() => chat.cancelClarify(turn.id)}
                    onSelectCandidate={(label) => void chat.sendMessage(label)}
                    onSaveTemplate={() =>
                      turn.data && void chat.saveAsTemplate(turn.id, turn.data)
                    }
                    onOpenInBuilder={handleOpenInBuilder}
                  />
                </div>
              ) : (
                <div className="w-fit max-w-xs self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2 text-sm text-on-surface sm:max-w-md">
                  <p className="leading-relaxed">{turn.content}</p>
                </div>
              )}
            </div>
          ),
        )}

        {chat.isSubmitting ? (
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-xs font-semibold text-on-surface-variant">
              LedgerSplit AI
            </span>
            <div
              id="quick-chat-loading-status"
              data-testid="quick-chat-loading-status"
              role="status"
              aria-label="LedgerSplit AI is thinking"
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
        <div
          aria-hidden="true"
          data-testid="quick-chat-scroll-anchor"
          ref={scrollAnchorRef}
        />
      </div>
    </Drawer>
  );
}
