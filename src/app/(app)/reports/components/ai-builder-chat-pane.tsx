"use client";

import * as React from "react";
import { ArrowUp, Sparkles } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AiBuilderChatDataResource } from "@/dto/ai-reports";
import type { ReportSpecResource } from "@/dto/report-templates";
import { cn } from "@/utils/cn";
import {
  formatGroupingSummary,
  formatSyncedTimestamp,
  formatTimeWindowLabel,
} from "@/app/(app)/reports/utils/report-viewer-helpers";

const STARTER_PROMPTS = [
  "Food spend by member this month",
  "Locked vs open utilities last 3 months",
  "Top categories year to date",
];

export interface AiBuilderChatPaneProps {
  title: string;
  isMock: boolean;
  lastSyncedAt?: string | null;
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    interpretedSpec?: ReportSpecResource | null;
    resolvedEntities?: AiBuilderChatDataResource["resolvedEntities"];
    clarificationCandidates?: AiBuilderChatDataResource["clarificationCandidates"];
  }>;
  chatInput: string;
  chatLoading: boolean;
  aiError: { title: string; message: string } | null;
  visibleOnMobile: boolean;
  onTitleChange: (value: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (overridePrompt?: string) => void;
  onDismissAiError: () => void;
}

export function AiBuilderChatPane({
  title,
  isMock,
  lastSyncedAt,
  messages,
  chatInput,
  chatLoading,
  aiError,
  visibleOnMobile,
  onTitleChange,
  onChatInputChange,
  onSendMessage,
  onDismissAiError,
}: AiBuilderChatPaneProps) {
  return (
    <section
      aria-label="AI report chat"
      data-testid="ai-builder-chat-pane"
      className={cn(
        "min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-pearl lg:flex lg:w-2/5 lg:flex-none",
        visibleOnMobile ? "flex" : "hidden",
      )}
    >
      <div className="shrink-0 space-y-2.5 border-b border-divider-soft bg-canvas px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="ai-builder-title-input"
            className="text-xs font-semibold text-on-surface"
          >
            Report Title
          </label>
          <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
            {isMock ? (
              <Badge
                tone="warning"
                size="sm"
                data-testid="ai-builder-sample-badge"
              >
                Sample Data Preview
              </Badge>
            ) : (
              <>
                <Badge
                  tone="success"
                  size="sm"
                  data-testid="ai-builder-live-badge"
                >
                  Live Data
                </Badge>
                {lastSyncedAt && (
                  <span
                    data-testid="ai-builder-last-synced"
                    className="text-xs text-outline tabular-nums"
                  >
                    {formatSyncedTimestamp(lastSyncedAt)}
                  </span>
                )}
              </>
            )}
          </div>
        </div>
        <Input
          id="ai-builder-title-input"
          data-testid="ai-builder-title-input"
          aria-label="Report Title"
          placeholder="Untitled Report"
          maxLength={120}
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
        />
      </div>

      <div
        id="ai-builder-chat-log"
        role="log"
        aria-live="polite"
        aria-label="AI report chat messages"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4"
      >
        {aiError && (
          <AlertBanner
            id="ai-builder-chat-error"
            data-testid="ai-builder-chat-error"
            tone="warning"
            title={aiError.title}
            description={aiError.message}
            onDismiss={onDismissAiError}
          />
        )}

        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-ink">
              LedgerSplit AI
            </span>
          </div>

          <div className="space-y-3 rounded-panel border border-hairline bg-canvas p-3.5 text-body-sm text-ink">
            <p>
              Describe the expense report you want to build. I will match
              members, categories, and grouping into a preview.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {STARTER_PROMPTS.map((prompt, idx) => (
                <Button
                  key={prompt}
                  id={`ai-builder-starter-${idx}`}
                  data-testid={`ai-builder-starter-${idx}`}
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label={prompt}
                  disabled={chatLoading}
                  onClick={() => onSendMessage(prompt)}
                  className="h-auto py-1.5 text-left text-xs whitespace-normal"
                >
                  {prompt}
                </Button>
              ))}
            </div>
          </div>
        </div>

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={cn(
              "flex flex-col gap-2",
              msg.role === "user" ? "items-end" : "items-start",
            )}
          >
            {msg.role === "user" ? (
              <div className="max-w-xs rounded-panel bg-primary px-3.5 py-2 text-body-sm text-on-primary">
                {msg.content}
              </div>
            ) : (
              <div className="w-full space-y-2.5 rounded-panel border border-hairline bg-canvas p-3.5 text-body-sm text-ink">
                <p>{msg.content}</p>

                {msg.interpretedSpec && (
                  <div
                    data-testid="ai-builder-interpreted-spec"
                    className="space-y-2 rounded-panel border border-hairline bg-surface-pearl p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                        Interpreted Spec
                      </span>
                      {msg.resolvedEntities &&
                        msg.resolvedEntities.length > 0 && (
                          <Badge tone="success" size="sm">
                            {msg.resolvedEntities.length} matched
                          </Badge>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone="neutral" size="sm">
                        Window:{" "}
                        {formatTimeWindowLabel(msg.interpretedSpec.timeWindow)}
                      </Badge>
                      <Badge tone="neutral" size="sm">
                        {formatGroupingSummary(msg.interpretedSpec.groupBy)}
                      </Badge>
                      {msg.interpretedSpec.filterCategories.length > 0 && (
                        <Badge tone="category" size="sm">
                          Categories:{" "}
                          {msg.interpretedSpec.filterCategories.join(", ")}
                        </Badge>
                      )}
                      {msg.interpretedSpec.filterIsLocked === true && (
                        <Badge tone="info" size="sm">
                          Locked Only
                        </Badge>
                      )}
                      {msg.interpretedSpec.filterIsLocked === false && (
                        <Badge tone="info" size="sm">
                          Unlocked Only
                        </Badge>
                      )}
                      {msg.interpretedSpec.filterSplitMethods.length > 0 && (
                        <Badge tone="neutral" size="sm">
                          Split: {msg.interpretedSpec.filterSplitMethods.join(", ")}
                        </Badge>
                      )}
                      {msg.interpretedSpec.filterSearch?.trim() && (
                        <Badge tone="neutral" size="sm">
                          {`Search: "${msg.interpretedSpec.filterSearch.trim()}"`}
                        </Badge>
                      )}
                      {msg.resolvedEntities
                        ?.filter((entity) => entity.entityType === "USER")
                        .map((entity) => (
                          <Badge
                            key={`${entity.entityType}:${entity.id}`}
                            tone="info"
                            size="sm"
                          >
                            Paid By: {entity.label}
                          </Badge>
                        ))}
                    </div>
                  </div>
                )}

                {msg.clarificationCandidates &&
                  msg.clarificationCandidates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {msg.clarificationCandidates.map((candidate) => (
                        <Button
                          key={`${candidate.entityType}:${candidate.id}`}
                          id={`ai-builder-clarify-${candidate.id}`}
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-label={`Use ${candidate.label}`}
                          disabled={chatLoading}
                          onClick={() =>
                            onSendMessage(`Use ${candidate.label}`)
                          }
                        >
                          {candidate.label}
                        </Button>
                      ))}
                    </div>
                  )}
              </div>
            )}
          </div>
        ))}

        {chatLoading && (
          <div
            id="ai-builder-chat-loading-status"
            role="status"
            aria-label="Interpreting report prompt"
            className="rounded-panel border border-hairline bg-canvas p-3 text-body-sm text-outline"
          >
            Interpreting report prompt...
          </div>
        )}
      </div>

      <form
        id="ai-builder-chat-form"
        aria-label="AI report chat prompt"
        onSubmit={(e) => {
          e.preventDefault();
          onSendMessage();
        }}
        className="flex shrink-0 items-center gap-2 border-t border-divider-soft bg-canvas p-3"
      >
        <Input
          id="ai-builder-chat-input"
          data-testid="ai-builder-chat-input"
          aria-label="Describe your report"
          placeholder="Ask to adjust columns, filters, or grouping..."
          value={chatInput}
          onChange={(e) => onChatInputChange(e.target.value)}
          disabled={chatLoading}
          containerClassName="min-w-0 flex-1"
        />
        <Button
          id="ai-builder-chat-send-btn"
          data-testid="ai-builder-chat-send-btn"
          type="submit"
          variant="primary"
          size="md"
          aria-label="Send message"
          loading={chatLoading}
          disabled={!chatInput.trim() || chatLoading}
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </Button>
      </form>
    </section>
  );
}
