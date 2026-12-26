"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import {
  LayoutGrid,
  ReceiptText,
  RotateCcw,
  Settings,
  Sparkles,
  Users,
} from "lucide-react";
import { AiHelperChatController } from "@/components/shell/ai-helper-chat-controller";
import { AiHelperThread } from "@/components/shell/ai-helper-thread";
import { useAiHelperSession } from "@/components/shell/hooks/use-ai-helper-session";
import { AI_HELPER_PAGE_CONFIGS } from "@/components/shell/utils/ai-helper-config";
import { Button } from "@/components/ui/button";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";
import { cn } from "@/utils/cn";

const HELPER_CONTEXT_OPTIONS: ReadonlyArray<{
  readonly path: keyof typeof AI_HELPER_PAGE_CONFIGS;
  readonly pageId: (typeof AI_HELPER_PAGE_CONFIGS)[keyof typeof AI_HELPER_PAGE_CONFIGS]["pageId"];
  readonly label: string;
  readonly icon: React.ComponentType<{
    className?: string;
    "aria-hidden"?: boolean;
  }>;
}> = [
  {
    path: "/dashboard",
    pageId: "dashboard",
    label: "Dashboard",
    icon: LayoutGrid,
  },
  {
    path: "/expenses",
    pageId: "expenses",
    label: "Expenses",
    icon: ReceiptText,
  },
  {
    path: "/split-groups",
    pageId: "split-groups",
    label: "Split Groups",
    icon: Users,
  },
  {
    path: "/settings",
    pageId: "settings",
    label: "Settings",
    icon: Settings,
  },
];

function resolveInitialContextPath(
  contextParam: string | null,
): keyof typeof AI_HELPER_PAGE_CONFIGS {
  const normalized = contextParam?.trim().toLowerCase();
  const matched = HELPER_CONTEXT_OPTIONS.find(
    (opt) => opt.pageId === normalized || opt.path === normalized,
  );
  return matched ? matched.path : "/dashboard";
}

export function HelperPageClient() {
  const searchParams = useSearchParams();
  const contextParam = searchParams.get("context");
  const initialPath = resolveInitialContextPath(contextParam);
  const [selectedPath, setSelectedPath] =
    React.useState<keyof typeof AI_HELPER_PAGE_CONFIGS>(initialPath);
  const [trackedParam, setTrackedParam] = React.useState(contextParam);

  if (trackedParam !== contextParam) {
    setTrackedParam(contextParam);
    setSelectedPath(resolveInitialContextPath(contextParam));
  }

  const pageConfig = AI_HELPER_PAGE_CONFIGS[selectedPath];
  const registryEntry = HELPER_PAGE_REGISTRY[pageConfig.pageId];
  const quickChips = React.useMemo(
    () => pageConfig.quickChips.filter((chip) => chip !== "Explain this page"),
    [pageConfig.quickChips],
  );

  const inputRef = React.useRef<HTMLInputElement>(null);
  const handleFocusInput = React.useCallback(() => {
    queueMicrotask(() => inputRef.current?.focus());
  }, []);

  const {
    bindContextSync,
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
    handleRevertMessage,
    handleReconnect,
    handleCancelFlow,
    handleConfirmAction,
    handleCancelAction,
  } = useAiHelperSession({
    pageConfig,
    onFocusInput: handleFocusInput,
    enableInspect: false,
  });

  return (
    <section
      ref={bindContextSync}
      data-testid="helper-page-root"
      aria-label="Ask Helper"
      className="helper-page-shell mx-auto flex w-full max-w-2xl flex-col gap-3"
    >
      <header className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-headline-lg font-semibold tracking-tight text-on-surface">
                Ask Helper
              </h1>
              <p className="text-xs text-on-surface-variant">
                Pick a workspace context to ask questions or run quick actions.
              </p>
            </div>
          </div>

          {messages.length > 0 ? (
            <Button
              id="helper-page-reset-button"
              data-testid="helper-page-reset-button"
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Start a new helper conversation"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={resetSession}
              className="h-11 shrink-0 sm:h-9"
            >
              New chat
            </Button>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <span
            id="helper-context-selector-label"
            className="text-label-sm font-semibold uppercase tracking-wider text-outline"
          >
            Context
          </span>
          <div
            role="group"
            aria-labelledby="helper-context-selector-label"
            data-testid="helper-context-selector"
            className="flex items-center gap-2 overflow-x-auto pb-1"
          >
            {HELPER_CONTEXT_OPTIONS.map((option) => {
              const Icon = option.icon;
              const isSelected = selectedPath === option.path;
              return (
                <Button
                  key={option.pageId}
                  id={`helper-context-option-${option.pageId}`}
                  data-testid={`helper-context-option-${option.pageId}`}
                  type="button"
                  variant={isSelected ? "primary" : "secondary"}
                  size="sm"
                  aria-label={`Use ${option.label} context`}
                  aria-pressed={isSelected}
                  leftIcon={
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        isSelected ? "text-on-primary" : "text-outline",
                      )}
                      aria-hidden={true}
                    />
                  }
                  onClick={() => setSelectedPath(option.path)}
                  className="h-11 shrink-0 px-3.5 text-xs font-semibold sm:h-9"
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
          <p
            data-testid="helper-context-purpose"
            className="text-xs text-on-surface-variant"
          >
            {registryEntry.purpose}
          </p>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-panel border border-hairline bg-canvas shadow-xs">
        <AiHelperThread
          idPrefix="helper-page"
          isDedicatedPage
          fallbackReason={fallbackReason}
          pageDisplayName={pageConfig.displayName}
          isReconnecting={isReconnecting}
          onReconnect={() => void handleReconnect()}
          reconnectFeedback={reconnectFeedback}
          messages={messages}
          onRevertMessage={handleRevertMessage}
          isSending={isSending}
          errorBanner={errorBanner}
          onDismissErrorBanner={() => setErrorBanner(null)}
        />

        <div className="shrink-0 border-t border-divider-soft bg-canvas pb-safe-footer">
          <AiHelperChatController
            mode={controllerMode}
            quickChips={quickChips}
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
          />
        </div>
      </div>
    </section>
  );
}
