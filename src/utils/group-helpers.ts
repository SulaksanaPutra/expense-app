import { parseCycleParam } from "./cycles";
import type {
  AuditLogDisplayEventType,
  AuditLogUiFilter,
  GroupAuditCategory,
  GroupAuditLogResource,
  GroupResource,
} from "@/dto/groups";
import type { SplitBreakdownItem } from "@/dto/expenses";
import type {
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  MemberStatus,
  SplitMode,
} from "@/dto/groups";

import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
} from "./split-engine";

export function buildInviteJoinPath(slug: string, token: string): string {
  const safeSlug = encodeURIComponent(slug);
  const safeToken = encodeURIComponent(token);
  return `/join/${safeSlug}?token=${safeToken}`;
}

export function buildInviteJoinUrl(
  slug: string,
  token: string,
  origin?: string,
): string {
  const path = buildInviteJoinPath(slug, token);
  const resolvedOrigin = (
    origin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://ledgersplit.app"
  ).replace(/\/+$/, "");

  return `${resolvedOrigin}${path}`;
}

/**
 * Computes equal share percentages for N active members using integer basis points
 * (100.00% = 10,000 bps) so shares sum strictly to 100.00% with no floating-point drift.
 */
export function computeEqualSharePercentages(
  memberIds: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  const count = memberIds.length;
  if (count === 0) {
    return result;
  }

  const totalBps = 10_000;
  const baseBps = Math.floor(totalBps / count);
  const remainderBps = totalBps % count;

  memberIds.forEach((memberId, index) => {
    const memberBps = baseBps + (index < remainderBps ? 1 : 0);
    result.set(memberId, memberBps / 100);
  });

  return result;
}

export interface MemberRatioInput {
  userId: string;
  sharePercentage: number;
}

export type ValidateCustomRatiosResult =
  | { ok: true; normalized: Map<string, number> }
  | { ok: false; message: string };

/**
 * Validates that custom ratio allocations cover all active members,
 * stay within [0, 100] with at most 2 decimal places, and sum strictly to 100.00%.
 */
export function validateCustomRatios(
  allocations: readonly MemberRatioInput[],
  activeMemberIds: readonly string[],
): ValidateCustomRatiosResult {
  if (activeMemberIds.length === 0) {
    return { ok: false, message: "Group has no active members to allocate." };
  }

  const activeSet = new Set(activeMemberIds);
  const byUser = new Map<string, number>();
  let totalBps = 0;

  for (const entry of allocations) {
    if (!entry || typeof entry.userId !== "string") {
      return { ok: false, message: "Invalid member allocation entry." };
    }
    if (!activeSet.has(entry.userId)) {
      return {
        ok: false,
        message: "Allocations may only include active group members.",
      };
    }
    if (byUser.has(entry.userId)) {
      return {
        ok: false,
        message: "Duplicate member allocation provided.",
      };
    }

    const rawPct = entry.sharePercentage;
    if (typeof rawPct !== "number" || !Number.isFinite(rawPct)) {
      return {
        ok: false,
        message: "Each member share percentage must be a valid number.",
      };
    }
    if (rawPct < 0 || rawPct > 100) {
      return {
        ok: false,
        message: "Share percentages must be between 0% and 100%.",
      };
    }

    const scaled = rawPct * 100;
    const bps = Math.round(scaled);
    if (Math.abs(scaled - bps) > 1e-6) {
      return {
        ok: false,
        message: "Share percentages support up to 2 decimal places.",
      };
    }

    byUser.set(entry.userId, bps / 100);
    totalBps += bps;
  }

  for (const activeId of activeMemberIds) {
    if (!byUser.has(activeId)) {
      return {
        ok: false,
        message: "Every active group member must have an assigned share percentage.",
      };
    }
  }

  if (totalBps !== 10_000) {
    const currentTotal = (totalBps / 100).toFixed(2);
    return {
      ok: false,
      message: `Active member shares must sum to 100.00% (currently ${currentTotal}%).`,
    };
  }

  return { ok: true, normalized: byUser };
}

/**
 * Computes a deterministic integer-cents SplitBreakdownItem[] for a future expense
 * from the group's current defaultSplitMode and active member ratios.
 * Enforces Zero Penny-Bleed Conservation Law: SUM(share_cents) == amountCents.
 */
export function buildDefaultSplitBreakdownFromGroup(params: {
  amountCents: number;
  paidBy: string;
  defaultSplitMode: SplitMode;
  activeMembers: ReadonlyArray<{
    userId: string;
    sharePercentage: number;
    shareUnits?: number;
  }>;
}): SplitBreakdownItem[] {
  const { amountCents, paidBy, defaultSplitMode, activeMembers } = params;
  const safeAmount = Math.trunc(amountCents);
  const count = activeMembers.length;
  if (count === 0) return [];

  if (defaultSplitMode === "EQUAL") {
    return computeEqualSplit({
      amountCents: safeAmount,
      paidBy,
      participantIds: activeMembers.map((m) => m.userId),
    });
  }

  if (defaultSplitMode === "SHARES") {
    const sharesResult = computeSharesSplit({
      amountCents: safeAmount,
      paidBy,
      participants: activeMembers.map((m) => ({
        userId: m.userId,
        shares:
          typeof m.shareUnits === "number" && Number.isFinite(m.shareUnits)
            ? m.shareUnits
            : 1,
      })),
    });
    if (sharesResult.ok) {
      return sharesResult.breakdown;
    }
  }

  const pctResult = computePercentageSplit({
    amountCents: safeAmount,
    paidBy,
    participants: activeMembers.map((m) => ({
      userId: m.userId,
      percentage: m.sharePercentage,
    })),
  });
  if (pctResult.ok) {
    return pctResult.breakdown;
  }

  return computeEqualSplit({
    amountCents: safeAmount,
    paidBy,
    participantIds: activeMembers.map((m) => m.userId),
  });
}

export interface GroupMemberSplitCandidate {
  userId: string;
  status: MemberStatus;
  sharePercentage: number;
  shareUnits?: number;
}

/**
 * Filters out FORMER_MEMBER accounts so they are strictly excluded from all
 * future default expense splits and recurring rule participant defaults.
 */
export function filterEligibleSplitMembers<
  T extends { status: MemberStatus },
>(members: readonly T[]): T[] {
  return members.filter((member) => member.status === "ACTIVE");
}

/**
 * Computes default expense/recurring split breakdown from full group membership,
 * guaranteeing FORMER_MEMBER entries are excluded while preserving Zero Penny-Bleed.
 */
export function buildDefaultSplitExcludingFormerMembers(params: {
  amountCents: number;
  paidBy: string;
  defaultSplitMode: SplitMode;
  members: readonly GroupMemberSplitCandidate[];
}): SplitBreakdownItem[] {
  const activeMembers = filterEligibleSplitMembers(params.members);
  return buildDefaultSplitBreakdownFromGroup({
    amountCents: params.amountCents,
    paidBy: params.paidBy,
    defaultSplitMode: params.defaultSplitMode,
    activeMembers,
  });
}

export interface MemberShareUnitsInput {
  userId: string;
  shareUnits: number;
}

export type ValidateShareUnitsResult =
  | {
      ok: true;
      unitsByUser: Map<string, number>;
      percentagesByUser: Map<string, number>;
    }
  | { ok: false; message: string };

/**
 * Validates proportional share units across all active members (non-negative,
 * positive total) and computes normalized share percentages summing strictly
 * to 100.00% using integer basis points.
 */
export function validateShareUnits(
  allocations: readonly MemberShareUnitsInput[],
  activeMemberIds: readonly string[],
): ValidateShareUnitsResult {
  if (activeMemberIds.length === 0) {
    return { ok: false, message: "Group has no active members to allocate." };
  }

  const activeSet = new Set(activeMemberIds);
  const unitsByUser = new Map<string, number>();

  for (const entry of allocations) {
    if (!entry || typeof entry.userId !== "string") {
      return { ok: false, message: "Invalid member share allocation entry." };
    }
    if (!activeSet.has(entry.userId)) {
      return {
        ok: false,
        message: "Allocations may only include active group members.",
      };
    }
    if (unitsByUser.has(entry.userId)) {
      return {
        ok: false,
        message: "Duplicate member share allocation provided.",
      };
    }

    const rawUnits = entry.shareUnits;
    if (typeof rawUnits !== "number" || !Number.isFinite(rawUnits)) {
      return {
        ok: false,
        message: "Each member share weight must be a valid number.",
      };
    }
    if (rawUnits < 0) {
      return {
        ok: false,
        message: "Share weights must be zero or greater.",
      };
    }
    unitsByUser.set(entry.userId, Math.round(rawUnits * 10000) / 10000);
  }

  for (const activeId of activeMemberIds) {
    if (!unitsByUser.has(activeId)) {
      return {
        ok: false,
        message: "Every active group member must have an assigned share weight.",
      };
    }
  }

  let totalUnits = 0;
  for (const activeId of activeMemberIds) {
    totalUnits += unitsByUser.get(activeId) ?? 0;
  }

  if (totalUnits <= 0) {
    return {
      ok: false,
      message: "Total share weights must be greater than zero.",
    };
  }

  const totalBps = 10_000;
  const percentagesByUser = new Map<string, number>();
  let assignedBps = 0;

  activeMemberIds.forEach((memberId) => {
    const units = unitsByUser.get(memberId) ?? 0;
    const bps = Math.floor((totalBps * units) / totalUnits);
    percentagesByUser.set(memberId, bps);
    assignedBps += bps;
  });

  let remainder = totalBps - assignedBps;
  for (const memberId of activeMemberIds) {
    if (remainder <= 0) break;
    if ((unitsByUser.get(memberId) ?? 0) > 0) {
      percentagesByUser.set(
        memberId,
        (percentagesByUser.get(memberId) ?? 0) + 1,
      );
      remainder -= 1;
    }
  }

  for (const memberId of activeMemberIds) {
    percentagesByUser.set(
      memberId,
      (percentagesByUser.get(memberId) ?? 0) / 100,
    );
  }

  return { ok: true, unitsByUser, percentagesByUser };
}


const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split("-").map((part) => Number.parseInt(part, 10));
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function getBillingCycleWindow(
  cycleSlug: string,
  anchorDay = 1,
): { startMs: number; endMs: number } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);

  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endMs = Date.UTC(year, monthIdx + 1, clampedAnchor, 0, 0, 0, 0);
  return { startMs, endMs };
}

export interface LedgerExpenseInput {
  group_id: string;
  paid_by: string;
  amount_cents: number;
  expense_date: string;
  split_breakdown: SplitBreakdownItem[];
  deleted_at: string | null;
}

export interface LedgerSettlementInput {
  group_id: string;
  payer_id: string;
  recipient_id: string;
  amount_cents: number;
  status?: "PENDING_CONFIRMATION" | "CONFIRMED" | string | null;
}

export function computeGroupLedgerMetrics(params: {
  expenses: LedgerExpenseInput[];
  settlements: LedgerSettlementInput[];
  memberIds: string[];
  currentUserId: string;
  cycleSlug: string;
  anchorDay: number;
}): {
  cycleTurnoverCents: number;
  cycleTransactionCount: number;
  totalSettledCents: number;
  paidThisPeriodByUser: Map<string, number>;
  shareThisPeriodByUser: Map<string, number>;
  netBalanceByUser: Map<string, number>;
  userNetLedgerCents: number;
  isFullySettled: boolean;
} {
  const {
    expenses,
    settlements,
    memberIds,
    currentUserId,
    cycleSlug,
    anchorDay,
  } = params;

  const { startMs, endMs } = getBillingCycleWindow(cycleSlug, anchorDay);
  const paidThisPeriodByUser = new Map<string, number>();
  const shareThisPeriodByUser = new Map<string, number>();
  const netBalanceByUser = new Map<string, number>();

  for (const id of memberIds) {
    paidThisPeriodByUser.set(id, 0);
    shareThisPeriodByUser.set(id, 0);
    netBalanceByUser.set(id, 0);
  }

  let cycleTurnoverCents = 0;
  let cycleTransactionCount = 0;
  let totalSettledCents = 0;

  for (const expense of expenses) {
    if (expense.deleted_at) continue;

    const amountCents = Math.trunc(expense.amount_cents);
    const expenseMs = Date.parse(expense.expense_date);
    const inCycle =
      Number.isFinite(expenseMs) && expenseMs >= startMs && expenseMs < endMs;

    if (inCycle) {
      cycleTurnoverCents += amountCents;
      cycleTransactionCount += 1;
      paidThisPeriodByUser.set(
        expense.paid_by,
        (paidThisPeriodByUser.get(expense.paid_by) ?? 0) + amountCents,
      );
    }

    netBalanceByUser.set(
      expense.paid_by,
      (netBalanceByUser.get(expense.paid_by) ?? 0) + amountCents,
    );

    const breakdown = Array.isArray(expense.split_breakdown)
      ? expense.split_breakdown
      : [];
    for (const part of breakdown) {
      if (!part || typeof part.user_id !== "string") continue;
      const shareCents = Math.trunc(part.share_cents ?? 0);
      if (inCycle) {
        shareThisPeriodByUser.set(
          part.user_id,
          (shareThisPeriodByUser.get(part.user_id) ?? 0) + shareCents,
        );
      }
      netBalanceByUser.set(
        part.user_id,
        (netBalanceByUser.get(part.user_id) ?? 0) - shareCents,
      );
    }
  }

  for (const settlement of settlements) {
    if (settlement.status === "PENDING_CONFIRMATION") continue;
    const amountCents = Math.trunc(settlement.amount_cents);
    totalSettledCents += amountCents;
    netBalanceByUser.set(
      settlement.payer_id,
      (netBalanceByUser.get(settlement.payer_id) ?? 0) + amountCents,
    );
    netBalanceByUser.set(
      settlement.recipient_id,
      (netBalanceByUser.get(settlement.recipient_id) ?? 0) - amountCents,
    );
  }

  const userNetLedgerCents = netBalanceByUser.get(currentUserId) ?? 0;
  const isFullySettled = Array.from(netBalanceByUser.values()).every(
    (bal) => bal === 0,
  );

  return {
    cycleTurnoverCents,
    cycleTransactionCount,
    totalSettledCents,
    paidThisPeriodByUser,
    shareThisPeriodByUser,
    netBalanceByUser,
    userNetLedgerCents,
    isFullySettled,
  };
}


// ---------------------------------------------------------------------------
// Group Category & Shell Summary Helpers
// ---------------------------------------------------------------------------

export const VALID_GROUP_TYPES: readonly GroupType[] = [
  "RESIDENTIAL",
  "TRIP",
  "RECURRING",
];

export const VALID_GROUP_CATEGORIES: readonly GroupCategory[] = [
  "HOME",
  "TRIP",
  "DINING",
  "UTILITIES",
  "OTHER",
];

export const VALID_DEFAULT_SPLIT_MODES: readonly SplitMode[] = [
  "EQUAL",
  "PERCENTAGE",
  "SHARES",
  "CUSTOM",
  "CUSTOM_RATIOS",
];

export function categoryToGroupType(category: GroupCategory): GroupType {
  switch (category) {
    case "HOME":
      return "RESIDENTIAL";
    case "TRIP":
      return "TRIP";
    case "DINING":
    case "UTILITIES":
    case "OTHER":
      return "RECURRING";
  }
}

export function groupTypeToCategory(groupType: GroupType): GroupCategory {
  switch (groupType) {
    case "RESIDENTIAL":
      return "HOME";
    case "TRIP":
      return "TRIP";
    case "RECURRING":
      return "UTILITIES";
  }
}

export function resolveGroupCategory(group: {
  category?: GroupCategory | null;
  groupType?: GroupType | null;
}): GroupCategory {
  if (
    group.category &&
    VALID_GROUP_CATEGORIES.includes(group.category)
  ) {
    return group.category;
  }
  if (group.groupType && VALID_GROUP_TYPES.includes(group.groupType)) {
    return groupTypeToCategory(group.groupType);
  }
  return "OTHER";
}

export interface GroupShellMemberSummary {
  id: string;
  name: string;
  src?: string | null;
  initials?: string;
  sharePercentage?: number;
  shareUnits?: number;
}

export interface GroupShellSummary {
  id: string;
  name: string;
  slug?: string;
  status: GroupStatus;
  groupType: GroupType;
  category?: GroupCategory;
  baseCurrency: string;
  defaultSplitMode?: SplitMode;
  simplifyDebts?: boolean;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  currentUserRole?: MemberRole | null;
  currentUserStatus?: MemberStatus | null;
  activeSplitCount: number;
  members: GroupShellMemberSummary[];
}

export function toShellGroupSummary(group: GroupResource): GroupShellSummary {
  return {
    id: group.id,
    name: group.name,
    slug: group.slug,
    status: group.status,
    groupType: group.groupType,
    category: resolveGroupCategory(group),
    baseCurrency: group.baseCurrency,
    defaultSplitMode: group.defaultSplitMode,
    activeSplitCount: group.cycleTransactionCount,
    members: group.members
      .filter((m) => m.status === "ACTIVE")
      .map((m) => ({
        id: m.userId,
        name: m.name,
        sharePercentage: m.sharePercentage,
      })),
  };
}

// ---------------------------------------------------------------------------
// Reminder Cooldown Helpers
// ---------------------------------------------------------------------------

export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function getReminderCooldownKey(groupId: string, debtorId: string): string {
  return `${groupId}::${debtorId}`;
}

export function formatCooldownLabel(remainingHours: number): string {
  const safeHours = Math.max(1, Math.trunc(remainingHours));
  return `Reminded today (${safeHours}h remaining)`;
}

// ---------------------------------------------------------------------------
// Audit Log Filter & Export Helpers
// ---------------------------------------------------------------------------

const RATIO_EVENT_TYPES = new Set<AuditLogDisplayEventType>([
  "RATIOS_UPDATED",
  "SPLIT_MODE_CHANGED",
  "NEEDS_RATIO_UPDATE_FLAGGED",
  "NEEDS_RATIO_UPDATE_CLEARED",
]);

const LEDGER_EVENT_TYPES = new Set<AuditLogDisplayEventType>([
  "EXPENSE_ADDED",
  "EXPENSE_REVISION",
  "SETTLEMENT_RECORDED",
]);

export function classifyAuditCategory(
  eventType: AuditLogDisplayEventType,
): GroupAuditCategory {
  if (RATIO_EVENT_TYPES.has(eventType)) return "RATIOS";
  if (LEDGER_EVENT_TYPES.has(eventType)) return "LEDGER";
  return "GOVERNANCE";
}

export function matchesAuditLogFilter(
  entry: GroupAuditLogResource,
  filter: AuditLogUiFilter,
): boolean {
  if (filter === "ALL") return true;
  if (filter === "EXPENSES") {
    return (
      entry.eventType === "EXPENSE_ADDED" ||
      entry.eventType === "EXPENSE_REVISION"
    );
  }
  if (filter === "SETTLEMENTS") {
    return entry.eventType === "SETTLEMENT_RECORDED";
  }
  if (filter === "RULES") {
    return entry.category === "RATIOS" || entry.category === "GOVERNANCE";
  }
  return true;
}

export function filterAuditLogEntries(
  entries: readonly GroupAuditLogResource[],
  filter: AuditLogUiFilter,
  searchQuery = "",
): GroupAuditLogResource[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  return entries.filter((entry) => {
    if (!matchesAuditLogFilter(entry, filter)) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      entry.summary,
      entry.actorName,
      entry.eventType,
      ...entry.details,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function buildAuditLogExportPayload(
  groupName: string,
  entries: readonly GroupAuditLogResource[],
): string {
  return JSON.stringify(
    {
      groupName,
      exportedAt: new Date().toISOString(),
      totalEvents: entries.length,
      events: entries,
    },
    null,
    2,
  );
}
