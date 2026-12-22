"use client";

import * as React from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { EmptyState } from "@/components/ui/empty-state";
import type { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";
import type { ExpenseRevisionResource } from "@/dto/expense-revisions";
import { formatMinorUnits } from "@/utils/money";
import { formatShortDate } from "@/app/(app)/expenses/utils/expenses-category-visuals";

export interface ExpenseInspectActivitySectionsProps {
  isLocked: boolean;
  currency: string;
  adjustments: ExpenseAdjustmentResource[];
  revisions: ExpenseRevisionResource[];
  isLoadingMeta: boolean;
  metaError: string | null;
}

export function ExpenseInspectActivitySections({
  isLocked,
  currency,
  adjustments,
  revisions,
  isLoadingMeta,
  metaError,
}: ExpenseInspectActivitySectionsProps) {
  return (
    <>
      {metaError && (
        <AlertBanner
          tone="error"
          title="Unable to load expense activity"
          description={metaError}
        />
      )}

      {(adjustments.length > 0 || isLocked) && (
        <div className="flex flex-col gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            Post-Close Adjustments ({adjustments.length})
          </span>
          {adjustments.length === 0 ? (
            <EmptyState
              title={
                isLoadingMeta
                  ? "Loading adjustments"
                  : "No post-close adjustments"
              }
              description={
                isLoadingMeta
                  ? "Loading adjustments..."
                  : "No offsetting adjustments logged for this expense."
              }
              className="py-2"
            />
          ) : (
            <ul className="divide-y divide-divider-soft rounded-panel border border-hairline bg-canvas">
              {adjustments.map((adj) => (
                <li
                  key={adj.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5 text-body-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">
                      {adj.reason}
                    </p>
                    <p className="text-xs text-outline">
                      {adj.payer.fullName} · {formatShortDate(adj.adjustedAt)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${
                      adj.deltaCents >= 0 ? "text-emerald-700" : "text-danger"
                    }`}
                  >
                    {adj.deltaCents >= 0 ? "+" : "-"}
                    {formatMinorUnits(Math.abs(adj.deltaCents), adj.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {revisions.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            Revision History ({revisions.length})
          </span>
          <ul className="divide-y divide-divider-soft rounded-panel border border-hairline bg-canvas">
            {revisions.map((rev) => (
              <li
                key={rev.id}
                className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">
                    {rev.updatedByUser.fullName}
                  </p>
                  <p className="text-outline">
                    {formatShortDate(rev.createdAt)} ·{" "}
                    {rev.oldSnapshot.description} →{" "}
                    {rev.newSnapshot.description}
                  </p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-ink">
                  {formatMinorUnits(
                    rev.oldSnapshot.amountCents,
                    rev.oldSnapshot.currency || currency,
                  )}{" "}
                  →{" "}
                  {formatMinorUnits(
                    rev.newSnapshot.amountCents,
                    rev.newSnapshot.currency || currency,
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
