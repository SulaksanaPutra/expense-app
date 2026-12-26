"use client";

import * as React from "react";
import { Paperclip, Trash2, Upload } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import {
  formatFileSize,
  RECEIPT_POLICY_THRESHOLD_CENTS,
} from "./utils/expense-modal-helpers";

export interface RequiredReceiptCardProps {
  baseCurrency: string;
  hasReceipt: boolean;
  attachedFile: File | null;
  touchedReceipt: boolean;
  disabled: boolean;
  onUploadClick: () => void;
  onRemoveReceipt: () => void;
}

export function RequiredReceiptCard({
  baseCurrency,
  hasReceipt,
  attachedFile,
  touchedReceipt,
  disabled,
  onUploadClick,
  onRemoveReceipt,
}: RequiredReceiptCardProps) {
  return (
    <Card
      variant="sub-card"
      padding="sm"
      data-testid="required-receipt-section"
      className={cn(
        "flex flex-col gap-2.5 border",
        hasReceipt
          ? "border-emerald-200 bg-emerald-50/40"
          : "border-amber-300 bg-amber-50/60",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-ink">
            Receipt Required (Over{" "}
            {formatMinorUnits(RECEIPT_POLICY_THRESHOLD_CENTS, baseCurrency)})
          </span>
          <Badge tone={hasReceipt ? "success" : "warning"} size="sm">
            {hasReceipt ? "Attached" : "Required"}
          </Badge>
        </div>
        <Button
          id="expense-modal-upload-required-receipt-btn"
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          aria-label={hasReceipt ? "Replace Receipt" : "Upload Receipt"}
          aria-invalid={touchedReceipt && !hasReceipt ? true : undefined}
          aria-describedby={
            !hasReceipt ? "expense-modal-required-receipt-error" : undefined
          }
          leftIcon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onUploadClick}
        >
          {hasReceipt ? "Replace Receipt" : "Upload Receipt"}
        </Button>
      </div>

      {!hasReceipt ? (
        <p
          id="expense-modal-required-receipt-error"
          role={touchedReceipt ? "alert" : undefined}
          className="text-xs text-amber-900"
        >
          This group requires a receipt attachment for expenses over{" "}
          {formatMinorUnits(RECEIPT_POLICY_THRESHOLD_CENTS, baseCurrency)}.
        </p>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-pill border border-hairline bg-canvas px-3.5 py-1.5 text-xs">
          <span className="truncate font-medium text-ink tabular-nums">
            {attachedFile
              ? `${attachedFile.name} (${formatFileSize(attachedFile.size)})`
              : "Existing receipt attached"}
          </span>
          <Button
            id="expense-modal-remove-required-receipt-btn"
            type="button"
            variant="icon-circle"
            size="sm"
            aria-label="Remove required receipt"
            onClick={onRemoveReceipt}
            className="h-11 w-11 border-transparent bg-transparent text-ink-muted-48 hover:bg-surface-pearl hover:text-danger sm:h-8 sm:w-8"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}
    </Card>
  );
}

export interface ExpenseModalFooterProps {
  formId: string;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  receiptError: string | null;
  onDismissReceiptError: () => void;
  onReceiptFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  isReceiptRequired: boolean;
  attachedFile: File | null;
  existingReceiptUrl: string | null;
  onAttachReceiptClick: () => void;
  onRemoveAttachedFile: () => void;
  onRemoveExistingReceipt: () => void;
  isSubmitting: boolean;
  isDisabled: boolean;
  saveLabel: string;
  onClose: () => void;
  showAttachReceipt?: boolean;
  secondaryLabel?: string;
  onSecondaryClick?: () => void;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  primaryActionDisabled?: boolean;
}

export function ExpenseModalFooter({
  formId,
  fileInputRef,
  receiptError,
  onDismissReceiptError,
  onReceiptFileChange,
  isReceiptRequired,
  attachedFile,
  existingReceiptUrl,
  onAttachReceiptClick,
  onRemoveAttachedFile,
  onRemoveExistingReceipt,
  isSubmitting,
  isDisabled,
  saveLabel,
  onClose,
  showAttachReceipt = true,
  secondaryLabel = "Cancel",
  onSecondaryClick,
  primaryActionLabel,
  onPrimaryAction,
  primaryActionDisabled = false,
}: ExpenseModalFooterProps) {
  const handleSecondary = onSecondaryClick ?? onClose;
  const isWizardStepAction = Boolean(primaryActionLabel && onPrimaryAction);

  return (
    <div className="flex w-full flex-col gap-3">
      <input
        id="expense-modal-receipt-file-input"
        ref={fileInputRef}
        type="file"
        accept="image/*,application/pdf"
        aria-label="Upload receipt file"
        tabIndex={-1}
        className="sr-only"
        onChange={onReceiptFileChange}
      />
      {receiptError && (
        <AlertBanner
          tone="error"
          title="Receipt upload failed"
          description={receiptError}
          onDismiss={onDismissReceiptError}
        />
      )}
      <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        {showAttachReceipt && !isReceiptRequired && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              id="expense-modal-attach-receipt-btn"
              type="button"
              variant="secondary"
              size="sm"
              disabled={isDisabled}
              leftIcon={<Paperclip className="h-4 w-4" aria-hidden="true" />}
              onClick={onAttachReceiptClick}
              className="min-h-11 w-full justify-center sm:min-h-9 sm:w-auto"
            >
              Attach Receipt
            </Button>
            {attachedFile && (
              <span className="inline-flex max-w-48 items-center gap-1.5 rounded-pill border border-hairline bg-canvas-parchment py-0.5 pr-1 pl-2.5 text-label-sm font-medium text-ink">
                <span className="truncate">{attachedFile.name}</span>
                <span className="shrink-0 text-ink-muted-48 tabular-nums">
                  ({formatFileSize(attachedFile.size)})
                </span>
                <Button
                  id="expense-modal-remove-attached-receipt-btn"
                  type="button"
                  variant="icon-circle"
                  size="sm"
                  aria-label="Remove attached receipt"
                  onClick={onRemoveAttachedFile}
                  className="h-11 w-11 border-transparent bg-transparent text-ink-muted-48 hover:bg-canvas hover:text-danger sm:h-8 sm:w-8"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </span>
            )}
            {!attachedFile && existingReceiptUrl && (
              <span className="inline-flex max-w-48 items-center gap-1.5 rounded-pill border border-hairline bg-canvas-parchment py-0.5 pr-1 pl-2.5 text-label-sm font-medium text-ink">
                <span className="truncate">Existing receipt</span>
                <Button
                  id="expense-modal-remove-existing-receipt-btn"
                  type="button"
                  variant="icon-circle"
                  size="sm"
                  aria-label="Remove existing receipt"
                  onClick={onRemoveExistingReceipt}
                  className="h-11 w-11 border-transparent bg-transparent text-ink-muted-48 hover:bg-canvas hover:text-danger sm:h-8 sm:w-8"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </span>
            )}
          </div>
        )}

        <div className="grid w-full grid-cols-2 gap-2 sm:ml-auto sm:flex sm:w-auto sm:flex-row sm:items-center sm:gap-2.5">
          <Button
            id={
              secondaryLabel === "Back"
                ? "expense-modal-back-btn"
                : "expense-modal-cancel-btn"
            }
            type="button"
            variant="secondary"
            size="md"
            disabled={isSubmitting}
            aria-label={secondaryLabel}
            onClick={handleSecondary}
            className="w-full sm:w-auto"
          >
            {secondaryLabel}
          </Button>
          {isWizardStepAction ? (
            <Button
              key="wizard-next"
              id="expense-modal-next-btn"
              type="button"
              variant="primary"
              size="md"
              disabled={isSubmitting || primaryActionDisabled}
              aria-label={primaryActionLabel}
              onClick={onPrimaryAction}
              className="w-full sm:w-auto"
            >
              {primaryActionLabel}
            </Button>
          ) : (
            <Button
              key="wizard-submit"
              id="expense-modal-submit-btn"
              type="submit"
              form={formId}
              variant="primary"
              size="md"
              loading={isSubmitting}
              disabled={isDisabled}
              aria-label={saveLabel}
              className="w-full sm:w-auto"
            >
              {saveLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
