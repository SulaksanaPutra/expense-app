"use client";

import * as React from "react";
import { Send, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type {
  ChatControllerMode,
  GuidedFlowPromptMeta,
} from "@/utils/ai-helper-ui-types";

export type { ChatControllerMode };

export interface AiHelperChatControllerProps {
  mode: ChatControllerMode;
  quickChips: readonly string[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSendMessage: (value: string) => void;
  isSending: boolean;
  onCancelRequest?: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  guidedPromptMeta: GuidedFlowPromptMeta | null;
  onCancelGuidedFlow: () => void;
  isConfirmingAction: boolean;
  confirmFailed: boolean;
  onConfirmAction: () => void;
  onCancelAction: () => void;
  onEditInForm?: () => void;
  canEditInForm?: boolean;
}

export function AiHelperChatController({
  mode,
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
  onEditInForm,
  canEditInForm,
}: AiHelperChatControllerProps) {
  const stepKey = guidedPromptMeta
    ? `${guidedPromptMeta.action}-${guidedPromptMeta.stepIndex}`
    : "none";

  const [trackedStepKey, setTrackedStepKey] = React.useState(stepKey);
  const [formValue, setFormValue] = React.useState<string>(() => {
    if (!guidedPromptMeta) return "";
    if (guidedPromptMeta.defaultValue !== undefined)
      return guidedPromptMeta.defaultValue;
    if (guidedPromptMeta.inputKind === "switch") return "true";
    if (guidedPromptMeta.inputKind === "segmented")
      return guidedPromptMeta.options?.[0]?.value ?? "";
    return "";
  });

  if (trackedStepKey !== stepKey) {
    setTrackedStepKey(stepKey);
    if (!guidedPromptMeta) {
      setFormValue("");
    } else if (guidedPromptMeta.defaultValue !== undefined) {
      setFormValue(guidedPromptMeta.defaultValue);
    } else if (guidedPromptMeta.inputKind === "switch") {
      setFormValue("true");
    } else if (guidedPromptMeta.inputKind === "segmented") {
      setFormValue(guidedPromptMeta.options?.[0]?.value ?? "");
    } else {
      setFormValue("");
    }
  }

  if (mode === "GUIDED_FORM" && guidedPromptMeta) {
    const isLastStep =
      guidedPromptMeta.stepIndex + 1 >= guidedPromptMeta.totalSteps;
    const submitLabel = isLastStep ? "Submit" : "Next";
    const canSubmit =
      guidedPromptMeta.inputKind === "switch"
        ? true
        : formValue.trim().length > 0;
    const canAbortInFlight = isSending && Boolean(onCancelRequest);

    return (
      <form
        id="floating-ai-helper-guided-form"
        data-testid="ai-helper-controller-guided"
        aria-label={guidedPromptMeta.fieldLabel}
        className="flex shrink-0 flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit || isSending) return;
          onSendMessage(formValue);
        }}
      >
        <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
          <span className="font-medium">
            Step {guidedPromptMeta.stepIndex + 1} of{" "}
            {guidedPromptMeta.totalSteps}
          </span>
          <span className="truncate">{guidedPromptMeta.fieldLabel}</span>
        </div>

        {guidedPromptMeta.inputKind === "text" ? (
          <Input
            id="floating-ai-helper-guided-input-text"
            data-testid="floating-ai-helper-guided-input"
            type="text"
            aria-label={guidedPromptMeta.fieldLabel}
            placeholder={
              guidedPromptMeta.placeholder ?? guidedPromptMeta.fieldLabel
            }
            value={formValue}
            onChange={(event) => setFormValue(event.target.value)}
            disabled={isSending}
          />
        ) : null}

        {guidedPromptMeta.inputKind === "number" ||
        guidedPromptMeta.inputKind === "amount" ? (
          <Input
            id="floating-ai-helper-guided-input-number"
            data-testid="floating-ai-helper-guided-input"
            type="number"
            inputMode="decimal"
            min={guidedPromptMeta.min}
            max={guidedPromptMeta.max}
            step={
              guidedPromptMeta.step ??
              (guidedPromptMeta.inputKind === "amount" ? "0.01" : "1")
            }
            aria-label={guidedPromptMeta.fieldLabel}
            placeholder={
              guidedPromptMeta.placeholder ?? guidedPromptMeta.fieldLabel
            }
            value={formValue}
            onChange={(event) => setFormValue(event.target.value)}
            disabled={isSending}
          />
        ) : null}

        {guidedPromptMeta.inputKind === "date" ? (
          <DateInput
            id="floating-ai-helper-guided-date"
            data-testid="floating-ai-helper-guided-date"
            aria-label={guidedPromptMeta.fieldLabel}
            value={formValue}
            onChange={(iso) => setFormValue(iso)}
            disabled={isSending}
          />
        ) : null}

        {guidedPromptMeta.inputKind === "select" ? (
          <Select
            id="floating-ai-helper-guided-select"
            data-testid="floating-ai-helper-guided-select"
            aria-label={guidedPromptMeta.fieldLabel}
            placeholder={guidedPromptMeta.placeholder ?? "Select an option"}
            options={(guidedPromptMeta.options ?? []).map((opt) => ({
              label: opt.label,
              value: opt.value,
            }))}
            value={formValue}
            onChange={(val) => setFormValue(val)}
            menuPlacement="top"
            disabled={isSending}
          />
        ) : null}

        {guidedPromptMeta.inputKind === "switch" ? (
          <Switch
            id="floating-ai-helper-guided-switch"
            data-testid="floating-ai-helper-guided-switch"
            aria-label={
              guidedPromptMeta.switchLabel ?? guidedPromptMeta.fieldLabel
            }
            label={`${guidedPromptMeta.switchLabel ?? guidedPromptMeta.fieldLabel} (${formValue === "true" ? "On" : "Off"})`}
            checked={formValue === "true"}
            onCheckedChange={(checked) =>
              setFormValue(checked ? "true" : "false")
            }
            disabled={isSending}
          />
        ) : null}

        {guidedPromptMeta.inputKind === "segmented" ? (
          <SegmentedControl
            id="floating-ai-helper-guided-segmented"
            data-testid="floating-ai-helper-guided-segmented"
            idPrefix="floating-ai-helper-guided-seg"
            role="radiogroup"
            ariaLabel={guidedPromptMeta.fieldLabel}
            fullWidth
            value={formValue}
            onChange={(val) => setFormValue(val)}
            options={(guidedPromptMeta.options ?? []).map((opt) => ({
              label: opt.label,
              value: opt.value,
            }))}
          />
        ) : null}

        <div className="flex items-center justify-end gap-2">
          <Button
            id="floating-ai-helper-cancel-flow"
            data-testid="floating-ai-helper-cancel-flow"
            aria-label={canAbortInFlight ? "Stop request" : "Cancel guided flow"}
            variant="secondary"
            size="sm"
            disabled={isSending && !onCancelRequest}
            onClick={canAbortInFlight ? onCancelRequest : onCancelGuidedFlow}
          >
            Cancel
          </Button>
          <Button
            id="floating-ai-helper-guided-submit"
            data-testid="floating-ai-helper-guided-submit"
            type="submit"
            aria-label={submitLabel}
            variant="primary"
            size="sm"
            loading={isSending}
            disabled={isSending || !canSubmit}
          >
            {submitLabel}
          </Button>
        </div>
      </form>
    );
  }

  const isConfirmation = mode === "CONFIRMATION";
  const isChatBusy = isConfirmation
    ? isSending || isConfirmingAction
    : isSending;
  const containerTestId = isConfirmation
    ? "ai-helper-controller-confirmation"
    : mode === "STARTER"
      ? "ai-helper-controller-starter"
      : "ai-helper-controller-chat";

  return (
    <div
      data-testid={containerTestId}
      className="flex shrink-0 flex-col gap-2.5"
    >
      {isConfirmation ? (
        <div className="flex items-center justify-end gap-2">
          {canEditInForm && onEditInForm ? (
            <Button
              id="floating-ai-helper-edit-in-form"
              data-testid="floating-ai-helper-edit-in-form"
              aria-label="Edit in form"
              variant="secondary"
              size="sm"
              disabled={isConfirmingAction}
              onClick={onEditInForm}
            >
              Edit in form
            </Button>
          ) : null}
          <Button
            id="floating-ai-helper-cancel-action"
            data-testid="floating-ai-helper-cancel-action"
            aria-label="Cancel action"
            variant="secondary"
            size="sm"
            disabled={isConfirmingAction}
            onClick={onCancelAction}
          >
            Cancel
          </Button>
          <Button
            id="floating-ai-helper-confirm-action"
            data-testid="floating-ai-helper-confirm-action"
            aria-label={confirmFailed ? "Retry action" : "Confirm action"}
            variant="primary"
            size="sm"
            loading={isConfirmingAction}
            disabled={isConfirmingAction}
            onClick={onConfirmAction}
          >
            {confirmFailed ? "Retry" : "Confirm"}
          </Button>
        </div>
      ) : quickChips.length > 0 ? (
        <div
          data-testid="floating-ai-helper-quick-chips"
          className="flex flex-wrap gap-1.5"
        >
          {quickChips.map((chip, index) => (
            <Button
              key={chip}
              id={`floating-ai-helper-quick-chip-${index}`}
              data-testid={`floating-ai-helper-quick-chip-${index}`}
              aria-label={chip}
              variant="secondary"
              size="sm"
              disabled={isSending}
              onClick={() => onSendMessage(chip)}
            >
              {chip}
            </Button>
          ))}
        </div>
      ) : null}

      <form
        id="floating-ai-helper-form"
        data-testid="floating-ai-helper-form"
        aria-label="Ask LedgerSplit Helper"
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (isChatBusy || (isConfirmation && !draft.trim())) return;
          onSendMessage(draft);
        }}
      >
        <Input
          ref={inputRef}
          id="floating-ai-helper-input"
          data-testid="floating-ai-helper-input"
          aria-label="Ask LedgerSplit Helper"
          placeholder={
            isConfirmation
              ? "Request a change (e.g. change amount to $25)"
              : "Ask about this page or type an action"
          }
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          disabled={isChatBusy}
          containerClassName="min-w-0 flex-1"
        />
        {isSending && onCancelRequest ? (
          <Button
            id="floating-ai-helper-stop"
            data-testid="floating-ai-helper-stop"
            type="button"
            variant="primary-icon-circle"
            size="lg"
            aria-label="Stop request"
            onClick={onCancelRequest}
            className="shrink-0"
          >
            <Square
              className="h-3.5 w-3.5 shrink-0 fill-current"
              aria-hidden="true"
            />
          </Button>
        ) : (
          <Button
            id="floating-ai-helper-send"
            data-testid="floating-ai-helper-send"
            type="submit"
            variant="primary-icon-circle"
            size="lg"
            aria-label="Send message"
            loading={isSending}
            disabled={isChatBusy || !draft.trim()}
            className="shrink-0"
          >
            {!isSending ? (
              <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
          </Button>
        )}
      </form>
    </div>
  );
}
