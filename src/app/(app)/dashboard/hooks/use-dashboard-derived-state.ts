"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import {
  getBillingCycleWindow,
  isBillingCycleClosedForWindow,
} from "@/app/(app)/dashboard/utils/dashboard-cycles";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import { resolveScopedGroups } from "@/components/shared/hooks/use-group-queries";
import { resolveGroupCycleAnchorDay } from "@/utils/cycles";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const RECENT_TX_PAGE_SIZE = 5;

export function resolveLedgerGroups(
  initialGroups: readonly {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupMemberResource["role"] | null;
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      status: GroupMemberResource["status"];
    }>;
  }[],
  shellGroups: readonly (ReturnType<
    typeof composeShellState
  >["groups"][number] & {
    members?: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
    }>;
  })[],
  archivedGroupIds?: readonly string[],
): {
  id: string;
  name: string;
  slug: string;
  status: GroupResource["status"];
  baseCurrency: string;
  splitMode: GroupResource["splitMode"];
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay: number;
  autoSettleOnReset?: boolean;
  currentUserRole?: GroupMemberResource["role"] | null;
  currentUserStatus?: GroupMemberResource["status"] | null;
  members: Array<{
    userId: string;
    fullName: string;
    status: GroupMemberResource["status"];
  }>;
}[] {
  const shellById = new Map(shellGroups.map((sg) => [sg.id, sg]));
  const mergedById = new Map<
    string,
    {
      id: string;
      name: string;
      slug: string;
      status: GroupResource["status"];
      baseCurrency: string;
      splitMode: GroupResource["splitMode"];
      operationalBudgetCents: number | null;
      billingCycleAnchorDay: number;
      cycleResetDay: number;
      autoSettleOnReset?: boolean;
      currentUserRole?: GroupMemberResource["role"] | null;
      currentUserStatus?: GroupMemberResource["status"] | null;
      members: Array<{
        userId: string;
        fullName: string;
        status: GroupMemberResource["status"];
      }>;
    }
  >();

  for (const g of initialGroups) {
    const sg = shellById.get(g.id);
    mergedById.set(g.id, {
      ...g,
      name: sg?.name ?? g.name,
      slug: sg?.slug ?? g.slug,
      status: sg?.status ?? g.status,
      baseCurrency: sg?.baseCurrency ?? g.baseCurrency,
      splitMode: sg?.splitMode ?? g.splitMode,
      currentUserRole: sg?.currentUserRole ?? g.currentUserRole,
      currentUserStatus: sg?.currentUserStatus ?? g.currentUserStatus,
    });
  }

  for (const sg of shellGroups) {
    if (!mergedById.has(sg.id)) {
      mergedById.set(sg.id, {
        id: sg.id,
        name: sg.name,
        slug: sg.slug ?? sg.id,
        status: sg.status,
        baseCurrency: sg.baseCurrency,
        splitMode: sg.splitMode ?? "EQUAL",
        operationalBudgetCents: null,
        billingCycleAnchorDay: 1,
        cycleResetDay: 1,
        autoSettleOnReset: true,
        currentUserRole: sg.currentUserRole ?? null,
        currentUserStatus: sg.currentUserStatus ?? null,
        members: (sg.members ?? []).map((m) => ({
          userId: m.id,
          fullName: m.fullName,
          status: "ACTIVE" as const,
        })),
      });
    }
  }

  return resolveScopedGroups(
    Array.from(mergedById.values()),
    ALL_GROUPS_VALUE,
    archivedGroupIds,
  );
}

export function useDashboardDerivedState(params: {
  effectiveGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupMemberResource["role"] | null;
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      status: GroupMemberResource["status"];
    }>;
  }[];
  shellGroups: (ReturnType<typeof composeShellState>["groups"][number] & {
    members?: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
    }>;
  })[];
  activeGroupId: string;
  currentUserId: string;
  cycle: string;
  ledgerExpenses: ExpenseResource[];
  groupDebts: GroupDebtResource[];
  serverSettlements: SettlementResource[];
  addedSettlements: SettlementResource[];
  confirmedSettlementIds: Set<string>;
  dismissedSettlementIds: Set<string>;
  serverBillingCycles: BillingCycleResource[];
}) {
  const {
    effectiveGroups,
    shellGroups,
    activeGroupId,
    currentUserId,
    cycle,
    ledgerExpenses,
    groupDebts,
    serverSettlements,
    addedSettlements,
    confirmedSettlementIds,
    dismissedSettlementIds,
    serverBillingCycles,
  } = params;

  const scopedGroups = React.useMemo(
    () => resolveScopedGroups(effectiveGroups, activeGroupId),
    [activeGroupId, effectiveGroups],
  );

  const modalGroups = React.useMemo<
    (ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    })[]
  >(() => {
    const shellById = new Map(shellGroups.map((g) => [g.id, g]));
    return effectiveGroups.map((g) => {
      const existing = shellById.get(g.id);
      if (existing) return existing;
      return {
        id: g.id,
        name: g.name,
        slug: g.slug,
        status: g.status,
        groupType: "RESIDENTIAL",
        baseCurrency: g.baseCurrency,
        splitMode: g.splitMode,
        activeSplitCount: 0,
        members: g.members
          .filter((m) => m.status === "ACTIVE")
          .map((m) => ({ id: m.userId, fullName: m.fullName })),
      };
    });
  }, [effectiveGroups, shellGroups]);

  const settlements = React.useMemo(() => {
    const byId = new Map<string, SettlementResource>();
    for (const item of addedSettlements) {
      if (dismissedSettlementIds.has(item.id)) continue;
      byId.set(
        item.id,
        confirmedSettlementIds.has(item.id)
          ? { ...item, status: "CONFIRMED" }
          : item,
      );
    }
    for (const item of serverSettlements) {
      if (dismissedSettlementIds.has(item.id) || byId.has(item.id)) continue;
      byId.set(
        item.id,
        confirmedSettlementIds.has(item.id)
          ? { ...item, status: "CONFIRMED" }
          : item,
      );
    }
    return Array.from(byId.values());
  }, [
    addedSettlements,
    confirmedSettlementIds,
    dismissedSettlementIds,
    serverSettlements,
  ]);

  const pendingSettlements = React.useMemo(() => {
    const scopedIds = new Set(scopedGroups.map((g) => g.id));
    return settlements.filter(
      (s) => s.status === "PENDING_CONFIRMATION" && scopedIds.has(s.groupId),
    );
  }, [scopedGroups, settlements]);

  const activeLedgerGroup = React.useMemo(
    () =>
      activeGroupId === ALL_GROUPS_VALUE
        ? null
        : (effectiveGroups.find((g) => g.id === activeGroupId) ?? null),
    [activeGroupId, effectiveGroups],
  );

  const debtsByGroup = React.useMemo(() => {
    const byGroupId = new Map<string, GroupDebtResource[]>();
    for (const edge of groupDebts) {
      const list = byGroupId.get(edge.groupId) ?? [];
      list.push(edge);
      byGroupId.set(edge.groupId, list);
    }
    return scopedGroups.map((group) => ({
      group,
      edges: byGroupId.get(group.id) ?? [],
    }));
  }, [groupDebts, scopedGroups]);

  const adminGroupIds = React.useMemo(
    () =>
      scopedGroups
        .filter((group) => {
          const member = group.members.find((m) => m.userId === currentUserId);
          const userStatus = group.currentUserStatus ?? member?.status ?? null;
          return userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
        })
        .map((group) => group.id),
    [currentUserId, scopedGroups],
  );

  const settleableDebts = React.useMemo(() => {
    const allowed = debtsByGroup.flatMap(({ group, edges }) => {
      if (group.status === "ARCHIVED") return [];
      const member = group.members.find((m) => m.userId === currentUserId);
      const userStatus = group.currentUserStatus ?? member?.status ?? null;
      const isActiveAdmin =
        userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
      return isActiveAdmin
        ? edges
        : edges.filter(
            (edge) =>
              edge.payerId === currentUserId ||
              edge.recipientId === currentUserId,
          );
    });
    return allowed.sort((a, b) => {
      const rank = (edge: GroupDebtResource) =>
        edge.payerId === currentUserId
          ? 0
          : edge.recipientId === currentUserId
            ? 1
            : 2;
      return rank(a) - rank(b) || b.amountCents - a.amountCents;
    });
  }, [currentUserId, debtsByGroup]);

  const topCreditorEdge = React.useMemo(
    () =>
      debtsByGroup
        .flatMap((entry) => entry.edges)
        .find((edge) => edge.payerId === currentUserId) ?? null,
    [currentUserId, debtsByGroup],
  );

  const isPeriodClosed = React.useMemo(
    () =>
      scopedGroups.length > 0 &&
      scopedGroups.every((g) =>
        isBillingCycleClosedForWindow(
          g.id,
          cycle,
          resolveGroupCycleAnchorDay(g),
          serverBillingCycles,
        ),
      ),
    [cycle, scopedGroups, serverBillingCycles],
  );

  const anchorByGroupId = React.useMemo(
    () =>
      new Map(
        effectiveGroups.map((g) => [g.id, resolveGroupCycleAnchorDay(g)]),
      ),
    [effectiveGroups],
  );

  const recentExpenses = React.useMemo(
    () =>
      ledgerExpenses
        .filter((exp) => {
          if (
            activeGroupId !== ALL_GROUPS_VALUE &&
            exp.groupId !== activeGroupId
          ) {
            return false;
          }
          const anchor = anchorByGroupId.get(exp.groupId) ?? 1;
          const { startMs, endMs } = getBillingCycleWindow(cycle, anchor);
          const expMs = Date.parse(exp.expenseDate);
          return Number.isFinite(expMs) && expMs >= startMs && expMs < endMs;
        })
        .slice(0, RECENT_TX_PAGE_SIZE),
    [activeGroupId, anchorByGroupId, cycle, ledgerExpenses],
  );

  return {
    scopedGroups,
    modalGroups,
    settlements,
    pendingSettlements,
    activeLedgerGroup,
    debtsByGroup,
    adminGroupIds,
    settleableDebts,
    topCreditorEdge,
    isPeriodClosed,
    recentExpenses,
  };
}
