"use client";

import * as React from "react";
import type {
  ExpenseAdjustmentResource,
  ListExpenseAdjustmentsResponse,
} from "@/dto/expense-adjustments";
import type {
  ExpenseRevisionResource,
  ListExpenseRevisionsResponse,
} from "@/dto/expense-revisions";

interface InspectMetaState {
  expenseId: string | null;
  revisions: ExpenseRevisionResource[];
  adjustments: ExpenseAdjustmentResource[];
  error: string | null;
}

export function useExpenseInspectMeta(
  inspectExpenseId: string | null,
  inspectGroupId: string | null,
) {
  const [metaState, setMetaState] = React.useState<InspectMetaState>({
    expenseId: null,
    revisions: [],
    adjustments: [],
    error: null,
  });

  React.useEffect(() => {
    if (!inspectExpenseId || !inspectGroupId) {
      return;
    }

    const controller = new AbortController();
    const encId = encodeURIComponent(inspectExpenseId);
    const encGroup = encodeURIComponent(inspectGroupId);

    void (async () => {
      try {
        const [revRes, adjRes] = await Promise.all([
          fetch(`/api/expenses/${encId}/revisions`, {
            signal: controller.signal,
          }),
          fetch(`/api/expenses/${encId}/adjustments?groupId=${encGroup}`, {
            signal: controller.signal,
          }),
        ]);

        if (controller.signal.aborted) return;

        const errors: string[] = [];
        let nextRevisions: ExpenseRevisionResource[] = [];
        let nextAdjustments: ExpenseAdjustmentResource[] = [];

        if (revRes.ok) {
          const revText = await revRes.text();
          if (revText) {
            const revPayload = JSON.parse(
              revText,
            ) as Partial<ListExpenseRevisionsResponse>;
            nextRevisions = Array.isArray(revPayload.data)
              ? revPayload.data
              : [];
          }
        } else {
          errors.push(`revisions (${revRes.status})`);
        }

        if (adjRes.ok) {
          const adjText = await adjRes.text();
          if (adjText) {
            const adjPayload = JSON.parse(
              adjText,
            ) as Partial<ListExpenseAdjustmentsResponse>;
            nextAdjustments = Array.isArray(adjPayload.data)
              ? adjPayload.data
              : [];
          }
        } else {
          errors.push(`adjustments (${adjRes.status})`);
        }

        setMetaState({
          expenseId: inspectExpenseId,
          revisions: nextRevisions,
          adjustments: nextAdjustments,
          error:
            errors.length > 0
              ? `Unable to load ${errors.join(" and ")}.`
              : null,
        });
      } catch (err) {
        if (!controller.signal.aborted) {
          setMetaState({
            expenseId: inspectExpenseId,
            revisions: [],
            adjustments: [],
            error:
              err instanceof Error
                ? err.message
                : "Unable to load expense history and adjustments.",
          });
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [inspectExpenseId, inspectGroupId]);

  const hasIds = Boolean(inspectExpenseId && inspectGroupId);
  const isMetaCurrent = hasIds && metaState.expenseId === inspectExpenseId;

  return {
    isLoadingMeta: hasIds && metaState.expenseId !== inspectExpenseId,
    revisions: isMetaCurrent ? metaState.revisions : [],
    adjustments: isMetaCurrent ? metaState.adjustments : [],
    metaError: isMetaCurrent ? metaState.error : null,
  };
}
