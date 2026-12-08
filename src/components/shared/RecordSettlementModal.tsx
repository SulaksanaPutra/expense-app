"use client";

import * as React from "react";
import { ArrowRight, CheckCircle2, ExternalLink } from "lucide-react";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  Select,
  useModalInstanceKey,
} from "@/components/ui";
import { InfoNote } from "@/components/ui/InfoNote";
import type { SelectOption } from "@/components/ui";
import type {
  MemberSettlementHandle,
  SimplifiedDebtEdge,
} from "@/utils/expense-ledger";
import {
  formatMinorUnits,
  getCurrencyMinorDigits,
  getCurrencySymbol,
  parseCurrencyInputToMinorUnits,
} from "@/utils/money";
import type {
  ExpenseMemberHandleResource,
  SettlementResource,
} from "@/dto/expenses";

type PaymentRail = NonNullable<SettlementResource["paymentRail"]>;
type SettlementHandleProvider = ExpenseMemberHandleResource["provider"];

export interface RecordSettlementModalProps {
  open: boolean;
  onClose: () => void;
  debts: SimplifiedDebtEdge[];
  currentUserId: string;
  initialDebtKey?: string | null;
  defaultPaymentRail?: PaymentRail;
  currentUserInstantTag?: string | null;
  isGroupAdmin?: boolean;
  adminGroupIds?: readonly string[];
  canRecordSettlement?: boolean;
  onSettled?: (settlement: SettlementResource) => void;
}

const MANUAL_HANDLE_VALUE = "__manual__";

const PROVIDER_LABELS: Record<SettlementHandleProvider, string> = {
  VENMO: "Venmo",
  ZELLE: "Zelle",
  CASH_APP: "Cash App",
  PAYPAL: "PayPal",
  WISE: "Wise",
  REVOLUT: "Revolut",
  BANK_TRANSFER: "Bank Transfer",
  CUSTOM: "Custom",
};

const PAYMENT_RAIL_OPTIONS: SelectOption[] = [
  { value: "VENMO", label: "Venmo" },
  { value: "ZELLE", label: "Zelle" },
  { value: "CASH_APP", label: "Cash App" },
  { value: "CASH", label: "Cash / In-Person" },
  { value: "BANK_SETTLEMENT", label: "Bank Transfer" },
  { value: "OTHER", label: "Other" },
];

const MANUAL_RAIL_OPTIONS: SelectOption[] = [
  { value: "CASH", label: "Cash / In-Person" },
  { value: "BANK_SETTLEMENT", label: "Bank Transfer" },
  { value: "OTHER", label: "Other" },
];

function generateIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}-${Math.random().toString(36).slice(2, 11)}`;
}

function formatMinorPlain(minorUnits: number, currency: string): string {
  const digits = getCurrencyMinorDigits(currency);
  return (minorUnits / 10 ** digits).toFixed(digits);
}

function formatSettlementTag(
  tag: string | null | undefined,
  provider?: SettlementHandleProvider,
): string | null {
  const trimmed = tag?.trim() ?? "";
  if (!trimmed) return null;
  if (
    provider === "ZELLE" ||
    provider === "BANK_TRANSFER" ||
    provider === "CUSTOM" ||
    provider === "WISE" ||
    provider === "PAYPAL"
  ) {
    return trimmed;
  }
  if (provider === "CASH_APP") {
    return trimmed.startsWith("$") ? trimmed : `$${trimmed.replace(/^@+/, "")}`;
  }
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

function mapHandleProviderToPaymentRail(
  provider: SettlementHandleProvider,
): PaymentRail {
  if (provider === "VENMO" || provider === "ZELLE" || provider === "CASH_APP") {
    return provider;
  }
  if (provider === "BANK_TRANSFER") {
    return "BANK_SETTLEMENT";
  }
  return "OTHER";
}

function getSortedRecipientHandles(
  debt: SimplifiedDebtEdge | null,
): MemberSettlementHandle[] {
  const handles = debt?.recipientSettlementHandles ?? [];
  if (handles.length === 0) return [];
  return [...handles].sort((a, b) =>
    a.isDefault === b.isDefault ? 0 : a.isDefault ? -1 : 1,
  );
}

function getDefaultHandle(
  handles: readonly MemberSettlementHandle[],
): MemberSettlementHandle | null {
  if (handles.length === 0) return null;
  return handles.find((h) => h.isDefault) ?? handles[0] ?? null;
}

export function getSettlementDebtKey(
  d: Pick<SimplifiedDebtEdge, "groupId" | "payerId" | "recipientId">,
): string {
  return `${d.groupId}::${d.payerId}::${d.recipientId}`;
}

export function RecordSettlementModal(props: RecordSettlementModalProps) {
  const modalKey = useModalInstanceKey(props.open, props.initialDebtKey ?? "default");
  return <RecordSettlementModalInner key={modalKey} {...props} />;
}

function RecordSettlementModalInner({
  open,
  onClose,
  debts,
  currentUserId,
  initialDebtKey,
  defaultPaymentRail = "VENMO",
  currentUserInstantTag = null,
  isGroupAdmin = false,
  adminGroupIds,
  canRecordSettlement,
  onSettled,
}: RecordSettlementModalProps) {
  const formId = React.useId();
  const amountHintId = React.useId();

  const defaultDebt =
    (initialDebtKey
      ? debts.find((d) => getSettlementDebtKey(d) === initialDebtKey)
      : null) ??
    debts.find((d) => d.payerId === currentUserId) ??
    debts[0] ??
    null;

  const initialHandles = getSortedRecipientHandles(defaultDebt);
  const initialDefaultHandle = getDefaultHandle(initialHandles);

  const [selectedKey, setSelectedKey] = React.useState<string>(
    defaultDebt ? getSettlementDebtKey(defaultDebt) : "",
  );
  const selectedDebt = React.useMemo(
    () =>
      debts.find((d) => getSettlementDebtKey(d) === selectedKey) ?? defaultDebt,
    [debts, defaultDebt, selectedKey],
  );

  const recipientHandles = React.useMemo(
    () => getSortedRecipientHandles(selectedDebt),
    [selectedDebt],
  );

  const [selectedHandleId, setSelectedHandleId] = React.useState<string>(
    initialDefaultHandle ? initialDefaultHandle.id : MANUAL_HANDLE_VALUE,
  );
  const [amountInput, setAmountInput] = React.useState<string>(
    selectedDebt
      ? formatMinorPlain(selectedDebt.amountCents, selectedDebt.currency)
      : "",
  );
  const [paymentRail, setPaymentRail] = React.useState<PaymentRail>(
    initialDefaultHandle ? mapHandleProviderToPaymentRail(initialDefaultHandle.provider) : defaultPaymentRail,
  );
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const idempotencyKeyRef = React.useRef<string>(generateIdempotencyKey());

  React.useEffect(() => {
    if (open) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }
  }, [open]);

  const activeHandle = React.useMemo(
    () =>
      selectedHandleId !== MANUAL_HANDLE_VALUE
        ? (recipientHandles.find((h) => h.id === selectedHandleId) ??
          getDefaultHandle(recipientHandles))
        : null,
    [recipientHandles, selectedHandleId],
  );

  const effectivePaymentRail: PaymentRail = activeHandle
    ? mapHandleProviderToPaymentRail(activeHandle.provider)
    : paymentRail;

  const handleDebtChange = (nextKey: string) => {
    setSelectedKey(nextKey);
    idempotencyKeyRef.current = generateIdempotencyKey();
    const match = debts.find((d) => getSettlementDebtKey(d) === nextKey) ?? null;
    if (match) {
      setAmountInput(formatMinorPlain(match.amountCents, match.currency));
      const nextHandles = getSortedRecipientHandles(match);
      const nextDefault = getDefaultHandle(nextHandles);
      if (nextDefault) {
        setSelectedHandleId(nextDefault.id);
        setPaymentRail(mapHandleProviderToPaymentRail(nextDefault.provider));
      } else {
        setSelectedHandleId(MANUAL_HANDLE_VALUE);
        setPaymentRail(defaultPaymentRail);
      }
    }
    setErrorMessage(null);
  };

  const handleSwitcherChange = (nextVal: string) => {
    setSelectedHandleId(nextVal);
    if (nextVal === MANUAL_HANDLE_VALUE) {
      if (
        paymentRail === "VENMO" ||
        paymentRail === "ZELLE" ||
        paymentRail === "CASH_APP"
      ) {
        setPaymentRail("CASH");
      }
    } else {
      const found = recipientHandles.find((h) => h.id === nextVal);
      if (found) {
        setPaymentRail(mapHandleProviderToPaymentRail(found.provider));
      }
    }
    setErrorMessage(null);
  };

  const currency = selectedDebt?.currency ?? "USD";
  const parsedAmountCents = parseCurrencyInputToMinorUnits(amountInput, currency);
  const isAmountValid = parsedAmountCents !== null && parsedAmountCents > 0;

  const isSelectedGroupAdmin = Boolean(
    isGroupAdmin ||
      (selectedDebt && adminGroupIds?.includes(selectedDebt.groupId)),
  );
  const isCreditorForSelectedDebt = Boolean(
    selectedDebt && selectedDebt.recipientId === currentUserId,
  );
  const isDebtorForSelectedDebt = Boolean(
    selectedDebt && selectedDebt.payerId === currentUserId,
  );
  const isPendingConfirmationMode =
    isDebtorForSelectedDebt && !isCreditorForSelectedDebt && !isSelectedGroupAdmin;
  const canRecordSelectedDebt =
    canRecordSettlement ??
    (isCreditorForSelectedDebt || isSelectedGroupAdmin || isDebtorForSelectedDebt);

  const effectiveRecipientTag =
    activeHandle?.handle ??
    selectedDebt?.recipientInstantTag ??
    (selectedDebt?.recipientId === currentUserId ? currentUserInstantTag : null);
  const recipientDisplayTag = formatSettlementTag(
    effectiveRecipientTag,
    activeHandle?.provider ??
      (effectivePaymentRail === "ZELLE" || effectivePaymentRail === "CASH_APP"
        ? effectivePaymentRail
        : "VENMO"),
  );
  const selfPayerDisplayTag =
    selectedDebt?.payerId === currentUserId
      ? formatSettlementTag(currentUserInstantTag)
      : null;

  const paymentDeepLink = React.useMemo(() => {
    if (!selectedDebt || !isAmountValid || parsedAmountCents === null) return null;
    const majorAmount = formatMinorPlain(parsedAmountCents, currency);

    if (effectivePaymentRail === "VENMO") {
      const recipientHandle = effectiveRecipientTag
        ? effectiveRecipientTag.trim().replace(/^@+/, "")
        : "";
      const note = encodeURIComponent(
        `LedgerSplit settlement — ${selectedDebt.groupName}`,
      );
      const recParam = recipientHandle
        ? `&recipients=${encodeURIComponent(recipientHandle)}`
        : "";
      return {
        href: `venmo://paycharge?txn=pay${recParam}&amount=${majorAmount}&note=${note}`,
        label: "Open Venmo",
      };
    }

    if (effectivePaymentRail === "CASH_APP" && effectiveRecipientTag) {
      const cleanCashtag = effectiveRecipientTag.trim().replace(/^[\$@]+/, "");
      if (cleanCashtag) {
        return {
          href: `https://cash.app/$${encodeURIComponent(cleanCashtag)}/${majorAmount}`,
          label: "Open Cash App",
        };
      }
    }

    return null;
  }, [
    currency,
    effectivePaymentRail,
    effectiveRecipientTag,
    isAmountValid,
    parsedAmountCents,
    selectedDebt,
  ]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting || submittingRef.current) return;

    setErrorMessage(null);

    if (!canRecordSelectedDebt) {
      setErrorMessage(
        "Only the creditor receiving payment or a group admin can confirm and record this settlement.",
      );
      return;
    }

    if (!selectedDebt || !isAmountValid || parsedAmountCents === null) {
      setErrorMessage("Enter a settlement amount greater than zero.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const requestBody: Record<string, unknown> = {
        payer_id: selectedDebt.payerId,
        recipient_id: selectedDebt.recipientId,
        amount_cents: parsedAmountCents,
        payment_rail: effectivePaymentRail,
      };
      if (activeHandle) {
        requestBody.settlement_handle_id = activeHandle.id;
      }

      const response = await fetch(
        `/api/groups/${encodeURIComponent(selectedDebt.groupId)}/settlements`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKeyRef.current,
          },
          body: JSON.stringify(requestBody),
        },
      );

      const payload = (await response.json()) as {
        data?: SettlementResource;
        error?: string;
      };

      if (!response.ok || !payload.data) {
        setErrorMessage(payload.error || "Unable to record settlement.");
        return;
      }

      idempotencyKeyRef.current = generateIdempotencyKey();
      onSettled?.(payload.data);
      onClose();
    } catch {
      setErrorMessage("Network error while recording settlement.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const debtOptions: SelectOption[] = debts.map((d) => ({
    value: getSettlementDebtKey(d),
    label: `${d.payerId === currentUserId ? "You" : d.payerName} → ${d.recipientId === currentUserId ? "You" : d.recipientName} (${formatMinorUnits(d.amountCents, d.currency)})`,
    description: d.groupName,
  }));

  const handleOptions: SelectOption[] = React.useMemo(() => {
    if (recipientHandles.length === 0) return [];
    return [
      ...recipientHandles.map((h) => ({
        value: h.id,
        label: `${PROVIDER_LABELS[h.provider]} · ${formatSettlementTag(h.handle, h.provider) ?? h.handle}${h.isDefault ? " (Default)" : ""}`,
        description: h.displayNote ?? undefined,
      })),
      {
        value: MANUAL_HANDLE_VALUE,
        label: "Other / Manual Payment",
        description: "Cash, bank transfer, or unlinked rail",
      },
    ];
  }, [recipientHandles]);

  const settlementProgressHint = React.useMemo(() => {
    if (!selectedDebt || !isAmountValid || parsedAmountCents === null) {
      return null;
    }
    if (parsedAmountCents < selectedDebt.amountCents) {
      const remaining = selectedDebt.amountCents - parsedAmountCents;
      return `Partial payment: ${formatMinorUnits(remaining, currency)} will remain unsettled.`;
    }
    if (parsedAmountCents === selectedDebt.amountCents) {
      return `Full settlement: clears this balance to ${formatMinorUnits(0, currency)}.`;
    }
    const excess = parsedAmountCents - selectedDebt.amountCents;
    return `Exceeds owed balance of ${formatMinorUnits(selectedDebt.amountCents, currency)} by ${formatMinorUnits(excess, currency)}.`;
  }, [currency, isAmountValid, parsedAmountCents, selectedDebt]);

  const activeProviderLabel =
    effectivePaymentRail === "VENMO"
      ? "Venmo"
      : effectivePaymentRail === "ZELLE"
        ? "Zelle"
        : effectivePaymentRail === "CASH_APP"
          ? "Cash App"
          : null;

  return (
    <Dialog
      open={open}
      onClose={isSubmitting ? () => {} : onClose}
      title="Record Settlement"
      description="Log a full or partial payment within a single group ledger."
      size="md"
      closeOnBackdropClick={!isSubmitting}
      closeOnEscape={!isSubmitting}
      footer={
        <>
          <Button
            id="settlement-modal-cancel-btn"
            type="button"
            variant="secondary"
            size="sm"
            disabled={isSubmitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            id="settlement-modal-submit-btn"
            type="submit"
            form={formId}
            variant="primary"
            size="sm"
            loading={isSubmitting}
            disabled={
              !selectedDebt ||
              !isAmountValid ||
              !canRecordSelectedDebt ||
              isSubmitting
            }
            leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          >
            {isPendingConfirmationMode
              ? "Mark as Paid (Pending Confirmation)"
              : "Mark as Settled"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        {errorMessage && (
          <AlertBanner
            tone="error"
            title="Could not record settlement"
            description={errorMessage}
          />
        )}

        {debts.length === 0 ? (
          <AlertBanner
            tone="info"
            title="All balances settled"
            description="There are no open unsettled balances in the selected group scope."
          />
        ) : (
          <>
            <Select
              id="settlement-modal-pair-select"
              label="Settlement Pair"
              aria-label="Settlement Pair"
              options={debtOptions}
              value={selectedDebt ? getSettlementDebtKey(selectedDebt) : ""}
              onChange={handleDebtChange}
            />

            {isPendingConfirmationMode && (
              <AlertBanner
                tone="info"
                title="Recipient confirmation required"
                description="Marking this as paid notifies the recipient to confirm receipt before balances update."
              />
            )}

            {selectedDebt && (
              <Card variant="sub-card" padding="sm" className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 font-semibold text-ink">
                    <span
                      className={
                        selectedDebt.payerId === currentUserId
                          ? "shrink-0 whitespace-nowrap"
                          : "min-w-0 max-w-1/2 truncate"
                      }
                      title={
                        selectedDebt.payerId === currentUserId
                          ? "You"
                          : selectedDebt.payerName
                      }
                    >
                      {selectedDebt.payerId === currentUserId
                        ? "You"
                        : selectedDebt.payerName}
                    </span>
                    <ArrowRight
                      className="h-3.5 w-3.5 shrink-0 text-ink-muted-48"
                      aria-hidden="true"
                    />
                    <span
                      className="min-w-0 truncate"
                      title={
                        selectedDebt.recipientId === currentUserId
                          ? "You"
                          : selectedDebt.recipientName
                      }
                    >
                      {selectedDebt.recipientId === currentUserId
                        ? "You"
                        : selectedDebt.recipientName}
                    </span>
                  </div>
                  <Badge
                    tone="neutral"
                    size="sm"
                    title={selectedDebt.groupName}
                    className="max-w-50 truncate shrink-0"
                  >
                    {selectedDebt.groupName}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted-48">
                  <p className="tabular-nums">
                    Full unsettled balance:{" "}
                    <strong className="text-ink">
                      {formatMinorUnits(selectedDebt.amountCents, currency)}
                    </strong>
                  </p>
                  {parsedAmountCents !== selectedDebt.amountCents && (
                    <Button
                      id="settlement-modal-use-full-balance-btn"
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setAmountInput(
                          formatMinorPlain(selectedDebt.amountCents, currency),
                        );
                        setErrorMessage(null);
                      }}
                      className="h-6 px-2 text-label-sm font-medium text-primary"
                    >
                      Use full balance
                    </Button>
                  )}
                </div>
              </Card>
            )}

            <div className="flex flex-col gap-1.5">
              <Input
                id="settlement-modal-amount-input"
                label={`Settlement Amount (${currency})`}
                name="settlement_amount"
                type="text"
                inputMode="decimal"
                required
                autoFocus
                prefix={getCurrencySymbol(currency)}
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setErrorMessage(null);
                }}
                error={
                  amountInput.trim() !== "" && !isAmountValid
                    ? "Enter a valid positive amount."
                    : undefined
                }
                aria-describedby={
                  settlementProgressHint ? amountHintId : undefined
                }
                className="text-lg font-semibold tabular-nums"
              />
              {settlementProgressHint && (
                <p
                  id={amountHintId}
                  data-testid="settlement-progress-hint"
                  className="text-xs text-ink-muted-48 tabular-nums"
                >
                  {settlementProgressHint}
                </p>
              )}
            </div>

            {recipientHandles.length > 0 ? (
              <>
                <Select
                  id="settlement-modal-handle-select"
                  label="Recipient Settlement Handle"
                  aria-label="Settlement Handle"
                  options={handleOptions}
                  value={activeHandle ? activeHandle.id : MANUAL_HANDLE_VALUE}
                  onChange={handleSwitcherChange}
                />

                {selectedHandleId === MANUAL_HANDLE_VALUE && (
                  <Select
                    id="settlement-modal-manual-rail-select"
                    label="Manual Payment Rail"
                    aria-label="Payment Rail"
                    options={MANUAL_RAIL_OPTIONS}
                    value={
                      MANUAL_RAIL_OPTIONS.some((o) => o.value === paymentRail)
                        ? paymentRail
                        : "CASH"
                    }
                    onChange={(val) => setPaymentRail(val as PaymentRail)}
                  />
                )}
              </>
            ) : (
              <Select
                id="settlement-modal-payment-rail-select"
                label="Payment Rail (Log & Link)"
                aria-label="Payment Rail"
                options={PAYMENT_RAIL_OPTIONS}
                value={paymentRail}
                onChange={(val) => setPaymentRail(val as PaymentRail)}
              />
            )}

            {selectedDebt && activeProviderLabel && (
              <div
                data-testid={
                  effectivePaymentRail === "VENMO"
                    ? "venmo-log-and-link"
                    : "settlement-log-and-link"
                }
                className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-hairline bg-surface-pearl px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-ink">
                      {activeProviderLabel} Log &amp; Link
                    </span>
                    {activeHandle?.isDefault && (
                      <Badge tone="info" size="sm">
                        Default
                      </Badge>
                    )}
                  </div>
                  <span
                    data-testid="recipient-settlement-tag"
                    className="block truncate text-ink-muted-48"
                  >
                    {recipientDisplayTag
                      ? `Recipient handle: ${recipientDisplayTag}`
                      : `No ${activeProviderLabel} handle saved — records ledger settlement only.`}
                  </span>
                  {activeHandle?.displayNote && (
                    <span className="block truncate text-label-sm text-ink-muted-48">
                      {activeHandle.displayNote}
                    </span>
                  )}
                  {selfPayerDisplayTag && (
                    <span
                      data-testid="self-settlement-tag"
                      className="block truncate text-ink-muted-48"
                    >
                      Your handle: {selfPayerDisplayTag}
                    </span>
                  )}
                </div>
                {paymentDeepLink && (
                  <a
                    id="settlement-modal-deep-link"
                    href={paymentDeepLink.href}
                    rel="noopener noreferrer"
                    target={
                      paymentDeepLink.href.startsWith("https://")
                        ? "_blank"
                        : undefined
                    }
                    className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-pill border border-hairline bg-canvas px-3 py-1.5 text-xs font-medium text-primary hover:bg-canvas-parchment focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
                  >
                    <span>{paymentDeepLink.label}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}

            {selectedDebt &&
              (effectivePaymentRail === "CASH" ||
                effectivePaymentRail === "BANK_SETTLEMENT" ||
                effectivePaymentRail === "OTHER") && (
                <p className="text-xs text-ink-muted-48">
                  Records an immutable settlement event in {currency}. No funds
                  move through LedgerSplit servers.
                </p>
              )}

            {selectedDebt && !canRecordSelectedDebt && (
              <InfoNote tone="info">
                Only the creditor receiving payment or a group admin can confirm
                and record this settlement.
              </InfoNote>
            )}
          </>
        )}
      </form>
    </Dialog>
  );
}
