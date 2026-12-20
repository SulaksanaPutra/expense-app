"use client";

import { expenseKeys } from "@/lib/query/expense-keys";
import { useQuery } from "@tanstack/react-query";
import type {
  ExpenseAdjustmentResource,
  ListExpenseAdjustmentsResponse,
} from "@/dto/expense-adjustments";
import type {
  ExpenseRevisionResource,
  ListExpenseRevisionsResponse,
} from "@/dto/expense-revisions";
import { fetchJsonOrEmptyList, HttpRequestError } from "@/utils/http";

interface ExpenseInspectMetaResult {
  revisions: ExpenseRevisionResource[];
  adjustments: ExpenseAdjustmentResource[];
  error: string | null;
}

export function useExpenseInspectMeta(
  inspectExpenseId: string | null,
  inspectGroupId: string | null,
) {
  const hasIds = Boolean(inspectExpenseId && inspectGroupId);

  const query = useQuery<ExpenseInspectMetaResult>({
    queryKey: expenseKeys.inspectMeta(inspectExpenseId, inspectGroupId),
    enabled: hasIds,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const encId = encodeURIComponent(inspectExpenseId!);
      const encGroup = encodeURIComponent(inspectGroupId!);

      const [revResult, adjResult] = await Promise.allSettled([
        fetchJsonOrEmptyList<ListExpenseRevisionsResponse>(
          `/api/expenses/${encId}/revisions?groupId=${encGroup}`,
          signal,
        ),
        fetchJsonOrEmptyList<ListExpenseAdjustmentsResponse>(
          `/api/expenses/${encId}/adjustments?groupId=${encGroup}`,
          signal,
        ),
      ]);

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

      return {
        revisions: nextRevisions,
        adjustments: nextAdjustments,
        error:
          errors.length > 0 ? `Unable to load ${errors.join(" and ")}.` : null,
      };
    },
  });

  return {
    isLoadingMeta: hasIds && query.isPending,
    revisions: hasIds && query.data ? query.data.revisions : [],
    adjustments: hasIds && query.data ? query.data.adjustments : [],
    metaError: hasIds && query.data ? query.data.error : null,
  };
}
