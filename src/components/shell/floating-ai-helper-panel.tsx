"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";
import type { AlertBannerProps } from "@/components/ui/alert-banner";
import { FloatingPanel } from "@/components/ui/floating-panel";
import type { ChatEntry } from "@/utils/ai-helper-ui-types";
import {
  AiHelperChatController,
  type ChatControllerMode,
} from "./ai-helper-chat-controller";
import { AiHelperThread } from "./ai-helper-thread";
import type { HelperFallbackReason } from "./utils/ai-helper-client";
import type { GuidedFlowPromptMeta } from "./utils/ai-helper-guided-flow";

export interface FloatingAiHelperPanelProps {
  isOpen: boolean;
  onMinimize: () => void;
  onClose: () => void;
  controllerMode: ChatControllerMode;
  quickChips: readonly string[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSendMessage: (value: string) => void;
  isSending: boolean;
  onCancelRequest?: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  guidedPromptMeta: GuidedFlowPromptMeta | null;
  onCancelGuidedFlow: () => void;
  isConfirmingAction: boolean;
  confirmFailed: boolean;
  onConfirmAction: () => void;
  onCancelAction: () => void;
  canEditInForm: boolean;
  onEditInForm: () => void;
  fallbackReason: HelperFallbackReason | null;
  pageDisplayName: string;
  isReconnecting: boolean;
  onReconnect: () => void;
  reconnectFeedback: string | null;
  messages: readonly ChatEntry[];
  onRevertMessage: (id: string) => void;
  errorBanner: Pick<AlertBannerProps, "tone" | "title" | "description"> | null;
  onDismissErrorBanner: () => void;
}

export function FloatingAiHelperPanel({
  isOpen,
  onMinimize,
  onClose,
  controllerMode,
  quickChips,
  draft,
  onDraftChange,
  onSendMessage,
  isSending,
  onCancelRequest,
  inputRef,
  guidedPromptMeta,
  onCancelGuidedFlow,
  isConfirmingAction,
  confirmFailed,
  onConfirmAction,
  onCancelAction,
  canEditInForm,
  onEditInForm,
  fallbackReason,
  pageDisplayName,
  isReconnecting,
  onReconnect,
  reconnectFeedback,
  messages,
  onRevertMessage,
  errorBanner,
  onDismissErrorBanner,
}: FloatingAiHelperPanelProps) {
  return (
    <FloatingPanel
      open={isOpen}
      onMinimize={onMinimize}
      onClose={onClose}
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
          quickChips={quickChips}
          draft={draft}
          onDraftChange={onDraftChange}
          onSendMessage={onSendMessage}
          isSending={isSending}
          onCancelRequest={onCancelRequest}
          inputRef={inputRef}
          guidedPromptMeta={guidedPromptMeta}
          onCancelGuidedFlow={onCancelGuidedFlow}
          isConfirmingAction={isConfirmingAction}
          confirmFailed={confirmFailed}
          onConfirmAction={onConfirmAction}
          onCancelAction={onCancelAction}
          canEditInForm={canEditInForm}
          onEditInForm={onEditInForm}
        />
      }
      id="floating-ai-helper-panel"
      testId="floating-ai-helper-panel"
      scrollBody={false}
      className="pointer-events-auto flex max-h-full min-h-0 w-full flex-col overflow-hidden"
    >
      <AiHelperThread
        idPrefix="floating-ai-helper"
        fallbackReason={fallbackReason}
        pageDisplayName={pageDisplayName}
        isReconnecting={isReconnecting}
        onReconnect={onReconnect}
        reconnectFeedback={reconnectFeedback}
        messages={messages}
        onRevertMessage={onRevertMessage}
        isSending={isSending}
        hasActiveSubflow={
          controllerMode === "GUIDED_FORM" || controllerMode === "CONFIRMATION"
        }
        onCancelSubflow={
          controllerMode === "GUIDED_FORM"
            ? onCancelGuidedFlow
            : onCancelAction
        }
        errorBanner={errorBanner}
        onDismissErrorBanner={onDismissErrorBanner}
      />
    </FloatingPanel>
  );
}
