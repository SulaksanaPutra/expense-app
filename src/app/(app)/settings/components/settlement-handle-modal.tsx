"use client";

import {
  extractApiErrorMessage,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import * as React from "react";
import { Trash2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, useModalInstanceKey } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type {
  CreateSettlementHandleResponse,
  DeleteSettlementHandleResponse,
  SettlementHandleResource,
  UpdateSettlementHandleResponse,
} from "@/dto/settlement-handles";
import {
  HANDLE_PLACEHOLDERS,
  NOTE_PLACEHOLDERS,
  PROVIDER_OPTIONS,
} from "@/app/(app)/settings/utils/constants";

export interface SettlementHandleModalProps {
  open: boolean;
  mode: "add" | "edit";
  initialHandle?: SettlementHandleResource | null;
  defaultIsDefault?: boolean;
  onClose: () => void;
  onSaved: (saved: SettlementHandleResource, mode: "add" | "edit") => void;
  onDeleted: (deletedId: string) => void;
}

function SettlementHandleModalContent({
  open,
  mode,
  initialHandle = null,
  defaultIsDefault = false,
  onClose,
  onSaved,
  onDeleted,
}: SettlementHandleModalProps) {
  const [provider, setProvider] = React.useState<
    SettlementHandleResource["provider"]
  >(initialHandle?.provider ?? "VENMO");
  const [handleTag, setHandleTag] = React.useState(initialHandle?.handle ?? "");
  const [displayNote, setDisplayNote] = React.useState(
    initialHandle?.displayNote ?? "",
  );
  const [isDefault, setIsDefault] = React.useState(
    initialHandle ? initialHandle.isDefault : defaultIsDefault,
  );
  const [touchedHandle, setTouchedHandle] = React.useState(false);
  const [touchedNote, setTouchedNote] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);

  const handleTagInputRef = React.useRef<HTMLInputElement>(null);
  const noteInputRef = React.useRef<HTMLInputElement>(null);
  const isSubmittingRef = React.useRef(false);
  const isDeletingRef = React.useRef(false);

  const trimmedHandle = handleTag.trim();
  const trimmedNote = displayNote.trim();
  const handleError =
    touchedHandle && !trimmedHandle
      ? "Enter a username, phone number, or email."
      : touchedHandle && trimmedHandle.length > 120
        ? "Handle / Account Tag must be 120 characters or fewer."
        : undefined;
  const noteError =
    touchedNote && trimmedNote.length > 120
      ? "Display Note must be 120 characters or fewer."
      : undefined;

  const isBusy = isSubmitting || isDeleting;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingRef.current || isDeletingRef.current) {
      return;
    }
    setErrorMessage(null);
    setTouchedHandle(true);
    setTouchedNote(true);

    if (!trimmedHandle) {
      setErrorMessage("Handle / Account Tag is required.");
      handleTagInputRef.current?.focus();
      return;
    }

    if (trimmedHandle.length > 120) {
      setErrorMessage("Handle / Account Tag must be 120 characters or fewer.");
      handleTagInputRef.current?.focus();
      return;
    }

    if (trimmedNote.length > 120) {
      setErrorMessage("Display Note must be 120 characters or fewer.");
      noteInputRef.current?.focus();
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const endpoint =
        mode === "edit" && initialHandle
          ? `/api/settings/handles/${encodeURIComponent(initialHandle.id)}`
          : "/api/settings/handles";
      const method = mode === "edit" ? "PATCH" : "POST";

      const response = await fetchResponse(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          handle: trimmedHandle,
          displayNote: trimmedNote || null,
          isDefault,
        }),
      });

      const payload = await parseJsonSafe<
        Partial<
          CreateSettlementHandleResponse | UpdateSettlementHandleResponse
        > & { error?: string }
      >(response, {});

      if (!response.ok || !payload.data) {
        setErrorMessage(
          extractApiErrorMessage(
            payload,
            "Unable to save settlement handle. Please try again.",
          ),
        );
        return;
      }

      onSaved(payload.data, mode);
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Network error while saving settlement handle. Please try again.",
      );
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (
      mode !== "edit" ||
      !initialHandle ||
      isBusy ||
      isSubmittingRef.current ||
      isDeletingRef.current
    ) {
      return;
    }
    isDeletingRef.current = true;
    setErrorMessage(null);
    setIsDeleting(true);

    try {
      const response = await fetchResponse(
        `/api/settings/handles/${encodeURIComponent(initialHandle.id)}`,
        { method: "DELETE" },
      );

      const payload = await parseJsonSafe<
        Partial<DeleteSettlementHandleResponse> & { error?: string }
      >(response, {});

      if (!response.ok || !payload.data?.deletedHandleId) {
        setErrorMessage(
          extractApiErrorMessage(
            payload,
            "Unable to delete settlement handle. Please try again.",
          ),
        );
        return;
      }

      onDeleted(payload.data.deletedHandleId);
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Network error while deleting settlement handle. Please try again.",
      );
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  };

  return (
    <Dialog
      id="settlement-handle-modal"
      data-testid="settlement-handle-modal"
      open={open}
      onClose={() => {
        if (!isBusy) onClose();
      }}
      title={
        mode === "edit" ? "Edit Settlement Handle" : "Add Settlement Handle"
      }
      aria-label={
        mode === "edit" ? "Edit Settlement Handle" : "Add Settlement Handle"
      }
      description="Add or update a payout handle shown on Settle Up links."
      size="sm"
      closeOnBackdropClick={!isBusy}
      closeOnEscape={!isBusy}
      footer={
        <div className="flex w-full flex-col-reverse gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div>
            {mode === "edit" && initialHandle && (
              <Button
                id="settlement-handle-delete-button"
                type="button"
                variant="danger-soft"
                size="md"
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                loading={isDeleting}
                disabled={isSubmitting}
                onClick={handleDelete}
              >
                Delete
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <Button
              id="settlement-handle-cancel-button"
              type="button"
              variant="secondary"
              size="md"
              disabled={isBusy}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              id="settlement-handle-save-button"
              type="submit"
              form="settlement-handle-form"
              variant="primary"
              size="md"
              loading={isSubmitting}
              disabled={isDeleting}
            >
              Save Handle
            </Button>
          </div>
        </div>
      }
    >
      <form
        id="settlement-handle-form"
        aria-label={
          mode === "edit" ? "Edit Settlement Handle" : "Add Settlement Handle"
        }
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4"
      >
        {errorMessage && (
          <AlertBanner
            id="settlement-handle-error-banner"
            tone="error"
            title="Could not save handle"
            description={errorMessage}
          />
        )}

        <Select
          id="settlement-handle-provider-select"
          label="Provider"
          aria-label="Provider"
          options={PROVIDER_OPTIONS}
          value={provider}
          onChange={(val) =>
            setProvider(val as SettlementHandleResource["provider"])
          }
          disabled={isBusy}
          className="h-11 w-full"
        />

        <Input
          ref={handleTagInputRef}
          id="settlement-handle-tag-input"
          label="Handle / Account Tag"
          shape="pill"
          value={handleTag}
          onChange={(e) => setHandleTag(e.target.value)}
          onBlur={() => setTouchedHandle(true)}
          error={handleError}
          placeholder={HANDLE_PLACEHOLDERS[provider]}
          hint="Username, phone number, or email peers send to."
          disabled={isBusy}
          required
        />

        <Input
          ref={noteInputRef}
          id="settlement-handle-note-input"
          label={
            provider === "CUSTOM" || provider === "BANK_TRANSFER"
              ? "Method / Bank Name (Optional)"
              : "Display Note (Optional)"
          }
          aria-label={
            provider === "CUSTOM" || provider === "BANK_TRANSFER"
              ? "Method / Bank Name (Optional)"
              : "Display Note (Optional)"
          }
          shape="pill"
          value={displayNote}
          onChange={(e) => setDisplayNote(e.target.value)}
          onBlur={() => setTouchedNote(true)}
          error={noteError}
          placeholder={NOTE_PLACEHOLDERS[provider]}
          disabled={isBusy}
        />

        <Card variant="sub-card" padding="sm" className="rounded-panel">
          <Switch
            id="settlement-handle-default-switch"
            className="w-full"
            tone="success"
            checked={isDefault}
            onCheckedChange={setIsDefault}
            disabled={isBusy}
            label="Set as default handle"
            description="Pre-selected when peers settle up with you."
          />
        </Card>
      </form>
    </Dialog>
  );
}

export function SettlementHandleModal(props: SettlementHandleModalProps) {
  const activeKey = `${props.mode}-${props.initialHandle?.id ?? "new"}-${props.defaultIsDefault ? "def" : "nodef"}`;
  const instanceKey = useModalInstanceKey(props.open, activeKey);
  return <SettlementHandleModalContent key={instanceKey} {...props} />;
}
