import type { ActionResult, ApiResponse } from "@/dto/common";
import type { GroupMemberResource } from "@/dto/group-members";
import type {
  ArchiveGroupRequest,
  ArchiveGroupResponse,
  CreateGroupRequest,
  CreateGroupResponse,
  DeleteGroupRequest,
  GroupResource,
  ListGroupsRequest,
  ListGroupsResponse,
  RestoreGroupRequest,
  RestoreGroupResponse,
  UpdateGroupRatiosRequest,
  UpdateGroupRatiosResponse,
  UpdateGroupRequest,
  UpdateGroupResponse,
} from "@/dto/groups";
import type { ReminderCooldownResource } from "@/dto/reminders";
import {
  appendGroupAuditLog,
  listGroupAuditLogs,
} from "@/services/audit-logs.service";
import { listBillingCycles } from "@/services/billing-cycles.service";
import {
  computeGroupLedgerMetrics,
  getBillingCycleDateRange,
  simplifyBipartiteGroupDebts,
} from "@/services/engines/expense-ledger";
import { listExpenses } from "@/services/expenses.service";
import { listGroupMembers } from "@/services/group-members.service";
import {
  archiveGroup,
  createGroup,
  deleteGroup,
  listGroups,
  restoreGroup,
  updateGroup,
  updateGroupRatios,
} from "@/services/groups.service";
import {
  computeReminderCooldownWindow,
  listReminders,
} from "@/services/reminders.service";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
} from "@/services/session.service";
import { listSettlements } from "@/services/settlements.service";
import type { Group, GroupMember } from "@/types";
import { parseCycleParam } from "@/utils/cycles";
import { mapAuditLogToResource } from "./audit-logs.controller";

function mapMemberRowToResource(
  member: GroupMember,
  currentUserId: string | null,
  netBalanceByUser: Map<string, number>,
): GroupMemberResource {
  const isCurrentUser = Boolean(currentUserId && member.user_id === currentUserId);
  return {
    userId: member.user_id,
    name: isCurrentUser ? "You" : `Member ${member.user_id.slice(0, 6)}`,
    email: "",
    role: member.role,
    status: member.status,
    sharePercentage: Number(member.share_percentage ?? 0),
    shareUnits: Number(member.share_units ?? 1),
    paidThisPeriodCents: 0,
    shareThisPeriodCents: 0,
    netBalanceCents: netBalanceByUser.get(member.user_id) ?? 0,
    isCurrentUser,
  };
}

function mapBaseGroupToResource(
  group: Group,
  currentUserRole: GroupMember["role"] | null,
): GroupResource {
  return {
    id: group.id,
    name: group.name,
    slug: group.slug,
    groupType: group.group_type,
    category: group.category,
    status: group.status,
    baseCurrency: group.base_currency,
    defaultSplitMode: group.default_split_mode,
    operationalBudgetCents: group.operational_budget_cents,
    billingCycleAnchorDay: group.billing_cycle_anchor_day,
    cycleResetDay: group.cycle_reset_day,
    autoSettleOnReset: group.auto_settle_on_reset,
    allowAnyMemberAddExpense: group.allow_any_member_add_expense,
    requireReceiptOver100: group.require_receipt_over_100,
    sendCycleCloseReminders: group.send_cycle_close_reminders,
    tripAutoArchiveEnabled: group.trip_auto_archive_enabled,
    tripAutoArchiveDays: group.trip_auto_archive_days,
    residentialLeasePromptEnabled: group.residential_lease_prompt_enabled,
    zeroBalanceSince: group.zero_balance_since,
    leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
    shouldPromptLeaseArchive: false,
    archivedAt: group.archived_at,
    inviteToken: group.invite_token ?? null,
    inviteTokenVersion: group.invite_token_version,
    cycleTurnoverCents: 0,
    totalSettledCents: 0,
    cycleTransactionCount: 0,
    userNetLedgerCents: 0,
    isFullySettled: true,
    isCurrentCycleClosed: false,
    members: [],
    currentUserRole,
  };
}

async function enrichGroupResource(
  group: Group,
  cycleSlug: string,
  currentUserId: string | null,
  memberships: GroupMember[],
): Promise<GroupResource> {
  const selfMembership = memberships.find((m) => m.group_id === group.id);
  const base = mapBaseGroupToResource(group, selfMembership?.role ?? null);

  const [membersRes, expensesRes, settlementsRes, cyclesRes, auditRes] =
    await Promise.all([
      listGroupMembers(group.id).catch(() => null),
      listExpenses({ groupId: group.id, cycleSlug, pageSize: 100 }).catch(
        () => null,
      ),
      listSettlements({ groupId: group.id, cycleSlug }).catch(() => null),
      listBillingCycles({ groupId: group.id }).catch(() => null),
      listGroupAuditLogs({ groupId: group.id }).catch(() => null),
    ]);

  const memberRows = membersRes?.ok ? membersRes.data.members : [];
  const expenses = expensesRes?.ok ? expensesRes.data.expenses : [];
  const settlements = settlementsRes?.ok ? settlementsRes.data.settlements : [];
  const cycles = cyclesRes?.ok ? cyclesRes.data.billingCycles : [];
  const auditEntries = auditRes?.ok ? auditRes.data.entries : [];

  const anchorDay = group.billing_cycle_anchor_day ?? 1;
  const { periodStart, periodEnd } = getBillingCycleDateRange(
    cycleSlug,
    anchorDay,
  );
  const isCurrentCycleClosed = cycles.some(
    (c) =>
      c.status === "CLOSED" &&
      c.period_start === periodStart &&
      c.period_end === periodEnd,
  );

  const metrics = computeGroupLedgerMetrics({
    expenses,
    settlements,
    memberIds: memberRows.map((m) => m.user_id),
    currentUserId: currentUserId ?? "",
    cycleSlug,
    anchorDay,
  });

  const members = memberRows.map((m) =>
    mapMemberRowToResource(m, currentUserId, metrics.netBalanceByUser),
  );

  const simplified = simplifyBipartiteGroupDebts({
    group: {
      id: group.id,
      name: group.name,
      base_currency: group.base_currency,
      members: members.map((m) => ({
        userId: m.userId,
        name: m.name,
      })),
    },
    netByUser: metrics.netBalanceByUser,
  });

  const isFullySettled = Array.from(metrics.netBalanceByUser.values()).every(
    (v) => Math.trunc(v) === 0,
  );

  const shouldPromptLeaseArchive =
    group.group_type === "RESIDENTIAL" &&
    group.status !== "ARCHIVED" &&
    group.residential_lease_prompt_enabled &&
    isFullySettled &&
    Boolean(group.zero_balance_since) &&
    (!group.lease_prompt_snoozed_until ||
      Date.parse(group.lease_prompt_snoozed_until) <= Date.now());

  return {
    ...base,
    shouldPromptLeaseArchive,
    cycleTurnoverCents: metrics.cycleTurnoverCents,
    totalSettledCents: metrics.totalSettledCents,
    cycleTransactionCount: metrics.cycleTransactionCount,
    userNetLedgerCents: metrics.userNetLedgerCents,
    isFullySettled,
    isCurrentCycleClosed,
    lockStatus: {
      cycleSlug,
      isCurrentCycleClosed,
      autoSettleOnReset: group.auto_settle_on_reset,
      cycleResetDay: group.cycle_reset_day,
    },
    peerBalances: members.map((m) => ({
      userId: m.userId,
      name: m.name,
      netBalanceCents: m.netBalanceCents,
      paidThisPeriodCents: m.paidThisPeriodCents,
      shareThisPeriodCents: m.shareThisPeriodCents ?? 0,
    })),
    simplifiedDebts: simplified.map((edge) => ({
      payerId: edge.payerId,
      payerName: edge.payerName,
      recipientId: edge.recipientId,
      recipientName: edge.recipientName,
      amountCents: edge.amountCents,
      currency: edge.currency,
    })),
    members,
    auditLogs: auditEntries.map((entry) => mapAuditLogToResource(entry)),
  };
}

export async function listGroupsController(
  request: ListGroupsRequest = {},
): Promise<ActionResult<ListGroupsResponse>> {
  const cycleSlug = parseCycleParam(request.cycleSlug);
  const [groupsRes, remindersRes, currentUserId, memberships] =
    await Promise.all([
      listGroups({ cycleSlug, includeArchived: true }),
      listReminders().catch(() => null),
      getAuthenticatedUserId(),
      getAuthenticatedMemberships(),
    ]);

  if (!groupsRes.ok) {
    return groupsRes;
  }

  const enriched = await Promise.all(
    groupsRes.data.groups.map((g) =>
      enrichGroupResource(g, cycleSlug, currentUserId, memberships),
    ),
  );

  const activeGroups = enriched.filter((g) => g.status !== "ARCHIVED");
  const archivedGroups = enriched.filter((g) => g.status === "ARCHIVED");

  const reminderCooldowns: ReminderCooldownResource[] = [];
  if (remindersRes?.ok) {
    for (const log of remindersRes.data.logs) {
      const window = computeReminderCooldownWindow(log.sent_at);
      if (window) {
        reminderCooldowns.push({
          groupId: log.group_id,
          debtorId: log.debtor_id,
          creditorId: log.creditor_id,
          channel: log.channel,
          sentAt: window.sentAt,
          nextAllowedAt: window.nextAllowedAt,
          remainingMs: window.remainingMs,
          remainingHours: window.remainingHours,
        });
      }
    }
  }

  return {
    ok: true,
    data: {
      data: request.includeArchived ? activeGroups : activeGroups,
      meta: {
        archivedGroups,
        cycleSlug,
        reminderCooldowns,
      },
    },
  };
}

export async function getGroupController(
  groupId: string,
  cycleSlug?: string,
): Promise<ActionResult<ApiResponse<GroupResource>>> {
  const listRes = await listGroupsController({
    cycleSlug,
    includeArchived: true,
  });
  if (!listRes.ok) {
    return listRes;
  }

  const allGroups = [
    ...listRes.data.data,
    ...(listRes.data.meta?.archivedGroups ?? []),
  ];
  const matched = allGroups.find((g) => g.id === groupId);
  if (!matched) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  return {
    ok: true,
    data: {
      data: matched,
    },
  };
}

export async function createGroupController(
  request: CreateGroupRequest,
): Promise<ActionResult<CreateGroupResponse>> {
  const result = await createGroup(request);
  if (!result.ok) {
    return result;
  }

  await appendGroupAuditLog({
    groupId: result.data.group.id,
    eventType: "GROUP_CREATED",
    summary: `Created group ${result.data.group.name}`,
    metadata: {
      baseCurrency: result.data.group.base_currency,
      defaultSplitMode: result.data.group.default_split_mode,
    },
  }).catch(() => {});

  const [currentUserId, memberships] = await Promise.all([
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);
  const resource = await enrichGroupResource(
    result.data.group,
    parseCycleParam(undefined),
    currentUserId,
    memberships,
  );

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function updateGroupController(
  request: UpdateGroupRequest,
): Promise<ActionResult<UpdateGroupResponse>> {
  const result = await updateGroup(request);
  if (!result.ok) {
    return result;
  }

  await appendGroupAuditLog({
    groupId: result.data.group.id,
    eventType:
      request.defaultSplitMode !== undefined
        ? "SPLIT_MODE_CHANGED"
        : "ARCHIVE_RULES_UPDATED",
    summary: `Updated group settings for ${result.data.group.name}`,
  }).catch(() => {});

  const [currentUserId, memberships] = await Promise.all([
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);
  const resource = await enrichGroupResource(
    result.data.group,
    parseCycleParam(undefined),
    currentUserId,
    memberships,
  );

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function updateGroupRatiosController(
  request: UpdateGroupRatiosRequest,
): Promise<ActionResult<UpdateGroupRatiosResponse>> {
  const result = await updateGroupRatios(request);
  if (!result.ok) {
    return result;
  }

  const auditRes = await appendGroupAuditLog({
    groupId: result.data.group.id,
    eventType: "RATIOS_UPDATED",
    summary: `Updated split mode to ${request.defaultSplitMode}`,
    metadata: {
      defaultSplitMode: request.defaultSplitMode,
      allocationsCount: request.allocations.length,
    },
  }).catch(() => null);

  const [currentUserId, memberships] = await Promise.all([
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);
  const resource = await enrichGroupResource(
    result.data.group,
    parseCycleParam(undefined),
    currentUserId,
    memberships,
  );

  return {
    ok: true,
    data: {
      data: {
        group: resource,
        ...(auditRes?.ok
          ? { auditEntry: mapAuditLogToResource(auditRes.data) }
          : {}),
      },
    },
  };
}

export async function archiveGroupController(
  request: ArchiveGroupRequest,
): Promise<ActionResult<ArchiveGroupResponse>> {
  const result = await archiveGroup(request);
  if (!result.ok) {
    return result;
  }

  const eventType =
    result.data.status === "ARCHIVED"
      ? "GROUP_ARCHIVED"
      : "ARCHIVE_RULES_UPDATED";
  const summary =
    result.data.status === "ARCHIVED"
      ? "Archived split group"
      : "Updated archive lifecycle rules";

  const auditRes = await appendGroupAuditLog({
    groupId: result.data.groupId,
    eventType,
    summary,
  }).catch(() => null);

  return {
    ok: true,
    data: {
      data: {
        ...result.data,
        ...(auditRes?.ok
          ? { auditEntry: mapAuditLogToResource(auditRes.data) }
          : {}),
      },
    },
  };
}

export async function restoreGroupController(
  request: RestoreGroupRequest,
): Promise<ActionResult<RestoreGroupResponse>> {
  const result = await restoreGroup(request);
  if (!result.ok) {
    return result;
  }

  const auditRes = await appendGroupAuditLog({
    groupId: result.data.groupId,
    eventType: "GROUP_UNARCHIVED",
    summary: "Restored archived split group",
  }).catch(() => null);

  return {
    ok: true,
    data: {
      data: {
        ...result.data,
        ...(auditRes?.ok
          ? { auditEntry: mapAuditLogToResource(auditRes.data) }
          : {}),
      },
    },
  };
}

export async function deleteGroupController(
  request: DeleteGroupRequest,
): Promise<ActionResult<ApiResponse<{ groupId: string }>>> {
  const result = await deleteGroup(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        groupId: result.data.groupId,
      },
    },
  };
}
