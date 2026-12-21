"use client";

import * as React from "react";
import Image from "next/image";
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Crosshair,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/close-button";
import { Input } from "@/components/ui/input";
import type { AiBuilderChatDataResource } from "@/dto/ai-reports";
import type { ReportSpecResource } from "@/dto/report-templates";
import {
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_RESPONSE_SOURCE,
  type AiReportFallbackReason,
  type AiReportInspectedTarget,
  type AiReportResponseSource,
  type DeterministicOptionGroupKey,
  type DeterministicReportOptionCatalog,
} from "@/utils/ai-report-ui-types";
import { cn } from "@/utils/cn";
import {
  formatGroupingSummary,
  formatTimeWindowLabel,
} from "@/app/(app)/reports/utils/report-viewer-helpers";
import { DeterministicReportControls } from "./deterministic-report-controls";

const STARTER_PROMPTS = [
  "Food spend by member this month",
  "Locked vs open utilities last 3 months",
  "Top categories year to date",
];

export interface AiBuilderChatPaneProps {
  title: string;
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    responseSource?: AiReportResponseSource;
    interpretedSpec?: ReportSpecResource | null;
    resolvedEntities?: AiBuilderChatDataResource["resolvedEntities"];
    clarificationCandidates?: AiBuilderChatDataResource["clarificationCandidates"];
  }>;
  chatInput: string;
  chatLoading: boolean;
  aiError: { title: string; message: string } | null;
  optionCatalog?: DeterministicReportOptionCatalog;
  fallbackReason?: AiReportFallbackReason | null;
  isReconnecting?: boolean;
  reconnectFeedback?: string | null;
  isInspecting?: boolean;
  selectedTarget?: AiReportInspectedTarget | null;
  visibleOnMobile: boolean;
  onClose: () => void;
  onTitleChange: (value: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (overridePrompt?: string) => void;
  onDismissAiError: () => void;
  onSelectDeterministicOption?: (
    key: DeterministicOptionGroupKey,
    value: string | string[] | boolean | null,
  ) => void;
  onStartInspect?: () => void;
  onClearSelectedTarget?: () => void;
  onReconnect?: () => void;
}

export function AiBuilderChatPane({
  title,
  messages,
  chatInput,
  chatLoading,
  aiError,
  optionCatalog,
  fallbackReason = null,
  isReconnecting = false,
  reconnectFeedback = null,
  isInspecting = false,
  selectedTarget = null,
  visibleOnMobile,
  onClose,
  onTitleChange,
  onChatInputChange,
  onSendMessage,
  onDismissAiError,
  onSelectDeterministicOption,
  onStartInspect,
  onClearSelectedTarget,
  onReconnect,
}: AiBuilderChatPaneProps) {
  const [controlsOpen, setControlsOpen] = React.useState(true);

  return (
    <section
      aria-label="AI report chat"
      data-testid="ai-builder-chat-pane"
      data-ai-report-root="true"
      className={cn(
        "dialog-split-chat-pane min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-card border border-hairline bg-surface-pearl text-on-surface shadow-xl lg:flex",
        visibleOnMobile ? "flex" : "hidden",
      )}
    >
      <header className="shrink-0 space-y-2 border-b border-divider-soft bg-canvas px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="ai-builder-title-input"
            className="text-xs font-semibold text-on-surface"
          >
            Report Title
          </label>
          <CloseButton
            id="ai-builder-close-btn"
            data-testid="ai-builder-close-btn"
            ariaLabel="Close dialog"
            onClick={onClose}
          />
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
      </header>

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
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </span>
              <span className="text-xs font-semibold text-ink">
                LedgerSplit AI
              </span>
              {fallbackReason ? (
                <Badge tone="neutral" size="sm">
                  {AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_BADGE}
                </Badge>
              ) : null}
            </div>
            {onStartInspect ? (
              <Button
                id="ai-report-select-component-btn"
                data-testid="ai-report-select-component-btn"
                type="button"
                variant={isInspecting ? "primary" : "secondary"}
                size="sm"
                aria-label="Select component"
                aria-pressed={isInspecting}
                disabled={chatLoading}
                leftIcon={
                  <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                }
                onClick={onStartInspect}
                className="shrink-0"
              >
                Select component
              </Button>
            ) : null}
          </div>

          <div className="space-y-3 rounded-panel border border-hairline bg-canvas p-3.5 text-body-sm text-ink">
            <p>
              {fallbackReason
                ? `${AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL}. Pick from the deterministic filters and behaviors below to update your report.`
                : "Describe the expense report you want to build. I will match members, categories, and grouping into a preview."}
            </p>
            {fallbackReason && onReconnect ? (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Button
                  id="ai-report-builder-retry-live"
                  data-testid="ai-report-builder-retry-live"
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label="Reconnect live AI"
                  loading={isReconnecting}
                  disabled={chatLoading || isReconnecting}
                  leftIcon={
                    !isReconnecting ? (
                      <RefreshCw
                        className="h-3 w-3 shrink-0"
                        aria-hidden="true"
                      />
                    ) : undefined
                  }
                  onClick={onReconnect}
                  className="shrink-0"
                >
                  {isReconnecting
                    ? AI_REPORT_CLIENT_MESSAGES.RECONNECTING_LABEL
                    : AI_REPORT_CLIENT_MESSAGES.RECONNECT_LABEL}
                </Button>
                {reconnectFeedback ? (
                  <span
                    data-testid="ai-report-builder-reconnect-feedback"
                    className="text-label-sm text-outline"
                  >
                    {reconnectFeedback}
                  </span>
                ) : null}
              </div>
            ) : null}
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

        {optionCatalog && onSelectDeterministicOption ? (
          <div className="rounded-panel border border-hairline bg-canvas p-3">
            <button
              id="ai-builder-controls-toggle"
              data-testid="ai-builder-controls-toggle"
              type="button"
              onClick={() => setControlsOpen((prev) => !prev)}
              aria-expanded={controlsOpen}
              className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-on-surface"
            >
              <span>Filters &amp; Report Behaviors</span>
              {controlsOpen ? (
                <ChevronUp
                  className="h-3.5 w-3.5 shrink-0 text-outline"
                  aria-hidden="true"
                />
              ) : (
                <ChevronDown
                  className="h-3.5 w-3.5 shrink-0 text-outline"
                  aria-hidden="true"
                />
              )}
            </button>
            {controlsOpen ? (
              <div className="mt-2.5">
                <DeterministicReportControls
                  catalog={optionCatalog}
                  onSelectOption={onSelectDeterministicOption}
                  compact
                  disabled={chatLoading}
                />
              </div>
            ) : null}
          </div>
        ) : null}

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
                {msg.responseSource === AI_REPORT_RESPONSE_SOURCE.INTERNAL ? (
                  <div className="flex items-center gap-1.5">
                    <Badge tone="neutral" size="sm">
                      {AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_BADGE}
                    </Badge>
                  </div>
                ) : null}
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

      <div className="shrink-0 border-t border-divider-soft bg-canvas">
        {selectedTarget ? (
          <div className="flex items-center gap-2 border-b border-divider-soft px-3 py-2">
            <div
              data-testid="ai-report-selected-target-chip"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-panel border border-hairline bg-surface-pearl px-2.5 py-1.5 text-xs text-on-surface"
            >
              {selectedTarget.previewImageDataUrl ? (
                <Image
                  src={selectedTarget.previewImageDataUrl}
                  alt={selectedTarget.label}
                  width={48}
                  height={32}
                  unoptimized
                  className="h-8 w-12 shrink-0 rounded border border-hairline bg-canvas object-cover"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold leading-tight">
                  {selectedTarget.label}
                </p>
                {selectedTarget.textSnippet ? (
                  <p className="truncate text-label-sm text-outline">
                    {selectedTarget.textSnippet}
                  </p>
                ) : null}
              </div>
              {onClearSelectedTarget ? (
                <button
                  id="ai-report-clear-selected-target-btn"
                  data-testid="ai-report-clear-selected-target-btn"
                  type="button"
                  aria-label="Remove selected component"
                  onClick={onClearSelectedTarget}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-outline hover:bg-canvas hover:text-on-surface"
                >
                  <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <form
          id="ai-builder-chat-form"
          aria-label="AI report chat prompt"
          onSubmit={(e) => {
            e.preventDefault();
            onSendMessage();
          }}
          className="flex items-center gap-2 p-3"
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
            variant="primary-icon-circle"
            size="lg"
            aria-label="Send message"
            loading={chatLoading}
            disabled={!chatInput.trim() || chatLoading}
            className="shrink-0"
          >
            {!chatLoading ? (
              <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
          </Button>
        </form>
      </div>
    </section>
  );
}
