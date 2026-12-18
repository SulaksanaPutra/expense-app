"use client";

import * as React from "react";
import { usePublishPageSnapshot } from "@/components/shell/page-snapshot-context";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { SettlementResource } from "@/dto/settlements";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const MAX_SNAPSHOT_ENTITIES = 50;

export function useDashboardPageSnapshot({
  activeGroupId,
  activeGroupName,
  activeGroupStatus,
  currentUserRole,
  cycle,
  isPeriodClosed,
  scopedGroupsCount,
  totalCycleExpensesCount,
  kpi,
  groups,
  expenses,
  settlements,
}: {
  activeGroupId: string;
  activeGroupName: string | null;
  activeGroupStatus: GroupResource["status"] | null;
  currentUserRole: GroupMemberResource["role"] | null;
  cycle: string;
  isPeriodClosed: boolean;
  scopedGroupsCount: number;
  totalCycleExpensesCount: number;
  kpi: {
    displayCurrency: string;
    netSettlementCents: number;
    totalGroupExpensesCents: number;
    personalShareCents: number;
    youOweCents: number;
    owedToYouCents: number;
  };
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

  const dashboardSnapshot = React.useMemo<HelperPageSnapshotRequest>(
    () => ({
      pageId: "dashboard",
      pathname: "/dashboard",
      activeGroupId: normalizedActiveGroupId,
      activeGroupName,
      activeGroupStatus,
      currentUserRole,
      cycleSlug: cycle,
      currency: kpi.displayCurrency,
      isCycleLocked: isPeriodClosed,
      visibleKpis: [
        {
          label: "Net Position",
          value: formatMinorUnits(
            kpi.netSettlementCents,
            kpi.displayCurrency,
            { showPlus: true },
          ),
        },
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
          label: "You Owe",
          value: formatMinorUnits(kpi.youOweCents, kpi.displayCurrency),
        },
        {
          label: "Owed to You",
          value: formatMinorUnits(kpi.owedToYouCents, kpi.displayCurrency),
        },
        {
          label: "Transactions",
          value: String(totalCycleExpensesCount),
        },
      ],
      activeFilterSummary:
        normalizedActiveGroupId === null
          ? `All active groups (${scopedGroupsCount})`
          : null,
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
      expenses,
      groups,
      isPeriodClosed,
      kpi.displayCurrency,
      kpi.netSettlementCents,
      kpi.owedToYouCents,
      kpi.personalShareCents,
      kpi.totalGroupExpensesCents,
      kpi.youOweCents,
      normalizedActiveGroupId,
      scopedGroupsCount,
      settlements,
      totalCycleExpensesCount,
    ],
  );

  usePublishPageSnapshot(dashboardSnapshot);
}
