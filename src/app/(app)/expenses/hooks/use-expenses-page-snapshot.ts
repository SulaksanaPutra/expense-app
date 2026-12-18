"use client";

import * as React from "react";
import { usePublishPageSnapshot } from "@/components/shell/page-snapshot-context";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupResource } from "@/dto/groups";
import type { SettlementResource } from "@/dto/settlements";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const MAX_SNAPSHOT_ENTITIES = 50;

export function useExpensesPageSnapshot({
  activeGroupId,
  activeGroupName,
  activeGroupStatus,
  currentUserRole,
  cycle,
  cycleClosed,
  kpi,
  totalFilteredItems,
  selectedCategory,
  ownershipFilter,
  statusFilter,
  searchQuery,
  sortBy,
  groups,
  expenses,
  settlements,
}: {
  activeGroupId: string;
  activeGroupName: string | null;
  activeGroupStatus: GroupResource["status"] | null;
  currentUserRole: GroupResource["currentUserRole"] | null;
  cycle: string;
  cycleClosed: boolean;
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  totalFilteredItems: number;
  selectedCategory: string;
  ownershipFilter: string;
  statusFilter: string;
  searchQuery: string;
  sortBy: string;
  groups: ReadonlyArray<{
    id: string;
    name: string;
    status: GroupResource["status"];
  }>;
  expenses: readonly ExpenseResource[];
  settlements: readonly SettlementResource[];
}) {
  const normalizedActiveGroupId =
    !activeGroupId || activeGroupId === ALL_GROUPS_VALUE ? null : activeGroupId;

  const expensesFilterSummary = React.useMemo(() => {
    const parts: string[] = [];
    if (selectedCategory !== "all") {
      parts.push(`Category: ${selectedCategory}`);
    }
    if (ownershipFilter !== "all") {
      parts.push(`Ownership: ${ownershipFilter}`);
    }
    if (statusFilter !== "all") {
      parts.push(`Status: ${statusFilter}`);
    }
    if (searchQuery.trim()) {
      parts.push(`Search: ${searchQuery.trim()}`);
    }
    if (sortBy !== "date-desc") {
      parts.push(`Sort: ${sortBy}`);
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  }, [ownershipFilter, searchQuery, selectedCategory, sortBy, statusFilter]);

  const expensesSnapshot = React.useMemo<HelperPageSnapshotRequest>(
    () => ({
      pageId: "expenses",
      pathname: "/expenses",
      activeGroupId: normalizedActiveGroupId,
      activeGroupName,
      activeGroupStatus,
      currentUserRole,
      cycleSlug: cycle,
      currency: kpi.displayCurrency,
      isCycleLocked: cycleClosed,
      visibleKpis: [
        {
          label: "Total Spent",
          value: formatMinorUnits(
            kpi.totalGroupExpensesCents,
            kpi.displayCurrency,
          ),
        },
        {
          label: "Your Share",
          value: formatMinorUnits(kpi.personalShareCents, kpi.displayCurrency),
        },
        {
          label: "Unsettled",
          value: formatMinorUnits(kpi.unsettledTotalCents, kpi.displayCurrency),
        },
        {
          label: "Pending Items",
          value: String(kpi.pendingItemsCount),
        },
        {
          label: "Matching Expenses",
          value: String(totalFilteredItems),
        },
      ],
      activeFilterSummary: expensesFilterSummary,
      groups: groups
        .filter((group) => group.name.trim().length > 0)
        .slice(0, MAX_SNAPSHOT_ENTITIES)
        .map((group) => ({
          id: group.id,
          name: group.name.trim(),
          status: group.status,
        })),
      expenses: expenses
        .filter((expense) => expense.description.trim().length > 0)
        .slice(0, MAX_SNAPSHOT_ENTITIES)
        .map((expense) => ({
          id: expense.id,
          groupId: expense.groupId,
          description: expense.description.trim(),
          amountCents: Math.trunc(expense.amountCents),
        })),
      settlements: settlements
        .slice(0, MAX_SNAPSHOT_ENTITIES)
        .map((settlement) => ({
          id: settlement.id,
          groupId: settlement.groupId,
          status: settlement.status,
          amountCents: Math.trunc(settlement.amountCents),
        })),
    }),
    [
      activeGroupName,
      activeGroupStatus,
      currentUserRole,
      cycle,
      cycleClosed,
      expenses,
      expensesFilterSummary,
      groups,
      kpi.displayCurrency,
      kpi.pendingItemsCount,
      kpi.personalShareCents,
      kpi.totalGroupExpensesCents,
      kpi.unsettledTotalCents,
      normalizedActiveGroupId,
      settlements,
      totalFilteredItems,
    ],
  );

  usePublishPageSnapshot(expensesSnapshot);
}
