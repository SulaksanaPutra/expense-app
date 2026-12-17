"use client";

import * as React from "react";
import { usePublishPageSnapshot } from "@/components/shell/page-snapshot-context";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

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
    }),
    [
      activeGroupName,
      activeGroupStatus,
      currentUserRole,
      cycle,
      isPeriodClosed,
      kpi.displayCurrency,
      kpi.netSettlementCents,
      kpi.owedToYouCents,
      kpi.personalShareCents,
      kpi.totalGroupExpensesCents,
      kpi.youOweCents,
      normalizedActiveGroupId,
      scopedGroupsCount,
      totalCycleExpensesCount,
    ],
  );

  usePublishPageSnapshot(dashboardSnapshot);
}
