"use client";

import * as React from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface ExpenseEmptyGroupsCardProps {
  id?: string;
  "aria-label"?: string;
  onCreateGroup: () => void;
  onBack: () => void;
  disabled?: boolean;
}

export function ExpenseEmptyGroupsCard({
  id = "expense-modal-empty-groups-card",
  "aria-label": ariaLabel = "No active split groups",
  onCreateGroup,
  onBack,
  disabled = false,
}: ExpenseEmptyGroupsCardProps) {
  return (
    <div
      id={id}
      data-testid={id}
      role="region"
      aria-label={ariaLabel}
      className="flex flex-col items-center justify-center gap-4 px-2 py-6 text-center sm:px-4 sm:py-8"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-300 bg-amber-50 text-amber-700">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-base font-bold text-on-surface">
          No active split groups
        </h3>
        <p className="max-w-sm text-sm text-outline">
          Create a group right here to start splitting this expense.
        </p>
      </div>

      <div className="mt-2 flex w-full flex-col gap-2.5">
        <Button
          id="expense-modal-create-group-btn"
          type="button"
          variant="primary"
          size="md"
          disabled={disabled}
          aria-label="Create a group first"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={onCreateGroup}
          className="w-full"
        >
          Create a group first
        </Button>
        <Button
          id="expense-modal-empty-groups-back-btn"
          type="button"
          variant="secondary"
          size="md"
          disabled={disabled}
          aria-label="Back"
          onClick={onBack}
          className="w-full"
        >
          Back
        </Button>
      </div>
    </div>
  );
}
