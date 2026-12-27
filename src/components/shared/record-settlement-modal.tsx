"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Dialog, useModalInstanceKey } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { InfoNote } from "@/components/ui/info-note";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type { SettlementResource } from "@/dto/settlements";
import { formatMinorUnitsDecimal, getCurrencySymbol } from "@/utils/money";
import {
  getSettlementDebtKey,
  MANUAL_HANDLE_VALUE,
  MANUAL_RAIL_OPTIONS,
  PAYMENT_RAIL_OPTIONS,
} from "./utils/record-settlement-helpers";
import {
  RecordSettlementSummaryCard,
  SettlementLogAndLinkBox,
} from "./record-settlement-summary-card";
import { useRecordSettlementState } from "./hooks/use-record-settlement-state";

export { getSettlementDebtKey };

export interface RecordSettlementModalProps {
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
  defaultPaymentRail?: NonNullable<SettlementResource["paymentRail"]>;
  currentUserInstantTag?: string | null;
  isGroupAdmin?: boolean;
  adminGroupIds?: readonly string[];
  canRecordSettlement?: boolean;
  onSettled?: (settlement: SettlementResource) => void;
}

export function RecordSettlementModal(props: RecordSettlementModalProps) {
  const modalKey = useModalInstanceKey(
    props.open,
    props.initialDebtKey ?? "default",
  );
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
  const amountHintId = React.useId();

  const state = useRecordSettlementState({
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
  });

  const isSubmitDisabled =
    !state.selectedDebt ||
    !state.isAmountValid ||
    !state.canRecordSelectedDebt ||
    state.isSubmitting;

  return (
    <Dialog
      id="record-settlement-dialog"
      open={open}
      onClose={state.isSubmitting ? () => {} : onClose}
      title="Record Settlement"
      aria-label={`${"Record Settlement"}`}
      description="Log a full or partial payment within a single group ledger."
      size="md"
      closeOnBackdropClick={!state.isSubmitting}
      closeOnEscape={!state.isSubmitting}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:justify-end">
          <Button
            id="settlement-modal-cancel-btn"
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Cancel"
            disabled={state.isSubmitting}
            onClick={onClose}
            className="h-11 w-full sm:h-9 sm:w-auto"
          >
            Cancel
          </Button>
          {state.isPendingConfirmationMode ? (
            <Button
              id="settlement-modal-submit-pending-btn"
              type="submit"
              form="record-settlement-form"
              variant="primary"
              size="sm"
              loading={state.isSubmitting}
              disabled={isSubmitDisabled}
              leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              aria-label="Mark as Paid (Pending Confirmation)"
              className="h-11 w-full sm:h-9 sm:w-auto"
            >
              Mark as Paid (Pending Confirmation)
            </Button>
          ) : (
            <Button
              id="settlement-modal-submit-btn"
              type="submit"
              form="record-settlement-form"
              variant="primary"
              size="sm"
              loading={state.isSubmitting}
              disabled={isSubmitDisabled}
              leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              aria-label="Mark as Settled"
              className="h-11 w-full sm:h-9 sm:w-auto"
            >
              Mark as Settled
            </Button>
          )}
        </div>
      }
    >
      <form
        id="record-settlement-form"
        noValidate
        onSubmit={state.handleSubmit}
        aria-label="Record settlement form"
        className="flex flex-col gap-4"
      >
        {state.errorMessage && (
          <AlertBanner
            id="settlement-modal-error-banner"
            tone="error"
            title="Could not record settlement"
            description={state.errorMessage}
          />
        )}

        {debts.length === 0 ? (
          <AlertBanner
            id="settlement-modal-settled-banner"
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
              options={state.debtOptions}
              value={
                state.selectedDebt
                  ? getSettlementDebtKey(state.selectedDebt)
                  : ""
              }
              onChange={state.handleDebtChange}
            />

            {state.isPendingConfirmationMode && (
              <AlertBanner
                id="settlement-modal-confirmation-banner"
                tone="info"
                title="Recipient confirmation required"
                description="Marking this as paid notifies the recipient to confirm receipt before balances update."
              />
            )}

            {state.selectedDebt && (
              <RecordSettlementSummaryCard
                selectedDebt={state.selectedDebt}
                currentUserId={currentUserId}
                currency={state.currency}
                parsedAmountCents={state.parsedAmountCents}
                onUseFullBalance={() => {
                  state.setAmountInput(
                    formatMinorUnitsDecimal(
                      state.selectedDebt!.amountCents,
                      state.currency,
                    ),
                  );
                  state.setErrorMessage(null);
                }}
              />
            )}

            <div className="flex flex-col gap-1.5">
              <Input
                id="settlement-modal-amount-input"
                label={`Settlement Amount (${state.currency})`}
                aria-label="Settlement Amount"
                name="settlement_amount"
                type="text"
                inputMode="decimal"
                required
                autoFocus
                prefix={getCurrencySymbol(state.currency)}
                value={state.amountInput}
                onChange={(e) => {
                  state.setAmountInput(e.target.value);
                  state.setErrorMessage(null);
                }}
                error={
                  state.amountInput.trim() !== "" && !state.isAmountValid
                    ? "Enter a valid positive amount."
                    : undefined
                }
                aria-describedby={
                  state.settlementProgressHint ? amountHintId : undefined
                }
                className="text-lg font-semibold tabular-nums"
              />
              {state.settlementProgressHint && (
                <p
                  id={amountHintId}
                  data-testid="settlement-progress-hint"
                  className="text-xs text-ink-muted-48 tabular-nums"
                >
                  {state.settlementProgressHint}
                </p>
              )}
            </div>

            {state.recipientHandles.length > 0 ? (
              <>
                <Select
                  id="settlement-modal-handle-select"
                  label="Recipient Settlement Handle"
                  aria-label="Settlement Handle"
                  options={state.handleOptions}
                  value={
                    state.activeHandle
                      ? state.activeHandle.id
                      : MANUAL_HANDLE_VALUE
                  }
                  onChange={state.handleSwitcherChange}
                />
                {state.selectedHandleId === MANUAL_HANDLE_VALUE && (
                  <Select
                    id="settlement-modal-manual-rail-select"
                    label="Manual Payment Rail"
                    aria-label="Payment Rail"
                    options={MANUAL_RAIL_OPTIONS}
                    value={
                      MANUAL_RAIL_OPTIONS.some(
                        (o) => o.value === state.paymentRail,
                      )
                        ? state.paymentRail
                        : "CASH"
                    }
                    onChange={(val) =>
                      state.setPaymentRail(
                        val as NonNullable<SettlementResource["paymentRail"]>,
                      )
                    }
                  />
                )}
              </>
            ) : (
              <Select
                id="settlement-modal-payment-rail-select"
                label="Payment Rail (Log & Link)"
                aria-label="Payment Rail"
                options={PAYMENT_RAIL_OPTIONS}
                value={state.paymentRail}
                onChange={(val) =>
                  state.setPaymentRail(
                    val as NonNullable<SettlementResource["paymentRail"]>,
                  )
                }
              />
            )}

            {state.selectedDebt && state.activeProviderLabel && (
              <SettlementLogAndLinkBox
                effectivePaymentRail={state.effectivePaymentRail}
                activeProviderLabel={state.activeProviderLabel}
                activeHandle={state.activeHandle}
                recipientDisplayTag={state.recipientDisplayTag}
                selfPayerDisplayTag={state.selfPayerDisplayTag}
                paymentDeepLink={state.paymentDeepLink}
              />
            )}

            {state.selectedDebt &&
              (state.effectivePaymentRail === "CASH" ||
                state.effectivePaymentRail === "BANK_SETTLEMENT" ||
                state.effectivePaymentRail === "OTHER") && (
                <p className="text-xs text-ink-muted-48">
                  Records an immutable settlement event in {state.currency}. No
                  funds move through LedgerSplit servers.
                </p>
              )}

            {state.selectedDebt && !state.canRecordSelectedDebt && (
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
