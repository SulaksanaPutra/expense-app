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
import { fetchJsonOrEmptyList, HttpRequestError } from "@/utils/http";

export function useExpenseInspectMeta(
  inspectExpenseId: string | null,
  inspectGroupId: string | null,
) {
  const [metaState, setMetaState] = React.useState<{
    expenseId: string | null;
    revisions: ExpenseRevisionResource[];
    adjustments: ExpenseAdjustmentResource[];
    error: string | null;
  }>({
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
      const [revResult, adjResult] = await Promise.allSettled([
        fetchJsonOrEmptyList<ListExpenseRevisionsResponse>(
          `/api/expenses/${encId}/revisions?groupId=${encGroup}`,
          controller.signal,
        ),
        fetchJsonOrEmptyList<ListExpenseAdjustmentsResponse>(
          `/api/expenses/${encId}/adjustments?groupId=${encGroup}`,
          controller.signal,
        ),
      ]);

      if (controller.signal.aborted) return;

      const errors: string[] = [];
      let nextRevisions: ExpenseRevisionResource[] = [];
      let nextAdjustments: ExpenseAdjustmentResource[] = [];

      if (revResult.status === "fulfilled") {
        nextRevisions = Array.isArray(revResult.value.data)
          ? revResult.value.data
          : [];
      } else {
        const reason = revResult.reason;
        errors.push(
          reason instanceof HttpRequestError
            ? `revisions (${reason.status})`
            : "revisions",
        );
      }

      if (adjResult.status === "fulfilled") {
        nextAdjustments = Array.isArray(adjResult.value.data)
          ? adjResult.value.data
          : [];
      } else {
        const reason = adjResult.reason;
        errors.push(
          reason instanceof HttpRequestError
            ? `adjustments (${reason.status})`
            : "adjustments",
        );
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
