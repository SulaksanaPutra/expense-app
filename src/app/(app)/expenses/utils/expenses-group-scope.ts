import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { GroupDebtResource } from "@/dto/group-debts";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { isBillingCycleClosedForWindow } from "@/app/(app)/expenses/utils/expenses-helpers";

export function buildModalGroups(
  initialGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay?: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupResource["currentUserRole"];
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      avatarUrl?: string | null;
      status: GroupMemberResource["status"];
    }>;
  }[],
  shellGroups: (ReturnType<typeof composeShellState>["groups"][number] & {
    members?: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
    }>;
  })[],
): (ReturnType<typeof composeShellState>["groups"][number] & {
  members?: Array<{ id: string; fullName: string; avatarUrl?: string | null }>;
})[] {
  const shellById = new Map(shellGroups.map((g) => [g.id, g]));
  return initialGroups.map((g) => {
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
        .map((m) => ({
          id: m.userId,
          fullName: m.fullName,
          avatarUrl: m.avatarUrl ?? null,
        })),
    };
  });
}

export function deriveExpensesGroupScope(params: {
  initialGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay?: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupResource["currentUserRole"];
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      avatarUrl?: string | null;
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
  debts: GroupDebtResource[];
  billingCycles: BillingCycleResource[];
}) {
  const {
    initialGroups,
    shellGroups,
    activeGroupId,
    currentUserId,
    cycle,
    debts,
    billingCycles,
  } = params;

  const shellById = new Map(shellGroups.map((sg) => [sg.id, sg]));
  const effectiveGroups = initialGroups.map((g) => {
    const sg = shellById.get(g.id);
    return sg ? { ...g, splitMode: sg.splitMode ?? g.splitMode } : g;
  });

  const scopedGroups =
    activeGroupId === ALL_GROUPS_VALUE
      ? effectiveGroups
      : effectiveGroups.filter((g) => g.id === activeGroupId);

  const adminGroupIds = scopedGroups
    .filter((group) => {
      const member = group.members.find((m) => m.userId === currentUserId);
      const userStatus = group.currentUserStatus ?? member?.status ?? null;
      return userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
    })
    .map((group) => group.id);

  const scopedGroupById = new Map(scopedGroups.map((g) => [g.id, g]));
  const settleableDebts = debts
    .filter((edge) => {
      const group = scopedGroupById.get(edge.groupId);
      if (!group || group.status === "ARCHIVED") return false;
      const member = group.members.find((m) => m.userId === currentUserId);
      const userStatus = group.currentUserStatus ?? member?.status ?? null;
      const isActiveAdmin =
        userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
      return (
        isActiveAdmin ||
        edge.payerId === currentUserId ||
        edge.recipientId === currentUserId
      );
    })
    .sort((a, b) => {
      const rank = (edge: GroupDebtResource) =>
        edge.payerId === currentUserId
          ? 0
          : edge.recipientId === currentUserId
            ? 1
            : 2;
      return rank(a) - rank(b) || b.amountCents - a.amountCents;
    })
    .map((edge) => ({
      ...edge,
      groupName: scopedGroupById.get(edge.groupId)?.name ?? "Group",
    }));

  const activeLedgerGroup =
    activeGroupId === ALL_GROUPS_VALUE
      ? null
      : (effectiveGroups.find((g) => g.id === activeGroupId) ?? null);

  const isFormerMemberInActiveGroup = activeLedgerGroup
    ? (activeLedgerGroup.currentUserStatus ??
        activeLedgerGroup.members.find((m) => m.userId === currentUserId)
          ?.status) === "FORMER_MEMBER"
    : false;

  const cycleClosed =
    scopedGroups.length > 0 &&
    scopedGroups.every((g) =>
      isBillingCycleClosedForWindow(
        g.id,
        cycle,
        g.billingCycleAnchorDay,
        billingCycles,
      ),
    );

  return {
    adminGroupIds,
    settleableDebts,
    activeLedgerGroup,
    isFormerMemberInActiveGroup,
    cycleClosed,
  };
}
