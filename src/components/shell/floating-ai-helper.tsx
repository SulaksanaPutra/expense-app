"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveGroup } from "./active-group-context";
import { AiHelperInspectOverlay } from "./ai-helper-inspect-overlay";
import { FloatingAiHelperPanel } from "./floating-ai-helper-panel";
import { useAiHelperSession } from "./hooks/use-ai-helper-session";
import { resolveAiHelperPageConfig } from "./utils/ai-helper-config";

export function FloatingAiHelper() {
  const { pathname } = useActiveGroup();
  const pageConfig = resolveAiHelperPageConfig(pathname);
  const [isOpen, setIsOpen] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const handleFocusInput = React.useCallback(() => {
    queueMicrotask(() => inputRef.current?.focus());
  }, []);
  const handleStartInspect = React.useCallback(() => setIsOpen(false), []);
  const handleEndInspect = React.useCallback(() => setIsOpen(true), []);

  const {
    bindContextSync,
    isInspecting,
    messages,
    draft,
    setDraft,
    isSending,
    isReconnecting,
    reconnectFeedback,
    fallbackReason,
    guidedPromptMeta,
    errorBanner,
    setErrorBanner,
    controllerMode,
    canEditInForm,
    isConfirmingAction,
    confirmFailed,
    resetSession,
    sendMessage,
    handleCancelRequest,
    handleEditInForm,
    handleInspectSelect,
    handleInspectCancel,
    handleRevertMessage,
    handleReconnect,
    handleCancelFlow,
    handleConfirmAction,
    handleCancelAction,
  } = useAiHelperSession({
    pageConfig,
    onFocusInput: handleFocusInput,
    enableInspect: true,
    onStartInspect: handleStartInspect,
    onEndInspect: handleEndInspect,
  });

  const handleClose = React.useCallback(() => {
    setIsOpen(false);
    resetSession();
  }, [resetSession]);

  if (!pageConfig) return null;

  return (
    <>
      <AiHelperInspectOverlay
        active={isInspecting}
        onSelect={handleInspectSelect}
        onCancel={handleInspectCancel}
      />
      <div
        ref={bindContextSync}
        data-ai-helper-root="true"
        className="pointer-events-none fixed right-6 top-4 bottom-6 z-40 hidden w-96 flex-col items-end justify-end gap-3 lg:flex"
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
          onCancelRequest={handleCancelRequest}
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
          className="floating-panel-shadow pointer-events-auto inline-flex shrink-0"
        >
          Ask Helper
        </Button>
      </div>
    </>
  );
}
