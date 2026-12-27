"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, RefreshCw, RotateCcw } from "lucide-react";
import { AlertBanner, type AlertBannerProps } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import type { ChatEntry } from "@/utils/ai-helper-ui-types";
import { ActionPreviewCard } from "./action-preview-card";
import {
  HELPER_CLIENT_MESSAGES,
  type HelperFallbackReason,
} from "./utils/ai-helper-client";
import { getFallbackNotice } from "./utils/ai-helper-handoff";

export interface AiHelperThreadProps {
  idPrefix?: string;
  isDedicatedPage?: boolean;
  fallbackReason: HelperFallbackReason | null;
  pageDisplayName: string;
  isReconnecting: boolean;
  onReconnect: () => void;
  reconnectFeedback: string | null;
  messages: readonly ChatEntry[];
  onRevertMessage: (id: string) => void;
  isSending: boolean;
  hasActiveSubflow?: boolean;
  onCancelSubflow?: () => void;
  errorBanner: Pick<AlertBannerProps, "tone" | "title" | "description"> | null;
  onDismissErrorBanner: () => void;
}

export function AiHelperThread({
  idPrefix = "floating-ai-helper",
  isDedicatedPage = false,
  fallbackReason,
  pageDisplayName,
  isReconnecting,
  onReconnect,
  reconnectFeedback,
  messages,
  onRevertMessage,
  isSending,
  hasActiveSubflow = false,
  onCancelSubflow,
  errorBanner,
  onDismissErrorBanner,
}: AiHelperThreadProps) {
  const threadRef = React.useRef<HTMLDivElement | null>(null);
  const lastScrolledCountRef = React.useRef<number>(0);
  const lastScrolledLoadingRef = React.useRef<boolean>(false);
  const lastScrolledErrorRef = React.useRef<boolean>(false);

  const welcomeMessage = fallbackReason
    ? `${HELPER_CLIENT_MESSAGES.INTERNAL_MODE_OFFLINE_LABEL} ${getFallbackNotice(fallbackReason)}`
    : isDedicatedPage
      ? `Context set to ${pageDisplayName}. Ask a question or choose a quick action below.`
      : `Ask about any section of ${pageDisplayName} or choose a quick action below to get started.`;

  return (
    <div
      ref={threadRef}
      id={`${idPrefix}-thread`}
      data-testid={`${idPrefix}-thread`}
      role="log"
      aria-live="polite"
      aria-label="LedgerSplit Helper messages"
      className="flex min-h-0 flex-auto flex-col gap-3 overflow-y-auto scroll-pt-4 scroll-pb-4 overscroll-contain p-4"
    >
      <div className="flex flex-col items-start gap-1.5">
        <span className="text-xs font-semibold text-on-surface-variant">
          LedgerSplit Helper
        </span>
        <div
          data-testid={`${idPrefix}-welcome`}
          title={
            fallbackReason ? getFallbackNotice(fallbackReason) : undefined
          }
          className="w-fit max-w-xs self-start space-y-2 rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface sm:max-w-md"
        >
          <p className="leading-relaxed">{welcomeMessage}</p>
          {fallbackReason ? (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button
                id={`${idPrefix}-retry-live`}
                data-testid={`${idPrefix}-retry-live`}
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
                onClick={onReconnect}
                className="shrink-0"
              >
                {isReconnecting
                  ? HELPER_CLIENT_MESSAGES.RECONNECTING_LABEL
                  : HELPER_CLIENT_MESSAGES.RETRY_LIVE_LABEL}
              </Button>
              {reconnectFeedback ? (
                <span
                  data-testid={`${idPrefix}-reconnect-feedback`}
                  className="text-label-sm text-outline"
                >
                  {reconnectFeedback}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {messages.map((entry, entryIdx) => {
        const isLatestActivePrompt =
          entryIdx === messages.length - 1 &&
          entry.role === "assistant" &&
          hasActiveSubflow &&
          Boolean(onCancelSubflow);

        return entry.role === "user" ? (
          <div
            key={entry.id}
            data-testid={`${idPrefix}-user-msg`}
            className="flex flex-col items-end gap-1"
          >
            <div className="max-w-xs rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-sm text-on-primary sm:max-w-md">
              {entry.previewLabel && entry.previewImageDataUrl ? (
                <div
                  data-testid={`${idPrefix}-inspect-preview`}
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
                      data-testid={`${idPrefix}-inspect-preview-chip`}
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
              id={`${idPrefix}-revert-${entry.id}`}
              data-testid={`${idPrefix}-revert-msg`}
              aria-label="Revert to this message"
              variant="ghost"
              size="sm"
              onClick={() => onRevertMessage(entry.id)}
              className="h-11 w-11 sm:h-7 sm:w-7 rounded-full p-0 text-outline hover:text-on-surface"
            >
              <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <div
            key={entry.id}
            data-testid={`${idPrefix}-assistant-msg`}
            className="flex flex-col items-start gap-1.5"
          >
            <span className="text-xs font-semibold text-on-surface-variant">
              LedgerSplit Helper
            </span>
            <div className="w-fit max-w-xs self-start rounded-2xl rounded-bl-sm bg-surface-container-low px-3.5 py-2 text-sm text-on-surface sm:max-w-md">
              <p className="leading-relaxed">
                {entry.resource.message}
                {isLatestActivePrompt ? (
                  <>
                    {" "}
                    <button
                      id={`${idPrefix}-inline-cancel`}
                      data-testid={`${idPrefix}-inline-cancel`}
                      type="button"
                      aria-label="Cancel current step"
                      disabled={isSending}
                      onClick={onCancelSubflow}
                      className="inline-flex min-h-11 cursor-pointer items-center px-2 font-medium text-danger underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary-focus disabled:pointer-events-none disabled:opacity-50 sm:min-h-8"
                    >
                      cancel
                    </button>
                  </>
                ) : null}
              </p>
            </div>
            {entry.resource.kind === "ACTION_PROPOSAL" &&
            entry.resource.actionProposal ? (
              <div className="w-full max-w-xs sm:max-w-md">
                <ActionPreviewCard
                  id={`${idPrefix}-action-${entry.id}`}
                  proposal={{
                    ...entry.resource.actionProposal,
                    previewFields: Array.isArray(
                      entry.resource.actionPreviewFields,
                    )
                      ? entry.resource.actionPreviewFields
                      : [],
                  }}
                  hideActions
                  status={entry.proposalStatus ?? "READY"}
                  errorMessage={entry.proposalError ?? null}
                />
              </div>
            ) : null}
            {entry.resource.redirectProposal ? (
              <div
                data-testid={`${idPrefix}-redirect-card`}
                className="w-full max-w-xs space-y-2 rounded-panel border border-hairline bg-canvas p-3 sm:max-w-md"
              >
                {entry.resource.redirectProposal.reason !==
                entry.resource.message ? (
                  <p className="text-xs text-on-surface-variant">
                    {entry.resource.redirectProposal.reason}
                  </p>
                ) : null}
                <Link
                  id={`${idPrefix}-redirect-${entry.id}`}
                  data-testid={`${idPrefix}-redirect-link`}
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
        );
      })}

      {isSending ? (
        <div className="flex flex-col items-start gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            LedgerSplit Helper
          </span>
          <div
            id={`${idPrefix}-loading-status`}
            data-testid={`${idPrefix}-loading-status`}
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
          id={`${idPrefix}-error-banner`}
          data-testid={`${idPrefix}-error-banner`}
          tone={errorBanner.tone}
          title={errorBanner.title}
          description={errorBanner.description}
          onDismiss={onDismissErrorBanner}
        />
      ) : null}
      <div
        aria-hidden="true"
        data-testid={`${idPrefix}-scroll-anchor`}
        ref={(el) => {
          if (!el) return;
          const hasError = Boolean(errorBanner);
          const changed =
            lastScrolledCountRef.current !== messages.length ||
            lastScrolledLoadingRef.current !== isSending ||
            lastScrolledErrorRef.current !== hasError;
          if (changed) {
            lastScrolledCountRef.current = messages.length;
            lastScrolledLoadingRef.current = isSending;
            lastScrolledErrorRef.current = hasError;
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
  );
}
