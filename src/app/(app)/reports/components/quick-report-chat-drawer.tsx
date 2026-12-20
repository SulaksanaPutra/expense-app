"use client";

import * as React from "react";
import { Send, Sparkles } from "lucide-react";
import { useOptionalActiveGroup } from "@/components/shell/active-group-context";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import type { ReportSpecResource } from "@/dto/report-templates";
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

  const chat = useQuickReportChat({
    groupId,
    cycleSlug,
    groups: clientGroups,
    onSavedTemplate,
  });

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
      aria-label="Quick Report Chat"
      description="Ask a question about your expenses"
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
      bodyClassName="bg-surface-pearl"
      footer={
        <div className="flex w-full flex-col gap-2.5">
          <div
            data-testid="quick-chat-suggestion-chips"
            className="flex flex-wrap gap-1.5"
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
              id="quick-chat-composer-input"
              data-testid="quick-chat-composer-input"
              value={chat.inputValue}
              onChange={(e) => chat.setInputValue(e.target.value)}
              placeholder="Ask about spending by category, payer, or cycle..."
              aria-label="Ask a question about your expenses"
              disabled={chat.isSubmitting}
              containerClassName="min-w-0 flex-1"
            />
            <Button
              id="quick-chat-send-btn"
              data-testid="quick-chat-send-btn"
              type="submit"
              variant="icon-circle"
              size="lg"
              aria-label="Send question"
              loading={chat.isSubmitting}
              disabled={chat.isSubmitting || chat.inputValue.trim().length === 0}
              className="shrink-0 border-transparent bg-primary !text-on-primary shadow-xs hover:bg-primary-focus"
            >
              {!chat.isSubmitting ? (
                <Send className="h-4 w-4 shrink-0 text-on-primary" aria-hidden="true" />
              ) : null}
            </Button>
          </form>
        </div>
      }
    >
      <div
        id="quick-chat-log"
        role="log"
        aria-live="polite"
        aria-label="Quick report chat messages"
        className="flex flex-col gap-5"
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

        {chat.turns.length === 0 ? (
          <div
            data-testid="quick-chat-empty-state"
            className="rounded-2xl border border-hairline bg-canvas p-3.5 text-sm text-on-surface-variant"
          >
            Ask about your spending across categories, payers, groups, or
            cycles. Pick a prompt below or type your own question.
          </div>
        ) : (
          chat.turns.map((turn) =>
            turn.role === "user" ? (
              <div
                key={turn.id}
                data-testid={`quick-chat-user-turn-${turn.id}`}
                className="flex justify-end"
              >
                <div className="max-w-sm rounded-card bg-primary px-4 py-2.5 text-body-sm leading-relaxed text-on-primary">
                  {turn.content}
                </div>
              </div>
            ) : (
              <div
                key={turn.id}
                data-testid={`quick-chat-assistant-turn-${turn.id}`}
                className="flex flex-col gap-2"
              >
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <span className="text-xs font-semibold text-on-surface">
                    LedgerSplit AI
                  </span>
                </div>
                {turn.data && (
                  <QuickReportAnswerCard
                    turnId={turn.id}
                    data={turn.data}
                    meta={turn.meta}
                    cycleSlug={cycleSlug}
                    isSaving={chat.savingTurnId === turn.id}
                    isSaved={Boolean(turn.isSaved)}
                    onSelectCandidate={(label) => void chat.sendMessage(label)}
                    onSaveTemplate={() =>
                      turn.data && void chat.saveAsTemplate(turn.id, turn.data)
                    }
                    onOpenInBuilder={handleOpenInBuilder}
                  />
                )}
              </div>
            ),
          )
        )}
      </div>
    </Drawer>
  );
}
