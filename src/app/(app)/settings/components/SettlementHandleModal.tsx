"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import {
  AlertBanner,
  Button,
  Card,
  Dialog,
  Input,
  Select,
  Switch,
  useModalInstanceKey,
} from "@/components/ui";
import type { SelectOption } from "@/components/ui";
import type { SettlementHandleProvider } from "@/dto/settings";
import type { SettlementHandleResource as SettlementHandleItem } from "@/dto/settings";

export interface SettlementHandleModalProps {
  open: boolean;
  mode: "add" | "edit";
  initialHandle?: SettlementHandleItem | null;
  defaultIsDefault?: boolean;
  onClose: () => void;
  onSaved: (
    handles: SettlementHandleItem[],
    saved: SettlementHandleItem,
    mode: "add" | "edit",
  ) => void;
  onDeleted: (handles: SettlementHandleItem[], deletedId: string) => void;
}

const PROVIDER_OPTIONS: SelectOption[] = [
  { value: "VENMO", label: "Venmo" },
  { value: "ZELLE", label: "Zelle" },
  { value: "CASH_APP", label: "Cash App" },
  { value: "PAYPAL", label: "PayPal" },
  { value: "WISE", label: "Wise" },
  { value: "REVOLUT", label: "Revolut" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "CUSTOM", label: "Custom (QRIS / Local / Other)" },
];

const HANDLE_PLACEHOLDERS: Record<SettlementHandleProvider, string> = {
  VENMO: "@jordan-davis",
  ZELLE: "+1 (415) 890-3412",
  CASH_APP: "$jordandavis",
  PAYPAL: "paypal.me/jordandavis or email",
  WISE: "wise.com/pay/me/jordandavis",
  REVOLUT: "@jordandavis",
  BANK_TRANSFER: "BCA 1234567890 or IBAN / BSB",
  CUSTOM: "e.g., GoPay +62 812... or QRIS ID",
};

const NOTE_PLACEHOLDERS: Record<SettlementHandleProvider, string> = {
  VENMO: "e.g., Personal Venmo",
  ZELLE: "e.g., Chase Zelle",
  CASH_APP: "e.g., Main Cash App",
  PAYPAL: "e.g., USD / EUR PayPal",
  WISE: "e.g., Multi-currency Wise",
  REVOLUT: "e.g., Revolut EUR",
  BANK_TRANSFER: "e.g., BCA · Jordan Doe",
  CUSTOM: "e.g., QRIS / GoPay / PromptPay",
};

function SettlementHandleModalContent({
  open,
  mode,
  initialHandle = null,
  defaultIsDefault = false,
  onClose,
  onSaved,
  onDeleted,
}: SettlementHandleModalProps) {
  const [provider, setProvider] = React.useState<SettlementHandleProvider>(
    initialHandle?.provider ?? "VENMO",
  );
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

  const formId = React.useId();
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
          ? `/api/settings/settlement-handles/${encodeURIComponent(initialHandle.id)}`
          : "/api/settings/settlement-handles";
      const method = mode === "edit" ? "PATCH" : "POST";
      const idempotencyKey =
        method === "POST"
          ? typeof crypto !== "undefined" &&
            typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`
          : undefined;

      const response = await fetch(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        body: JSON.stringify({
          provider,
          handle: trimmedHandle,
          display_note: trimmedNote || null,
          is_default: isDefault,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: SettlementHandleItem;
        meta?: { handles?: SettlementHandleItem[] };
        handle?: SettlementHandleItem;
        handles?: SettlementHandleItem[];
      };

      const savedHandle = payload.data ?? payload.handle;
      const updatedHandles = payload.meta?.handles ?? payload.handles;
      if (!response.ok || !savedHandle || !Array.isArray(updatedHandles)) {
        setErrorMessage(
          payload.error || "Unable to save settlement handle. Please try again.",
        );
        setIsSubmitting(false);
        return;
      }

      setIsSubmitting(false);
      onSaved(updatedHandles, savedHandle, mode);
    } catch {
      setErrorMessage(
        "Network error while saving settlement handle. Please try again.",
      );
      setIsSubmitting(false);
    } finally {
      isSubmittingRef.current = false;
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
      const response = await fetch(
        `/api/settings/settlement-handles/${encodeURIComponent(initialHandle.id)}`,
        { method: "DELETE" },
      );

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { deletedHandleId?: string; handles?: SettlementHandleItem[] };
        deletedId?: string;
        handles?: SettlementHandleItem[];
      };

      const updatedHandles = payload.data?.handles ?? payload.handles;
      const deletedId =
        payload.data?.deletedHandleId ?? payload.deletedId ?? initialHandle.id;
      if (!response.ok || !Array.isArray(updatedHandles)) {
        setErrorMessage(
          payload.error ||
            "Unable to delete settlement handle. Please try again.",
        );
        setIsDeleting(false);
        return;
      }

      setIsDeleting(false);
      onDeleted(updatedHandles, deletedId);
    } catch {
      setErrorMessage(
        "Network error while deleting settlement handle. Please try again.",
      );
      setIsDeleting(false);
    } finally {
      isDeletingRef.current = false;
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!isBusy) onClose();
      }}
      title={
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
              form={formId}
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
        id={formId}
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4"
      >
        {errorMessage && (
          <AlertBanner
            tone="error"
            title="Could not save handle"
            description={errorMessage}
          />
        )}

        <Select
          id="settlement-handle-provider-select"
          label="Provider"
          options={PROVIDER_OPTIONS}
          value={provider}
          onChange={(val) => setProvider(val as SettlementHandleProvider)}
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
          label={provider === "CUSTOM" || provider === "BANK_TRANSFER" ? "Method / Bank Name (Optional)" : "Display Note (Optional)"}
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
