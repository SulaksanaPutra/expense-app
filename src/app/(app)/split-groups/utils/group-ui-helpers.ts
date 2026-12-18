import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type {
  GroupAuditLogResource,
  ListGroupAuditLogsRequest,
} from "@/dto/audit-logs";
import type { GroupResource } from "@/dto/groups";

export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function buildInviteJoinPath(slug: string, token: string): string {
  return `/join/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`;
}

export function buildInviteJoinUrl(
  slug: string,
  token: string,
  origin: string,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return `${cleanOrigin}${buildInviteJoinPath(slug, token)}`;
}

export function buildInvitePath(
  group: Pick<GroupResource, "slug" | "inviteToken">,
): string {
  if (!group.inviteToken) return "";
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://ledgersplit.app";
  return buildInviteJoinUrl(group.slug, group.inviteToken, origin);
}

export function getReminderCooldownKey(
  groupId: string,
  debtorId: string,
): string {
  return `${groupId}::${debtorId}`;
}

export function formatCooldownLabel(remainingHours: number): string {
  const hours = Number.isFinite(remainingHours)
    ? Math.max(1, Math.ceil(remainingHours))
    : 1;
  return `Reminded · ${hours}h`;
}

export function resolveGroupCategory(
  group: Pick<GroupResource, "category" | "groupType">,
): NonNullable<GroupResource["category"]> {
  if (group.category) return group.category;
  if (group.groupType === "TRIP") return "TRIP";
  if (group.groupType === "RESIDENTIAL") return "HOME";
  return "OTHER";
}

export function toShellGroupSummary(
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  },
): ReturnType<typeof composeShellState>["groups"][number] & {
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  members?: Array<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>;
} {
  return {
    id: group.id,
    name: group.name,
    slug: group.slug,
    status: group.status,
    groupType: group.groupType,
    category: group.category,
    baseCurrency: group.baseCurrency,
    splitMode: group.splitMode,
    allowAnyMemberAddExpense: group.allowAnyMemberAddExpense,
    requireReceiptOver100: group.requireReceiptOver100,
    currentUserRole: group.currentUserRole,
    currentUserStatus:
      group.members.find((m) => m.isCurrentUser)?.status ?? null,
    activeSplitCount: group.members.filter((m) => m.status === "ACTIVE").length,
    members: group.members.map((m) => ({
      id: m.userId,
      fullName: m.user.fullName,
      email: m.user.email,
      avatarUrl: m.user.avatarUrl,
      sharePercentage: m.sharePercentage,
      shareUnits: m.shareUnits,
    })),
  };
}

export function buildOptimisticGroupViewModel(
  group: GroupResource,
  shellGroup?: ReturnType<typeof composeShellState>["groups"][number] & {
    allowAnyMemberAddExpense?: boolean;
    requireReceiptOver100?: boolean;
    members?: Array<{
      id: string;
      fullName: string;
      email?: string;
      avatarUrl?: string | null;
      sharePercentage?: number;
      shareUnits?: number;
    }>;
  },
  currentUserId?: string | null,
): ReturnType<typeof composeSplitGroupViewModel> & {
  isCurrentCycleClosed?: boolean;
  auditLogs?: GroupAuditLogResource[];
} {
  const members: ReturnType<
    typeof composeSplitGroupViewModel
  >["members"][number][] = (shellGroup?.members ?? []).map((m, idx) => ({
    groupId: group.id,
    userId: m.id,
    user: {
      id: m.id,
      fullName: m.fullName,
      email: m.email ?? "",
      avatarUrl: m.avatarUrl ?? null,
    },
    role:
      idx === 0 || (currentUserId && m.id === currentUserId)
        ? "ADMIN"
        : "MEMBER",
    status: "ACTIVE",
    sharePercentage: m.sharePercentage ?? 100,
    shareUnits: m.shareUnits ?? 1,
    joinedAt: group.createdAt,
    isCurrentUser: Boolean(currentUserId && m.id === currentUserId),
    isGuest: false,
    balanceCents: 0,
    paidThisPeriodCents: 0,
    shareThisPeriodCents: 0,
  }));

  return {
    ...group,
    autoSettleOnReset: true,
    allowAnyMemberAddExpense: shellGroup?.allowAnyMemberAddExpense ?? true,
    requireReceiptOver100: shellGroup?.requireReceiptOver100 ?? false,
    sendCycleCloseReminders: true,
    members,
    debts: [],
    cycleTurnoverCents: 0,
    totalSettledCents: 0,
    userNetLedgerCents: 0,
    isFullySettled: true,
  };
}

export function computeEqualSharePercentages(
  userIds: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  const uniqueUserIds = Array.from(new Set(userIds));
  if (uniqueUserIds.length === 0) return result;
  const baseBps = Math.floor(10_000 / uniqueUserIds.length);
  let remainder = 10_000 - baseBps * uniqueUserIds.length;
  for (const userId of uniqueUserIds) {
    const bps = baseBps + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    result.set(userId, Number((bps / 100).toFixed(2)));
  }
  return result;
}

export function validateCustomRatios(
  allocations: ReadonlyArray<{ userId: string; sharePercentage: number }>,
  activeMemberIds: readonly string[],
):
  | { ok: true; normalized: Map<string, number> }
  | { ok: false; message: string } {
  const activeSet = new Set(activeMemberIds);
  const seen = new Set<string>();
  const normalized = new Map<string, number>();
  let totalBps = 0;

  for (const item of allocations) {
    if (!activeSet.has(item.userId)) {
      return {
        ok: false,
        message: "Ratios can only be assigned to active group members.",
      };
    }
    if (seen.has(item.userId)) {
      return {
        ok: false,
        message: "Duplicate member allocation in split ratios.",
      };
    }
    seen.add(item.userId);
    if (
      typeof item.sharePercentage !== "number" ||
      !Number.isFinite(item.sharePercentage) ||
      item.sharePercentage < 0
    ) {
      return {
        ok: false,
        message: "Share percentages must be non-negative numbers.",
      };
    }
    const bps = Math.round(item.sharePercentage * 100);
    totalBps += bps;
    normalized.set(item.userId, Number((bps / 100).toFixed(2)));
  }

  if (seen.size !== activeSet.size) {
    return {
      ok: false,
      message: "Every active member must have an assigned split percentage.",
    };
  }

  if (totalBps !== 10_000) {
    return {
      ok: false,
      message: `Split percentages must sum to 100.00% (currently ${(totalBps / 100).toFixed(2)}%).`,
    };
  }

  return { ok: true, normalized };
}

export function validateShareUnits(
  allocations: ReadonlyArray<{ userId: string; shareUnits: number }>,
  activeMemberIds: readonly string[],
):
  | {
      ok: true;
      unitsByUser: Map<string, number>;
      percentagesByUser: Map<string, number>;
    }
  | { ok: false; message: string } {
  const activeSet = new Set(activeMemberIds);
  const seen = new Set<string>();
  const unitsByUser = new Map<string, number>();
  let totalUnits = 0;

  for (const item of allocations) {
    if (!activeSet.has(item.userId)) {
      return {
        ok: false,
        message: "Shares can only be assigned to active group members.",
      };
    }
    if (seen.has(item.userId)) {
      return {
        ok: false,
        message: "Duplicate member allocation in share units.",
      };
    }
    seen.add(item.userId);
    if (
      typeof item.shareUnits !== "number" ||
      !Number.isInteger(item.shareUnits) ||
      item.shareUnits < 1
    ) {
      return {
        ok: false,
        message: "Each active member must have at least 1 share unit.",
      };
    }
    unitsByUser.set(item.userId, item.shareUnits);
    totalUnits += item.shareUnits;
  }

  if (seen.size !== activeSet.size || totalUnits <= 0) {
    return {
      ok: false,
      message: "Every active member must have an assigned share unit count.",
    };
  }

  const uniqueActiveIds = Array.from(activeSet);
  const percentagesByUser = new Map<string, number>();
  let assignedBps = 0;
  for (let idx = 0; idx < uniqueActiveIds.length; idx += 1) {
    const uid = uniqueActiveIds[idx];
    const units = unitsByUser.get(uid) ?? 1;
    if (idx === uniqueActiveIds.length - 1) {
      percentagesByUser.set(
        uid,
        Number(((10_000 - assignedBps) / 100).toFixed(2)),
      );
    } else {
      const bps = Math.round((units / totalUnits) * 10_000);
      assignedBps += bps;
      percentagesByUser.set(uid, Number((bps / 100).toFixed(2)));
    }
  }

  return { ok: true, unitsByUser, percentagesByUser };
}

export function filterAuditLogEntries(
  entries: readonly GroupAuditLogResource[],
  filter: NonNullable<ListGroupAuditLogsRequest["filter"]>,
  searchQuery: string,
): GroupAuditLogResource[] {
  const q = searchQuery.trim().toLowerCase();
  return entries.filter((entry) => {
    const matchesFilter =
      filter === "ALL" ||
      (filter === "EXPENSES" &&
        (entry.eventType === "EXPENSE_ADDED" ||
          entry.eventType === "EXPENSE_REVISION")) ||
      (filter === "SETTLEMENTS" &&
        (entry.eventType === "SETTLEMENT_RECORDED" ||
          entry.eventType === "BILLING_CYCLE_CLOSED")) ||
      (filter === "RULES" &&
        entry.eventType !== "EXPENSE_ADDED" &&
        entry.eventType !== "EXPENSE_REVISION" &&
        entry.eventType !== "SETTLEMENT_RECORDED" &&
        entry.eventType !== "BILLING_CYCLE_CLOSED");

    if (!matchesFilter) return false;
    if (!q) return true;

    const haystack = [
      entry.summary,
      entry.actor?.fullName ?? "",
      entry.eventType,
      ...entry.details,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function buildAuditLogExportPayload(
  groupOrName: string | Pick<GroupResource, "id" | "name" | "baseCurrency">,
  entries: readonly GroupAuditLogResource[],
): string {
  const groupInfo =
    typeof groupOrName === "string"
      ? { name: groupOrName }
      : {
          id: groupOrName.id,
          name: groupOrName.name,
          baseCurrency: groupOrName.baseCurrency,
        };
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      group: groupInfo,
      entryCount: entries.length,
      entries,
    },
    null,
    2,
  );
}
