"use client";

import * as React from "react";
import Image from "next/image";
import {
  ArrowUp,
  RefreshCw,
  RotateCcw,
  Square,
} from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/close-button";
import { Input } from "@/components/ui/input";
import type { AiBuilderChatDataResource } from "@/dto/ai-reports";
import type { ReportSpecRequest } from "@/dto/report-templates";
import type { ReportExecutionDataResource } from "@/dto/reports";
import {
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_INSPECT_TARGET_ID,
  AI_REPORT_PENDING_ACTION,
  type AiReportFallbackReason,
  type AiReportInspectedTarget,
  type AiReportPendingAction,
  type AiReportResponseSource,
} from "@/utils/ai-report-ui-types";
import { cn } from "@/utils/cn";
import { AiBuilderDefaultBehaviorForm } from "./ai-builder-default-behavior-form";

const STARTER_PROMPTS = [
  "Add filter",
  "Remove filter",
  "Add column",
  "Remove column",
  "Cycle",
  "Default behavior",
];

const DEFAULT_BEHAVIOR_MENU_PROMPTS = [
  "Default sort by",
  "Always-active filter",
];

function getSelectedTargetActionChips(
  target: AiReportInspectedTarget,
): string[] {
  switch (target.id) {
    case AI_REPORT_INSPECT_TARGET_ID.TIME_WINDOW:
      return ["Trailing 3 cycles", "Year to date", "Single cycle"];
    case AI_REPORT_INSPECT_TARGET_ID.GROUPING_METRICS:
      return ["Group by category", "Group by paid by", "Switch to itemized"];
    case AI_REPORT_INSPECT_TARGET_ID.FILTER_BAR:
      return ["Remove filter"];
    case AI_REPORT_INSPECT_TARGET_ID.TITLE_SUMMARY:
      return ["Rename report"];
    case AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT:
    case AI_REPORT_INSPECT_TARGET_ID.DATA_TABLE:
    default:
      return ["Allow sort", "Add filter by it", "Group by it", "Remove column"];
  }
}

export interface AiBuilderChatPaneProps {
  title: string;
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    previewLabel?: string;
    previewSnippet?: string;
    previewImageDataUrl?: string | null;
    responseSource?: AiReportResponseSource;
    clarificationCandidates?: AiBuilderChatDataResource["clarificationCandidates"];
  }>;
  chatInput: string;
  chatLoading: boolean;
  aiError: { title: string; message: string } | null;
  fallbackReason?: AiReportFallbackReason | null;
  isReconnecting?: boolean;
  reconnectFeedback?: string | null;
  isInspecting?: boolean;
  selectedTarget?: AiReportInspectedTarget | null;
  pendingAction?: AiReportPendingAction | null;
  contextualChips?: string[];
  defaultBehaviorMode?: "menu" | "sort" | "filter" | null;
  onCancelSubflow?: () => void;
  defaultBehaviorColumns?: ReportExecutionDataResource["columns"];
  enabledSortFields?: readonly string[];
  defaultFilterCategories?: string[];
  visibleOnMobile: boolean;
  onClose: () => void;
  onTitleChange: (value: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (overridePrompt?: string) => void;
  onCancelRequest?: () => void;
  onRevertMessage?: (id: string) => void;
  onDismissAiError: () => void;
  onStartInspect?: () => void;
  onCancelDefaultBehavior?: () => void;
  onSubmitDefaultSort?: (
    rules: Array<{
      field: ReportSpecRequest["sort"]["field"];
      direction: ReportSpecRequest["sort"]["direction"];
    }>,
  ) => void;
  onSubmitDefaultFilters?: (categories: string[]) => void;
  onReconnect?: () => void;
}

export function AiBuilderChatPane({
  title,
  messages,
  chatInput,
  chatLoading,
  aiError,
  fallbackReason = null,
  isReconnecting = false,
  reconnectFeedback = null,
  isInspecting = false,
  selectedTarget = null,
  pendingAction = null,
  contextualChips = [],
  defaultBehaviorMode = null,
  onCancelSubflow,
  defaultBehaviorColumns = [],
  enabledSortFields = [],
  defaultFilterCategories = [],
  visibleOnMobile,
  onClose,
  onTitleChange,
  onChatInputChange,
  onSendMessage,
  onCancelRequest,
  onRevertMessage,
  onDismissAiError,
  onStartInspect,
  onCancelDefaultBehavior,
  onSubmitDefaultSort,
  onSubmitDefaultFilters,
  onReconnect,
}: AiBuilderChatPaneProps) {
  const threadRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const lastScrolledCountRef = React.useRef<number>(0);
  const lastScrolledLoadingRef = React.useRef<boolean>(false);

  return (
    <section
      aria-label="AI report chat"
      data-testid="ai-builder-chat-pane"
      data-ai-report-root="true"
      className={cn(
        "dialog-split-chat-pane min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-card border border-hairline bg-canvas text-on-surface shadow-xl lg:flex",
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
        ref={threadRef}
        id="ai-builder-chat-log"
        role="log"
        aria-live="polite"
        aria-label="AI report chat messages"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4"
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

        <div className="flex flex-col items-start gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            LedgerSplit AI
          </span>

          <div className="w-fit max-w-xs self-start space-y-2 rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface">
            <p className="leading-relaxed">
              {fallbackReason
                ? `${AI_REPORT_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL}. Pick from the quick actions below to update your report.`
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
          </div>
        </div>

        {messages.map((msg, msgIdx) => {
          const isLatestActivePrompt =
            msgIdx === messages.length - 1 &&
            msg.role === "assistant" &&
            defaultBehaviorMode !== "menu" &&
            Boolean(onCancelSubflow) &&
            Boolean(
              pendingAction || contextualChips.length > 0 || selectedTarget,
            );
          return (
          <div
            key={msg.id}
            data-testid={`ai-builder-msg-${msg.role}-${msg.id}`}
            data-role={msg.role}
            className={cn(
              "flex flex-col gap-1.5",
              msg.role === "user" ? "items-end" : "items-start",
            )}
          >
            {msg.role === "user" ? (
              <>
                <div className="max-w-xs rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-sm text-on-primary">
                  {msg.previewLabel && msg.previewImageDataUrl ? (
                    <div
                      data-testid="ai-report-inspect-preview"
                      className="flex flex-col gap-1.5"
                    >
                      <Image
                        src={msg.previewImageDataUrl}
                        alt={msg.previewLabel}
                        width={320}
                        height={160}
                        unoptimized
                        className="h-auto max-h-40 w-full rounded-xl bg-canvas object-contain"
                      />
                      <span className="text-label-sm font-semibold text-on-primary">
                        {msg.content}
                      </span>
                    </div>
                  ) : (
                    <span>{msg.content}</span>
                  )}
                </div>
                {onRevertMessage ? (
                  <Button
                    id={`ai-builder-revert-${msg.id}`}
                    data-testid="ai-builder-revert-msg"
                    type="button"
                    aria-label="Revert to this message"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      onRevertMessage(msg.id);
                      queueMicrotask(() => inputRef.current?.focus());
                    }}
                    className="h-11 w-11 sm:h-7 sm:w-7 rounded-full p-0 text-outline hover:text-on-surface"
                  >
                    <RotateCcw
                      className="h-3 w-3 shrink-0"
                      aria-hidden="true"
                    />
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <span className="text-xs font-semibold text-on-surface-variant">
                  LedgerSplit AI
                </span>
                <div className="w-fit max-w-xs self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2 text-sm text-on-surface">
                  <p className="leading-relaxed">
                    {msg.content}
                    {isLatestActivePrompt ? (
                      <>
                        {" "}
                        <button
                          id="ai-builder-inline-cancel"
                          data-testid="ai-builder-inline-cancel"
                          type="button"
                          aria-label="Cancel current step"
                          onClick={onCancelSubflow}
                          className="inline-flex min-h-11 cursor-pointer items-center px-2 font-medium text-danger underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary-focus sm:min-h-8"
                        >
                          cancel
                        </button>
                      </>
                    ) : null}
                  </p>
                </div>

                {msg.clarificationCandidates &&
                  msg.clarificationCandidates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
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
              </>
            )}
          </div>
          );
        })}

        {chatLoading && (
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-xs font-semibold text-on-surface-variant">
              LedgerSplit AI
            </span>
            <div
              id="ai-builder-chat-loading-status"
              data-testid="ai-builder-chat-loading-status"
              role="status"
              aria-label="Interpreting report prompt"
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
        )}
        <div
          aria-hidden="true"
          data-testid="ai-builder-scroll-anchor"
          ref={(el) => {
            if (!el) return;
            const changed =
              lastScrolledCountRef.current !== messages.length ||
              lastScrolledLoadingRef.current !== chatLoading;
            if (changed) {
              lastScrolledCountRef.current = messages.length;
              lastScrolledLoadingRef.current = chatLoading;
              const container = threadRef.current;
              if (container) {
                container.scrollTop = container.scrollHeight;
              }
              if (typeof el.scrollIntoView === "function") {
                el.scrollIntoView({ behavior: "smooth", block: "end" });
              }
            }
          }}
        />
      </div>

      <div className="shrink-0 border-t border-divider-soft bg-canvas">
        <div className="flex flex-col gap-2.5 p-3">
          {(defaultBehaviorMode === "sort" || defaultBehaviorMode === "filter") &&
          onCancelDefaultBehavior &&
          onSubmitDefaultSort &&
          onSubmitDefaultFilters ? (
            <AiBuilderDefaultBehaviorForm
              mode={defaultBehaviorMode}
              columns={defaultBehaviorColumns}
              enabledSortFields={enabledSortFields}
              initialCategories={defaultFilterCategories}
              disabled={chatLoading}
              onCancel={onCancelDefaultBehavior}
              onSubmitSort={onSubmitDefaultSort}
              onSubmitFilters={onSubmitDefaultFilters}
            />
          ) : (
            <>
              <div
                data-testid="ai-builder-quick-chips"
                className="flex flex-nowrap gap-1.5 overflow-x-auto scrollbar-none lg:flex-wrap"
              >
                {(defaultBehaviorMode === "menu"
                  ? DEFAULT_BEHAVIOR_MENU_PROMPTS
                  : contextualChips.length > 0
                    ? contextualChips
                    : selectedTarget
                      ? getSelectedTargetActionChips(selectedTarget)
                      : STARTER_PROMPTS
                ).map((prompt, idx) => (
                  <Button
                    key={prompt}
                    id={
                      defaultBehaviorMode === "menu"
                        ? `ai-builder-default-menu-${idx}`
                        : selectedTarget
                          ? `ai-builder-action-chip-${idx}`
                          : `ai-builder-starter-${idx}`
                    }
                    data-testid={
                      defaultBehaviorMode === "menu"
                        ? `ai-builder-default-menu-${idx}`
                        : selectedTarget
                          ? `ai-builder-action-chip-${idx}`
                          : `ai-builder-starter-${idx}`
                    }
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label={prompt}
                    disabled={chatLoading}
                    onClick={() => onSendMessage(prompt)}
                  >
                    {prompt}
                  </Button>
                ))}
                {defaultBehaviorMode === "menu" && onCancelDefaultBehavior ? (
                  <Button
                    id="ai-builder-default-menu-cancel"
                    data-testid="ai-builder-default-menu-cancel"
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label="Cancel"
                    disabled={chatLoading}
                    onClick={onCancelDefaultBehavior}
                  >
                    Cancel
                  </Button>
                ) : null}
                {defaultBehaviorMode !== "menu" &&
                onStartInspect &&
                (pendingAction === AI_REPORT_PENDING_ACTION.ADD_FILTER ||
                  pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_FILTER ||
                  pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_COLUMN ||
                  (!pendingAction && contextualChips.length === 0)) ? (
                  <Button
                    id="ai-report-select-component-btn"
                    data-testid="ai-report-select-component-btn"
                    type="button"
                    variant={isInspecting ? "primary" : "secondary"}
                    size="sm"
                    aria-label="Select component"
                    aria-pressed={isInspecting}
                    disabled={chatLoading}
                    onClick={onStartInspect}
                    className="hidden shrink-0 lg:inline-flex"
                  >
                    Select component
                  </Button>
                ) : null}
              </div>

              <form
                id="ai-builder-chat-form"
                aria-label="AI report chat prompt"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSendMessage();
                }}
                className="flex items-center gap-2"
              >
                <Input
                  ref={inputRef}
                  id="ai-builder-chat-input"
                  data-testid="ai-builder-chat-input"
                  aria-label="Describe your report"
                  placeholder="Ask to adjust columns, filters, or grouping..."
                  value={chatInput}
                  onChange={(e) => onChatInputChange(e.target.value)}
                  disabled={chatLoading}
                  containerClassName="min-w-0 flex-1"
                />
                {chatLoading && onCancelRequest ? (
                  <Button
                    id="ai-builder-chat-stop-btn"
                    data-testid="ai-builder-chat-stop-btn"
                    type="button"
                    variant="primary-icon-circle"
                    size="lg"
                    aria-label="Stop request"
                    onClick={() => {
                      onCancelRequest();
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
                      <ArrowUp
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                    ) : null}
                  </Button>
                )}
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
