"use client";

import {
  extractApiErrorMessage,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import * as React from "react";
import type { SelectOptionProps } from "@/components/ui/select";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type {
  CreateSettlementRequest,
  CreateSettlementResponse,
  SettlementResource,
} from "@/dto/settlements";
import {
  formatMinorUnits,
  parseCurrencyInputToMinorUnits,
  formatMinorUnitsDecimal,
} from "@/utils/money";
import {
  buildPaymentDeepLink,
  formatSettlementTag,
  generateIdempotencyKey,
  getDefaultHandle,
  getSettlementDebtKey,
  getSortedRecipientHandles,
  MANUAL_HANDLE_VALUE,
  mapHandleProviderToPaymentRail,
  PROVIDER_LABELS,
} from "../utils/record-settlement-helpers";

export function useRecordSettlementState({
  open,
  onClose,
  debts,
  currentUserId,
  initialDebtKey,
  defaultPaymentRail,
  currentUserInstantTag,
  isGroupAdmin,
  adminGroupIds,
  canRecordSettlement,
  onSettled,
}: {
  open: boolean;
  onClose: () => void;
  debts: Array<
    GroupDebtResource & {
      groupName?: string;
      recipientSettlementHandles?: SettlementHandleResource[];
    }
  >;
  currentUserId: string;
  initialDebtKey?: string | null;
  defaultPaymentRail: NonNullable<SettlementResource["paymentRail"]>;
  currentUserInstantTag: string | null;
  isGroupAdmin: boolean;
  adminGroupIds?: readonly string[];
  canRecordSettlement?: boolean;
  onSettled?: (settlement: SettlementResource) => void;
}) {
  const defaultDebt =
    (initialDebtKey
      ? debts.find((d) => getSettlementDebtKey(d) === initialDebtKey)
      : null) ??
    debts.find((d) => d.payerId === currentUserId) ??
    debts[0] ??
    null;

  const initialDefaultHandle = getDefaultHandle(
    getSortedRecipientHandles(defaultDebt),
  );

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
      ? formatMinorUnitsDecimal(selectedDebt.amountCents, selectedDebt.currency)
      : "",
  );
  const [paymentRail, setPaymentRail] = React.useState<
    NonNullable<SettlementResource["paymentRail"]>
  >(
    initialDefaultHandle
      ? mapHandleProviderToPaymentRail(initialDefaultHandle.provider)
      : defaultPaymentRail,
  );
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [idempotencyKey, setIdempotencyKey] = React.useState<string>(() =>
    generateIdempotencyKey(),
  );

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setIdempotencyKey(generateIdempotencyKey());
    }
  }

  const activeHandle = React.useMemo(
    () =>
      selectedHandleId !== MANUAL_HANDLE_VALUE
        ? (recipientHandles.find((h) => h.id === selectedHandleId) ??
          getDefaultHandle(recipientHandles))
        : null,
    [recipientHandles, selectedHandleId],
  );

  const effectivePaymentRail: NonNullable<SettlementResource["paymentRail"]> =
    activeHandle
      ? mapHandleProviderToPaymentRail(activeHandle.provider)
      : paymentRail;

  const handleDebtChange = (nextKey: string) => {
    setSelectedKey(nextKey);
    setIdempotencyKey(generateIdempotencyKey());
    const match =
      debts.find((d) => getSettlementDebtKey(d) === nextKey) ?? null;
    if (match) {
      setAmountInput(
        formatMinorUnitsDecimal(match.amountCents, match.currency),
      );
      const nextDefault = getDefaultHandle(getSortedRecipientHandles(match));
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
      if (found) setPaymentRail(mapHandleProviderToPaymentRail(found.provider));
    }
    setErrorMessage(null);
  };

  const currency = selectedDebt?.currency ?? "USD";
  const parsedAmountCents = parseCurrencyInputToMinorUnits(
    amountInput,
    currency,
  );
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
    isDebtorForSelectedDebt &&
    !isCreditorForSelectedDebt &&
    !isSelectedGroupAdmin;
  const canRecordSelectedDebt =
    canRecordSettlement ??
    (isCreditorForSelectedDebt ||
      isSelectedGroupAdmin ||
      isDebtorForSelectedDebt);

  const effectiveRecipientTag =
    activeHandle?.handle ??
    (selectedDebt?.recipientId === currentUserId
      ? currentUserInstantTag
      : null);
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

  const paymentDeepLink = React.useMemo(
    () =>
      buildPaymentDeepLink({
        selectedDebt,
        isAmountValid,
        parsedAmountCents,
        currency,
        effectivePaymentRail,
        effectiveRecipientTag,
      }),
    [
      currency,
      effectivePaymentRail,
      effectiveRecipientTag,
      isAmountValid,
      parsedAmountCents,
      selectedDebt,
    ],
  );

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
      const requestBody: CreateSettlementRequest = {
        groupId: selectedDebt.groupId,
        payerId: selectedDebt.payerId,
        recipientId: selectedDebt.recipientId,
        amountCents: parsedAmountCents,
        currency,
        paymentRail: effectivePaymentRail,
        ...(activeHandle ? { settlementHandleId: activeHandle.id } : {}),
      };
      const response = await fetchResponse("/api/settlements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(requestBody),
      });
      const payload = await parseJsonSafe<
        Partial<CreateSettlementResponse> & {
          error?: string;
        }
      >(response, {});
      if (!response.ok || !payload.data) {
        setErrorMessage(
          extractApiErrorMessage(payload, "Unable to record settlement."),
        );
        return;
      }
      setIdempotencyKey(generateIdempotencyKey());
      onSettled?.(payload.data);
      onClose();
    } catch (err) {
      console.error("[record-settlement-modal] Submit failed:", err);
      setErrorMessage("Network error while recording settlement.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const debtOptions: SelectOptionProps[] = debts.map((d) => ({
    value: getSettlementDebtKey(d),
    label: `${d.payerId === currentUserId ? "You" : d.payer.fullName} → ${d.recipientId === currentUserId ? "You" : d.recipient.fullName} (${formatMinorUnits(d.amountCents, d.currency)})`,
    description: d.groupName,
  }));

  const handleOptions: SelectOptionProps[] = React.useMemo(() => {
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
    if (!selectedDebt || !isAmountValid || parsedAmountCents === null)
      return null;
    if (parsedAmountCents < selectedDebt.amountCents) {
      return `Partial payment: ${formatMinorUnits(selectedDebt.amountCents - parsedAmountCents, currency)} will remain unsettled.`;
    }
    if (parsedAmountCents === selectedDebt.amountCents) {
      return `Full settlement: clears this balance to ${formatMinorUnits(0, currency)}.`;
    }
    return `Exceeds owed balance of ${formatMinorUnits(selectedDebt.amountCents, currency)} by ${formatMinorUnits(parsedAmountCents - selectedDebt.amountCents, currency)}.`;
  }, [currency, isAmountValid, parsedAmountCents, selectedDebt]);

  const activeProviderLabel =
    effectivePaymentRail === "VENMO"
      ? "Venmo"
      : effectivePaymentRail === "ZELLE"
        ? "Zelle"
        : effectivePaymentRail === "CASH_APP"
          ? "Cash App"
          : null;

  return {
    selectedDebt,
    recipientHandles,
    selectedHandleId,
    amountInput,
    setAmountInput,
    paymentRail,
    setPaymentRail,
    errorMessage,
    setErrorMessage,
    isSubmitting,
    activeHandle,
    effectivePaymentRail,
    handleDebtChange,
    handleSwitcherChange,
    currency,
    parsedAmountCents,
    isAmountValid,
    isPendingConfirmationMode,
    canRecordSelectedDebt,
    recipientDisplayTag,
    selfPayerDisplayTag,
    paymentDeepLink,
    handleSubmit,
    debtOptions,
    handleOptions,
    settlementProgressHint,
    activeProviderLabel,
  };
}
