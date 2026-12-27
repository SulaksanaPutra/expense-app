"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { computeTaxTipExactAllocation } from "./utils/expense-split-eval";

export interface ExpenseTaxTipHelperProps {
  selectedMemberIds: readonly string[];
  exactInputs: Record<string, string>;
  baseCurrency: string;
  baseCurrencySymbol: string;
  taxInput: string;
  taxMode: "percent" | "amount";
  tipInput: string;
  tipMode: "percent" | "amount";
  onTaxInputChange: (val: string) => void;
  onToggleTaxMode: () => void;
  onTipInputChange: (val: string) => void;
  onToggleTipMode: () => void;
  onApplied: (
    nextExact: Record<string, string>,
    newTotalFormatted: string,
  ) => void;
  onError: (message: string) => void;
}

export function ExpenseTaxTipHelper({
  selectedMemberIds,
  exactInputs,
  baseCurrency,
  baseCurrencySymbol,
  taxInput,
  taxMode,
  tipInput,
  tipMode,
  onTaxInputChange,
  onToggleTaxMode,
  onTipInputChange,
  onToggleTipMode,
  onApplied,
  onError,
}: ExpenseTaxTipHelperProps) {
  const handleApply = () => {
    const result = computeTaxTipExactAllocation({
      selectedMemberIds,
      exactInputs,
      baseCurrency,
      taxInput,
      taxMode,
      tipInput,
      tipMode,
    });
    if (!result.ok) {
      onError(result.error);
      return;
    }
    onApplied(result.nextExact, result.newTotalFormatted);
  };

  return (
    <div
      data-testid="expense-modal-tax-tip-helper"
      className="flex flex-col gap-2.5 rounded-panel border border-hairline bg-canvas p-3"
    >
      <p className="text-label-sm text-outline">
        Enter each person&apos;s pre-tax dish below, then add shared tax and tip
        to distribute proportionally.
      </p>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Input
              id="expense-modal-tax-input"
              label="Tax"
              type="text"
              inputMode="decimal"
              placeholder={taxMode === "percent" ? "e.g. 10" : "0.00"}
              value={taxInput}
              onChange={(e) => onTaxInputChange(e.target.value)}
              className="h-9 text-xs tabular-nums"
            />
          </div>
          <Button
            id="expense-modal-tax-mode-btn"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={
              taxMode === "percent"
                ? "Switch tax input to fixed amount"
                : "Switch tax input to percentage"
            }
            onClick={onToggleTaxMode}
            className="mt-5 h-11 w-11 shrink-0 px-0 text-xs font-semibold sm:h-9 sm:w-10"
          >
            {taxMode === "percent" ? "%" : baseCurrencySymbol}
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Input
              id="expense-modal-tip-input"
              label="Tip / Service"
              type="text"
              inputMode="decimal"
              placeholder={tipMode === "percent" ? "e.g. 15" : "0.00"}
              value={tipInput}
              onChange={(e) => onTipInputChange(e.target.value)}
              className="h-9 text-xs tabular-nums"
            />
          </div>
          <Button
            id="expense-modal-tip-mode-btn"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={
              tipMode === "percent"
                ? "Switch tip input to fixed amount"
                : "Switch tip input to percentage"
            }
            onClick={onToggleTipMode}
            className="mt-5 h-11 w-11 shrink-0 px-0 text-xs font-semibold sm:h-9 sm:w-10"
          >
            {tipMode === "percent" ? "%" : baseCurrencySymbol}
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button
          id="expense-modal-apply-tax-tip-btn"
          type="button"
          variant="primary"
          size="sm"
          onClick={handleApply}
        >
          Apply to Exact Split
        </Button>
      </div>
    </div>
  );
}
