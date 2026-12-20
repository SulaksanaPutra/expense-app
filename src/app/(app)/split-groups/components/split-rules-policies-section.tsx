"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { getCurrencySymbol } from "@/utils/money";

export interface SplitRulesPoliciesSectionProps {
  idPrefix: string;
  groupId: string;
  canEdit: boolean;
  saving: boolean;
  showFooterSubmit?: boolean;
  currency: string;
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
  showFooterSubmit = false,
  currency,
  allowAnyMemberAddExpense,
  onAllowAnyMemberAddExpenseChange,
  requireReceiptOver100,
  onRequireReceiptOver100Change,
  sendCycleCloseReminders,
  onSendCycleCloseRemindersChange,
}: SplitRulesPoliciesSectionProps) {
  return (
    <Card variant="section" padding="md" className="space-y-4">
      <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
        Automation &amp; Policies
      </h3>

      <div className="flex flex-col gap-4 pt-1">
        <Switch
          id={`${idPrefix}-policy-add-expense`}
          label="Allow any member to add expenses"
          checked={allowAnyMemberAddExpense}
          onCheckedChange={onAllowAnyMemberAddExpenseChange}
          disabled={!canEdit}
          tone="success"
          size="md"
          className="w-full"
        />

        <Switch
          id={`${idPrefix}-policy-receipt-100`}
          label={`Require receipt for expenses over ${getCurrencySymbol(currency)}100`}
          checked={requireReceiptOver100}
          onCheckedChange={onRequireReceiptOver100Change}
          disabled={!canEdit}
          tone="success"
          size="md"
          className="w-full"
        />

        <Switch
          id={`${idPrefix}-policy-cycle-reminders`}
          label="Send reminders when cycle closes"
          checked={sendCycleCloseReminders}
          onCheckedChange={onSendCycleCloseRemindersChange}
          disabled={!canEdit}
          tone="success"
          size="md"
          className="w-full"
        />
      </div>

      {showFooterSubmit && canEdit && (
        <div className="flex items-center justify-end border-t border-divider-soft pt-4">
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
    </Card>
  );
}
