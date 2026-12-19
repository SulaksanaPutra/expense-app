"use client";

import * as React from "react";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell/utils/notifications";
import type { ExpenseResource } from "@/dto/expenses";

function getNoopSnapshot(): null {
  return null;
}

export function useExpensesRealtimeSync(params: {
  initialExpenseIdsRef: React.RefObject<Set<string>>;
  setAddedExpenses: React.Dispatch<React.SetStateAction<ExpenseResource[]>>;
  setEditedExpenses: React.Dispatch<
    React.SetStateAction<Record<string, ExpenseResource>>
  >;
  setDeletedExpenseIds: React.Dispatch<React.SetStateAction<string[]>>;
  triggerExpenseHighlight: (expenseId: string) => void;
  refreshLedger: () => void;
}) {
  const {
    initialExpenseIdsRef,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
    triggerExpenseHighlight,
    refreshLedger,
  } = params;

  const subscribeCreated = React.useCallback(() => {
    if (typeof window === "undefined") {
      return () => {};
    }
    const handleCreated = (event: Event) => {
      const created = (event as CustomEvent<ExpenseResource>).detail;
      if (!created || !created.id) return;
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === created.id) ? prev : [created, ...prev],
      );
      triggerExpenseHighlight(created.id);
      refreshLedger();
    };
    window.addEventListener("ledgersplit:expense-created", handleCreated);
    return () =>
      window.removeEventListener("ledgersplit:expense-created", handleCreated);
  }, [refreshLedger, setAddedExpenses, triggerExpenseHighlight]);

  React.useSyncExternalStore(
    subscribeCreated,
    getNoopSnapshot,
    getNoopSnapshot,
  );

  const subscribeRealtimeChange = React.useCallback(() => {
    if (typeof window === "undefined") {
      return () => {};
    }
    const handleRealtimeChange = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          table?: string;
          eventType?: string;
          newRow?: Record<string, unknown> | null;
          oldRow?: Record<string, unknown> | null;
        }>
      ).detail;
      if (!detail) return;
      if (detail.table === "expenses") {
        const expId =
          (typeof detail.newRow?.id === "string" && detail.newRow.id) ||
          (typeof detail.oldRow?.id === "string" && detail.oldRow.id) ||
          null;
        if (expId) {
          const isSoftDeleted =
            detail.eventType === "DELETE" ||
            (detail.newRow?.deleted_at !== undefined &&
              detail.newRow?.deleted_at !== null);
          if (isSoftDeleted) {
            setDeletedExpenseIds((prev) =>
              prev.includes(expId) ? prev : [...prev, expId],
            );
            setAddedExpenses((prev) =>
              prev.filter((item) => item.id !== expId),
            );
            setEditedExpenses((prev) => {
              if (!(expId in prev)) return prev;
              const next = { ...prev };
              delete next[expId];
              return next;
            });
          } else if (detail.eventType === "UPDATE") {
            setEditedExpenses((prev) => {
              if (!(expId in prev)) return prev;
              const next = { ...prev };
              delete next[expId];
              return next;
            });
            if (initialExpenseIdsRef.current?.has(expId)) {
              setAddedExpenses((prev) =>
                prev.filter((item) => item.id !== expId),
              );
            }
          }
        }
        refreshLedger();
      } else if (
        detail.table === "settlements" ||
        detail.table === "billing_cycles" ||
        detail.table === "expense_adjustments"
      ) {
        refreshLedger();
      }
    };

    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, handleRealtimeChange);
    return () =>
      window.removeEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
  }, [
    initialExpenseIdsRef,
    refreshLedger,
    setAddedExpenses,
    setDeletedExpenseIds,
    setEditedExpenses,
  ]);

  React.useSyncExternalStore(
    subscribeRealtimeChange,
    getNoopSnapshot,
    getNoopSnapshot,
  );
}
