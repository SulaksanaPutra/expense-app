"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import type { SelectOptionProps } from "@/components/ui/Select";
import { getCurrencySymbol } from "@/utils/money";

const CURRENCY_OPTIONS: SelectOptionProps[] = [
  { value: "USD", label: "USD ($) — US Dollar" },
  { value: "EUR", label: "EUR (€) — Euro" },
  { value: "GBP", label: "GBP (£) — British Pound" },
  { value: "CAD", label: "CAD ($) — Canadian Dollar" },
  { value: "AUD", label: "AUD ($) — Australian Dollar" },
  { value: "JPY", label: "JPY (¥) — Japanese Yen" },
  { value: "IDR", label: "IDR (Rp) — Indonesian Rupiah" },
];

export interface SplitRulesPoliciesSectionProps {
  idPrefix: string;
  groupId: string;
  canEdit: boolean;
  saving: boolean;
  currency: string;
  onCurrencyChange: (value: string) => void;
  cycleResetOption: string;
  cycleResetOptions: SelectOptionProps[];
  onCycleResetChange: (value: string) => void;
  allowAnyMemberAddExpense: boolean;
  onAllowAnyMemberAddExpenseChange: (value: boolean) => void;
  requireReceiptOver100: boolean;
  onRequireReceiptOver100Change: (value: boolean) => void;
  sendCycleCloseReminders: boolean;
  onSendCycleCloseRemindersChange: (value: boolean) => void;
}

export function SplitRulesPoliciesSection({
  idPrefix,
  groupId,
  canEdit,
  saving,
  currency,
  onCurrencyChange,
  cycleResetOption,
  cycleResetOptions,
  onCycleResetChange,
  allowAnyMemberAddExpense,
  onAllowAnyMemberAddExpenseChange,
  requireReceiptOver100,
  onRequireReceiptOver100Change,
  sendCycleCloseReminders,
  onSendCycleCloseRemindersChange,
}: SplitRulesPoliciesSectionProps) {
  return (
    <>
      <div
        data-tour="split-rules-cycle"
        className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2"
      >
        <div className="min-w-0">
          <Select
            id={`${idPrefix}-currency`}
            label="Group Currency"
            aria-label="Group currency"
            options={CURRENCY_OPTIONS}
            value={currency}
            onChange={onCurrencyChange}
            disabled={!canEdit}
          />
        </div>
        <div className="min-w-0">
          <Select
            id={`${idPrefix}-cycle-reset`}
            label="Cycle Reset Day"
            aria-label="Cycle reset day"
            options={cycleResetOptions}
            value={cycleResetOption}
            onChange={onCycleResetChange}
            disabled={!canEdit}
          />
        </div>
      </div>

      <div className="space-y-3 pt-1">
        <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
          Automation &amp; Policies
        </span>

        <div className="rounded-panel border border-outline-variant/60 bg-surface-container-low p-3.5">
          <Switch
            id={`${idPrefix}-policy-add-expense`}
            label="Allow any member to add expenses"
            description="Members can log receipts directly without prior sign-off"
            checked={allowAnyMemberAddExpense}
            onCheckedChange={onAllowAnyMemberAddExpenseChange}
            disabled={!canEdit}
            tone="success"
            size="md"
            className="w-full"
          />
        </div>

        <div className="rounded-panel border border-outline-variant/60 bg-surface-container-low p-3.5">
          <Switch
            id={`${idPrefix}-policy-receipt-100`}
            label={`Require receipt for expenses over ${getCurrencySymbol(currency)}100`}
            description="Enforce image or PDF receipt attachment before splitting"
            checked={requireReceiptOver100}
            onCheckedChange={onRequireReceiptOver100Change}
            disabled={!canEdit}
            tone="success"
            size="md"
            className="w-full"
          />
        </div>

        <div className="rounded-panel border border-outline-variant/60 bg-surface-container-low p-3.5">
          <Switch
            id={`${idPrefix}-policy-cycle-reminders`}
            label="Send reminders when cycle closes"
            description="Automated notification 48 hours prior to monthly cut-off"
            checked={sendCycleCloseReminders}
            onCheckedChange={onSendCycleCloseRemindersChange}
            disabled={!canEdit}
            tone="success"
            size="md"
            className="w-full"
          />
        </div>
      </div>

      {canEdit && (
        <div className="mt-6 flex items-center justify-end border-t border-divider-soft pt-4">
          <Button
            id={`${idPrefix}-save-rules-${groupId}`}
            type="submit"
            variant="primary"
            size="md"
            loading={saving}
            leftIcon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Save Rules
          </Button>
        </div>
      )}
    </>
  );
}
