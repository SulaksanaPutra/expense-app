import { z } from "zod";
import { AuditLogResource, type GroupAuditLogResource } from "@/dto/audit-logs";
import type { ApiResponse } from "@/dto/common";
import { GroupMemberResource } from "@/dto/group-members";
import {
  ArchiveGroupResource,
  GroupCycleLockStatusResource,
  GroupPeerBalanceResource,
  GroupResource,
  GroupSimplifiedDebtResource,
  UpdateGroupRatiosResource,
  type ArchiveGroupResponse,
  type CreateGroupResponse,
  type ListGroupsResponse,
  type RestoreGroupResponse,
  type UpdateGroupRatiosResponse,
  type UpdateGroupResponse,
} from "@/dto/groups";
import { ReminderCooldownResource } from "@/dto/reminders";
import { NotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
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
import type { Group, GroupAuditEventType, GroupAuditLog, GroupMember } from "@/types";
import { parseCycleParam } from "@/utils/cycles";

function resolveAuditCategory(
  eventType: GroupAuditEventType,
): GroupAuditLogResource["category"] {
  if (eventType === "BILLING_CYCLE_CLOSED") {
    return "LEDGER";
  }
  if (
    eventType === "RATIOS_UPDATED" ||
    eventType === "SPLIT_MODE_CHANGED" ||
    eventType === "NEEDS_RATIO_UPDATE_FLAGGED" ||
    eventType === "NEEDS_RATIO_UPDATE_CLEARED"
  ) {
    return "RATIOS";
  }
  return "GOVERNANCE";
}

function buildAuditEntryResource(entry: GroupAuditLog): GroupAuditLogResource {
  const metadata =
    entry.metadata &&
    typeof entry.metadata === "object" &&
    !Array.isArray(entry.metadata)
      ? (entry.metadata as Record<string, unknown>)
      : undefined;

  const details = Array.isArray(metadata?.details)
    ? metadata.details.map((item) => String(item))
    : [];

  return {
    ...AuditLogResource.from({
      ...entry,
      category: resolveAuditCategory(entry.event_type),
      actorName: "Member",
      details,
    }),
    ...(metadata ? { metadata } : {}),
  };
}

async function enrichGroupResource(
  group: Group,
  cycleSlug: string,
  currentUserId: string | null,
  memberships: GroupMember[],
): Promise<GroupResource> {
  const selfMembership = memberships.find((m) => m.group_id === group.id);

  const [membersOut, expensesOut, settlementsOut, cyclesOut, auditOut] =
    await Promise.all([
      listGroupMembers(group.id).catch(() => null),
      listExpenses({ groupId: group.id, cycleSlug, pageSize: 100 }).catch(
        () => null,
      ),
      listSettlements({ groupId: group.id, cycleSlug }).catch(() => null),
      listBillingCycles({ groupId: group.id }).catch(() => null),
      listGroupAuditLogs({ groupId: group.id }).catch(() => null),
    ]);

  const memberRows = membersOut?.members ?? [];
  const expenses = expensesOut?.expenses ?? [];
  const settlements = settlementsOut?.settlements ?? [];
  const cycles = cyclesOut?.billingCycles ?? [];
  const auditEntries = auditOut?.entries ?? [];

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

  const members: GroupMemberResource[] = memberRows.map((m) => {
    const isCurrentUser = Boolean(currentUserId && m.user_id === currentUserId);
    return {
      ...GroupMemberResource.from({
        group_id: m.group_id,
        user_id: m.user_id,
        role: m.role,
        status: m.status,
        share_percentage: Number(m.share_percentage ?? 0),
        share_units: Number(m.share_units ?? 1),
        joined_at: m.joined_at,
        name: isCurrentUser ? "You" : `Member ${m.user_id.slice(0, 6)}`,
        email: "",
        paidThisPeriodCents: 0,
        netBalanceCents: metrics.netBalanceByUser.get(m.user_id) ?? 0,
        isCurrentUser,
      }),
      shareThisPeriodCents: 0,
    };
  });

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

  const base = GroupResource.from({
    ...group,
    category: group.category ?? "OTHER",
    operational_budget_cents: group.operational_budget_cents ?? null,
    billing_cycle_anchor_day: group.billing_cycle_anchor_day ?? 1,
    cycle_reset_day: group.cycle_reset_day ?? 1,
    auto_settle_on_reset: group.auto_settle_on_reset ?? true,
    allow_any_member_add_expense: group.allow_any_member_add_expense ?? true,
    require_receipt_over_100: group.require_receipt_over_100 ?? false,
    send_cycle_close_reminders: group.send_cycle_close_reminders ?? true,
    trip_auto_archive_enabled: group.trip_auto_archive_enabled ?? false,
    trip_auto_archive_days: group.trip_auto_archive_days ?? 14,
    residential_lease_prompt_enabled:
      group.residential_lease_prompt_enabled ?? false,
    zero_balance_since: group.zero_balance_since ?? null,
    lease_prompt_snoozed_until: group.lease_prompt_snoozed_until ?? null,
    archived_at: group.archived_at ?? null,
    invite_token: group.invite_token ?? "",
    invite_token_version: group.invite_token_version ?? 1,
    cycleTurnoverCents: metrics.cycleTurnoverCents,
    cycleTransactionCount: metrics.cycleTransactionCount,
    userNetLedgerCents: metrics.userNetLedgerCents,
    isFullySettled,
    members,
    currentUserRole: selfMembership?.role ?? null,
  });

  return {
    ...base,
    shouldPromptLeaseArchive,
    totalSettledCents: metrics.totalSettledCents,
    isCurrentCycleClosed,
    lockStatus: GroupCycleLockStatusResource.from({
      cycleSlug,
      isCurrentCycleClosed,
      autoSettleOnReset: group.auto_settle_on_reset ?? true,
      cycleResetDay: group.cycle_reset_day ?? 1,
    }),
    peerBalances: GroupPeerBalanceResource.fromMany(
      members.map((m) => ({
        userId: m.userId,
        name: m.name,
        netBalanceCents: m.netBalanceCents,
        paidThisPeriodCents: m.paidThisPeriodCents,
        shareThisPeriodCents: m.shareThisPeriodCents ?? 0,
      })),
    ),
    simplifiedDebts: GroupSimplifiedDebtResource.fromMany(
      simplified.map((edge) => ({
        payerId: edge.payerId,
        payerName: edge.payerName,
        recipientId: edge.recipientId,
        recipientName: edge.recipientName,
        amountCents: edge.amountCents,
        currency: edge.currency,
      })),
    ),
    auditLogs: auditEntries.map(buildAuditEntryResource),
  };
}

export async function listGroupsController(
  rawInput: unknown = {},
): Promise<ListGroupsResponse> {
  const request = parseInput(
    z.object({
      cycleSlug: z.string().optional(),
      includeArchived: z
        .union([
          z.boolean(),
          z.enum(["true", "false"]).transform((v) => v === "true"),
        ])
        .optional(),
    }),
    rawInput,
  );
  const cycleSlug = parseCycleParam(request.cycleSlug);
  const [groupsOut, remindersOut, currentUserId, memberships] =
    await Promise.all([
      listGroups({ cycleSlug, includeArchived: true }),
      listReminders().catch(() => null),
      getAuthenticatedUserId(),
      getAuthenticatedMemberships(),
    ]);

  const enriched = await Promise.all(
    groupsOut.groups.map((g) =>
      enrichGroupResource(g, cycleSlug, currentUserId, memberships),
    ),
  );

  const activeGroups = enriched.filter((g) => g.status !== "ARCHIVED");
  const archivedGroups = enriched.filter((g) => g.status === "ARCHIVED");

  const reminderCooldowns: ReminderCooldownResource[] = [];
  if (remindersOut) {
    for (const log of remindersOut.logs) {
      const window = computeReminderCooldownWindow(log.sent_at);
      if (window) {
        reminderCooldowns.push(
          ReminderCooldownResource.from({
            ...log,
            sent_at: window.sentAt,
            nextAllowedAt: window.nextAllowedAt,
            remainingMs: window.remainingMs,
            remainingHours: window.remainingHours,
          }),
        );
      }
    }
  }

  return {
    data: activeGroups,
    meta: {
      archivedGroups,
      cycleSlug,
      reminderCooldowns,
    },
  };
}

export async function getGroupController(
  rawInput: unknown,
): Promise<ApiResponse<GroupResource>> {
  const { groupId, cycleSlug } = parseInput(
    z.object({
      groupId: z.string().uuid(),
      cycleSlug: z.string().optional(),
    }),
    rawInput,
  );
  const listRes = await listGroupsController({
    cycleSlug,
    includeArchived: true,
  });

  const allGroups = [
    ...listRes.data,
    ...(listRes.meta?.archivedGroups ?? []),
  ];
  const matched = allGroups.find((g) => g.id === groupId);
  if (!matched) {
    throw new NotFoundError("Split group not found.");
  }

  return {
    data: matched,
  };
}

export async function createGroupController(
  rawInput: unknown,
): Promise<CreateGroupResponse> {
  const request = parseInput(
    z.object({
      name: z.string().min(1).max(120),
      category: z.enum(["HOME", "TRIP", "DINING", "UTILITIES", "OTHER"]),
      groupType: z.enum(["RESIDENTIAL", "TRIP", "RECURRING"]).optional(),
      baseCurrency: z.string().min(3).max(3),
      defaultSplitMode: z.enum([
        "EQUAL",
        "PERCENTAGE",
        "SHARES",
        "CUSTOM",
        "CUSTOM_RATIOS",
      ]),
      operationalBudgetCents: z.number().int().min(0).nullable(),
      billingCycleAnchorDay: z.number().int().min(1).max(28),
      memberEmails: z.array(z.string().email()).default([]),
      guestNames: z.array(z.string().min(1)).optional(),
    }),
    rawInput,
  );
  const output = await createGroup(request);

  await appendGroupAuditLog({
    groupId: output.group.id,
    eventType: "GROUP_CREATED",
    summary: `Created group ${output.group.name}`,
    metadata: {
      baseCurrency: output.group.base_currency,
      defaultSplitMode: output.group.default_split_mode,
    },
  }).catch(() => {});

  const [currentUserId, memberships] = await Promise.all([
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);
  const resource = await enrichGroupResource(
    output.group,
    parseCycleParam(undefined),
    currentUserId,
    memberships,
  );

  const members: GroupMemberResource[] =
    resource.members.length > 0
      ? resource.members
      : currentUserId
        ? [
            {
              ...GroupMemberResource.from({
                group_id: output.group.id,
                user_id: currentUserId,
                role: "ADMIN",
                status: "ACTIVE",
                share_percentage: 100,
                share_units: 1,
                joined_at: output.group.created_at,
                name: "You",
                email: "",
                paidThisPeriodCents: 0,
                netBalanceCents: 0,
                isCurrentUser: true,
              }),
              shareThisPeriodCents: 0,
            },
          ]
        : [];

  return {
    data: {
      ...resource,
      members,
      currentUserRole: resource.currentUserRole ?? "ADMIN",
    },
  };
}

export async function updateGroupController(
  rawInput: unknown,
): Promise<UpdateGroupResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      name: z.string().min(1).max(120).optional(),
      category: z
        .enum(["HOME", "TRIP", "DINING", "UTILITIES", "OTHER"])
        .optional(),
      baseCurrency: z.string().min(3).max(3).optional(),
      defaultSplitMode: z
        .enum(["EQUAL", "PERCENTAGE", "SHARES", "CUSTOM", "CUSTOM_RATIOS"])
        .optional(),
      cycleResetDay: z.number().int().min(1).max(28).optional(),
      autoSettleOnReset: z.boolean().optional(),
      allowAnyMemberAddExpense: z.boolean().optional(),
      requireReceiptOver100: z.boolean().optional(),
      sendCycleCloseReminders: z.boolean().optional(),
      allocations: z
        .array(
          z.object({
            userId: z.string().uuid(),
            sharePercentage: z.number().min(0).max(100).optional(),
            shareUnits: z.number().int().min(1).optional(),
          }),
        )
        .optional(),
      addMemberEmails: z.array(z.string().email()).optional(),
      removeMemberIds: z.array(z.string().uuid()).optional(),
    }),
    rawInput,
  );
  const output = await updateGroup(request);

  await appendGroupAuditLog({
    groupId: output.group.id,
    eventType:
      request.defaultSplitMode !== undefined
        ? "SPLIT_MODE_CHANGED"
        : "ARCHIVE_RULES_UPDATED",
    summary: `Updated group settings for ${output.group.name}`,
  }).catch(() => {});

  const [currentUserId, memberships] = await Promise.all([
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);
  const resource = await enrichGroupResource(
    output.group,
    parseCycleParam(undefined),
    currentUserId,
    memberships,
  );

  return {
    data: resource,
  };
}

export async function updateGroupRatiosController(
  rawInput: unknown,
): Promise<UpdateGroupRatiosResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      defaultSplitMode: z.enum([
        "EQUAL",
        "PERCENTAGE",
        "SHARES",
        "CUSTOM",
        "CUSTOM_RATIOS",
      ]),
      allocations: z.array(
        z.object({
          userId: z.string().uuid(),
          sharePercentage: z.number().min(0).max(100).optional(),
          shareUnits: z.number().int().min(1).optional(),
        }),
      ),
    }),
    rawInput,
  );
  const output = await updateGroupRatios(request);

  const auditLog = await appendGroupAuditLog({
    groupId: output.group.id,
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
    output.group,
    parseCycleParam(undefined),
    currentUserId,
    memberships,
  );

  return {
    data: {
      ...UpdateGroupRatiosResource.from({ group: resource }),
      ...(auditLog ? { auditEntry: buildAuditEntryResource(auditLog) } : {}),
    },
  };
}

export async function archiveGroupController(
  rawInput: unknown,
): Promise<ArchiveGroupResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      tripAutoArchiveEnabled: z.boolean().optional(),
      tripAutoArchiveDays: z.number().int().min(1).max(365).optional(),
      residentialLeasePromptEnabled: z.boolean().optional(),
      snoozeLeasePromptDays: z.number().int().min(1).max(365).optional(),
    }),
    rawInput,
  );
  const output = await archiveGroup(request);

  const eventType =
    output.status === "ARCHIVED" ? "GROUP_ARCHIVED" : "ARCHIVE_RULES_UPDATED";
  const summary =
    output.status === "ARCHIVED"
      ? "Archived split group"
      : "Updated archive lifecycle rules";

  const auditLog = await appendGroupAuditLog({
    groupId: output.groupId,
    eventType,
    summary,
  }).catch(() => null);

  return {
    data: {
      ...ArchiveGroupResource.from(output),
      ...(auditLog ? { auditEntry: buildAuditEntryResource(auditLog) } : {}),
    },
  };
}

export async function restoreGroupController(
  rawInput: unknown,
): Promise<RestoreGroupResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
    }),
    rawInput,
  );
  const output = await restoreGroup(request);

  const auditLog = await appendGroupAuditLog({
    groupId: output.groupId,
    eventType: "GROUP_UNARCHIVED",
    summary: "Restored archived split group",
  }).catch(() => null);

  return {
    data: {
      ...ArchiveGroupResource.from(output),
      ...(auditLog ? { auditEntry: buildAuditEntryResource(auditLog) } : {}),
    },
  };
}

export async function deleteGroupController(
  rawInput: unknown,
): Promise<ApiResponse<{ groupId: string }>> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
    }),
    rawInput,
  );
  const output = await deleteGroup(request);

  return {
    data: {
      groupId: output.groupId,
    },
  };
}
