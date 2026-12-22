"use client";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, useRetainedModalValue } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ReportTemplateResource } from "@/dto/report-templates";

export interface ReportsGalleryModalsProps {
  renameTarget: ReportTemplateResource | null;
  renameValue: string;
  renameError: string | null;
  isRenaming: boolean;
  onRenameValueChange: (value: string) => void;
  onCloseRename: () => void;
  onConfirmRename: () => void;
  deleteTarget: ReportTemplateResource | null;
  isDeleting: boolean;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
}

export function ReportsGalleryModals({
  renameTarget,
  renameValue,
  renameError,
  isRenaming,
  onRenameValueChange,
  onCloseRename,
  onConfirmRename,
  deleteTarget,
  isDeleting,
  onCloseDelete,
  onConfirmDelete,
}: ReportsGalleryModalsProps) {
  const retainedDeleteTarget = useRetainedModalValue(deleteTarget);

  return (
    <>
      <Dialog
        id="rename-template-dialog"
        data-testid="rename-template-dialog"
        open={Boolean(renameTarget)}
        onClose={onCloseRename}
        title="Rename report template"
        aria-label={`${"Rename report template"}`}
        size="sm"
        closeOnBackdropClick={!isRenaming}
        closeOnEscape={!isRenaming}
        footer={
          <>
            <Button
              id="rename-template-cancel-btn"
              type="button"
              variant="secondary"
              aria-label="Cancel"
              onClick={onCloseRename}
              disabled={isRenaming}
            >
              Cancel
            </Button>
            <Button
              id="rename-template-save-btn"
              data-testid="rename-template-save-btn"
              type="button"
              variant="primary"
              aria-label="Save name"
              loading={isRenaming}
              onClick={onConfirmRename}
            >
              Save name
            </Button>
          </>
        }
      >
        <Input
          id="rename-template-input"
          data-testid="rename-template-input"
          label="Template name"
          aria-label="Template name"
          value={renameValue}
          onChange={(e) => onRenameValueChange(e.target.value)}
          error={renameError ?? undefined}
          placeholder="Monthly Expense Breakdown"
          maxLength={120}
          required
          autoFocus
        />
      </Dialog>

      <ConfirmDialog
        id="delete-template-confirm-dialog"
        open={Boolean(deleteTarget)}
        onClose={onCloseDelete}
        onConfirm={onConfirmDelete}
        title="Delete report template"
        description={
          retainedDeleteTarget
            ? `Are you sure you want to permanently delete "${retainedDeleteTarget.name}"? This action cannot be undone.`
            : undefined
        }
        confirmLabel="Delete template"
        cancelLabel="Cancel"
        variant="danger"
        loading={isDeleting}
      />
    </>
  );
}
