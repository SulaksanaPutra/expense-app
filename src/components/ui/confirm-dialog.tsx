"use client";

import * as React from "react";
import { AlertBanner } from "./alert-banner";
import { Button } from "./button";
import { Dialog } from "./dialog";

export interface ConfirmDialogProps {
  id?: string;
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "danger";
  loading?: boolean;
  disabled?: boolean;
  blockedReason?: string;
}

export function ConfirmDialog({
  id,
  open,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  loading = false,
  disabled = false,
  blockedReason,
}: ConfirmDialogProps) {
  const generatedId = React.useId();
  const dialogId = id ?? generatedId;
  const descId = React.useId();
  const isDanger = variant === "danger";
  const isConfirmDisabled = disabled || Boolean(blockedReason);

  return (
    <Dialog
      id={dialogId}
      open={open}
      onClose={onClose}
      title={title}
      aria-label={title}
      ariaDescribedBy={description ? descId : undefined}
      size="sm"
      closeOnBackdropClick={!loading}
      closeOnEscape={!loading}
      footer={
        <>
          <Button
            id={`${dialogId}-cancel`}
            type="button"
            variant="secondary"
            aria-label={cancelLabel}
            onClick={onClose}
            disabled={loading}
            autoFocus={isDanger}
          >
            {cancelLabel}
          </Button>
          <Button
            id={`${dialogId}-confirm`}
            type="button"
            variant={isDanger ? "danger" : "primary"}
            aria-label={confirmLabel}
            onClick={() => void onConfirm()}
            loading={loading}
            disabled={isConfirmDisabled}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {description && (
          <p id={descId} className="text-sm leading-relaxed text-ink-muted-80">
            {description}
          </p>
        )}
        {blockedReason && (
          <AlertBanner
            id={`${dialogId}-blocked-banner`}
            tone="warning"
            title="Action Blocked"
            description={blockedReason}
          />
        )}
        {children}
      </div>
    </Dialog>
  );
}
