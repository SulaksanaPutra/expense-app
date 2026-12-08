import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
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
import { NotFoundError, ValidationError } from "@/lib/errors";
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

const groupCategorySchema = z.enum([
  "HOME",
  "TRIP",
  "DINING",
  "UTILITIES",
  "OTHER",
]);

const groupTypeSchema = z.enum(["RESIDENTIAL", "TRIP", "RECURRING"]);

const splitModeSchema = z.enum([
  "EQUAL",
  "PERCENTAGE",
  "SHARES",
  "CUSTOM",
  "CUSTOM_RATIOS",
]);

const ratioAllocationSchema = z.object({
  userId: z.string().uuid(),
  sharePercentage: z.number().min(0).max(100).optional(),
  shareUnits: z.number().int().min(1).optional(),
});

const listGroupsInputSchema = z
  .object({
    cycleSlug: z.string().optional(),
    includeArchived: z
      .union([
        z.boolean(),
        z.enum(["true", "false"]).transform((v) => v === "true"),
      ])
      .optional(),
  })
  .transform(
    (v): ListGroupsRequest => ({
      cycleSlug: v.cycleSlug,
      includeArchived: v.includeArchived,
    }),
  );

const getGroupInputSchema = z.object({
  groupId: z.string().uuid(),
  cycleSlug: z.string().optional(),
});

const createGroupInputSchema: z.ZodType<CreateGroupRequest> = z.object({
  name: z.string().min(1).max(120),
  category: groupCategorySchema,
  groupType: groupTypeSchema.optional(),
  baseCurrency: z.string().min(3).max(3),
  defaultSplitMode: splitModeSchema,
  operationalBudgetCents: z.number().int().min(0).nullable(),
  billingCycleAnchorDay: z.number().int().min(1).max(28),
  memberEmails: z.array(z.string().email()).default([]),
  guestNames: z.array(z.string().min(1)).optional(),
});

const updateGroupInputSchema: z.ZodType<UpdateGroupRequest> = z.object({
  groupId: z.string().uuid(),
  name: z.string().min(1).max(120).optional(),
  category: groupCategorySchema.optional(),
  baseCurrency: z.string().min(3).max(3).optional(),
  defaultSplitMode: splitModeSchema.optional(),
  cycleResetDay: z.number().int().min(1).max(28).optional(),
  autoSettleOnReset: z.boolean().optional(),
  allowAnyMemberAddExpense: z.boolean().optional(),
  requireReceiptOver100: z.boolean().optional(),
  sendCycleCloseReminders: z.boolean().optional(),
  allocations: z.array(ratioAllocationSchema).optional(),
  addMemberEmails: z.array(z.string().email()).optional(),
  removeMemberIds: z.array(z.string().uuid()).optional(),
});

const updateGroupRatiosInputSchema: z.ZodType<UpdateGroupRatiosRequest> =
  z.object({
    groupId: z.string().uuid(),
    defaultSplitMode: splitModeSchema,
    allocations: z.array(ratioAllocationSchema),
  });

const archiveGroupInputSchema: z.ZodType<ArchiveGroupRequest> = z.object({
  groupId: z.string().uuid(),
  tripAutoArchiveEnabled: z.boolean().optional(),
  tripAutoArchiveDays: z.number().int().min(1).max(365).optional(),
  residentialLeasePromptEnabled: z.boolean().optional(),
  snoozeLeasePromptDays: z.number().int().min(1).max(365).optional(),
});

const groupIdOnlyInputSchema: z.ZodType<
  RestoreGroupRequest & DeleteGroupRequest
> = z.object({
  groupId: z.string().uuid(),
});

function parseOrThrow<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

function mapMemberRowToResource(
  member: GroupMember,
  currentUserId: string | null,
  netBalanceByUser: Map<string, number>,
): GroupMemberResource {
  const isCurrentUser = Boolean(
    currentUserId && member.user_id === currentUserId,
  );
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
  rawInput: unknown = {},
): Promise<ListGroupsResponse> {
  const request = parseOrThrow(listGroupsInputSchema, rawInput);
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
  const { groupId, cycleSlug } = parseOrThrow(getGroupInputSchema, rawInput);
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
  const request = parseOrThrow(createGroupInputSchema, rawInput);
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
              userId: currentUserId,
              name: "You",
              email: "",
              role: "ADMIN",
              status: "ACTIVE",
              sharePercentage: 100,
              shareUnits: 1,
              paidThisPeriodCents: 0,
              shareThisPeriodCents: 0,
              netBalanceCents: 0,
              isCurrentUser: true,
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
  const request = parseOrThrow(updateGroupInputSchema, rawInput);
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
  const request = parseOrThrow(updateGroupRatiosInputSchema, rawInput);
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
      group: resource,
      ...(auditLog ? { auditEntry: mapAuditLogToResource(auditLog) } : {}),
    },
  };
}

export async function archiveGroupController(
  rawInput: unknown,
): Promise<ArchiveGroupResponse> {
  const request = parseOrThrow(archiveGroupInputSchema, rawInput);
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
      ...output,
      ...(auditLog ? { auditEntry: mapAuditLogToResource(auditLog) } : {}),
    },
  };
}

export async function restoreGroupController(
  rawInput: unknown,
): Promise<RestoreGroupResponse> {
  const request = parseOrThrow(groupIdOnlyInputSchema, rawInput);
  const output = await restoreGroup(request);

  const auditLog = await appendGroupAuditLog({
    groupId: output.groupId,
    eventType: "GROUP_UNARCHIVED",
    summary: "Restored archived split group",
  }).catch(() => null);

  return {
    data: {
      ...output,
      ...(auditLog ? { auditEntry: mapAuditLogToResource(auditLog) } : {}),
    },
  };
}

export async function deleteGroupController(
  rawInput: unknown,
): Promise<ApiResponse<{ groupId: string }>> {
  const request = parseOrThrow(groupIdOnlyInputSchema, rawInput);
  const output = await deleteGroup(request);

  return {
    data: {
      groupId: output.groupId,
    },
  };
}
