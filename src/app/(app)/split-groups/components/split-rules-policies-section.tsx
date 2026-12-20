"use client";

import * as React from "react";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { getCurrencySymbol } from "@/utils/money";

export interface SplitRulesPoliciesSectionProps {
  idPrefix: string;
  canEdit: boolean;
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
  canEdit,
  currency,
  allowAnyMemberAddExpense,
  onAllowAnyMemberAddExpenseChange,
  requireReceiptOver100,
  onRequireReceiptOver100Change,
  sendCycleCloseReminders,
  onSendCycleCloseRemindersChange,
}: SplitRulesPoliciesSectionProps) {
  return (
    <Card
      variant="section"
      padding="md"
      data-helper-inspect="group-policies-card"
      className="space-y-4"
    >
      <div>
        <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
          Automation &amp; Policies
        </h3>
        <p className="mt-0.5 truncate text-xs text-outline">
          Control member permissions, receipt requirements, and cycle reminders.
        </p>
      </div>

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
    </Card>
  );
}
