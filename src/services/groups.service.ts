import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type {
  ArchiveGroupOutput,
  ArchiveGroupRequest,
  CreateGroupOutput,
  CreateGroupRequest,
  DeleteGroupRequest,
  ListGroupsOutput,
  ListGroupsRequest,
  RestoreGroupOutput,
  RestoreGroupRequest,
  UpdateGroupOutput,
  UpdateGroupRatiosOutput,
  UpdateGroupRatiosRequest,
  UpdateGroupRequest,
} from "@/dto/groups";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { computeGroupLedgerMetrics } from "@/services/engines/expense-ledger";
import {
  validateCustomRatios,
  validateShareUnits,
} from "@/services/engines/split-engine";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type {
  GroupCategory,
  GroupInsert,
  GroupMember,
  GroupStatus,
  GroupType,
  SplitBreakdownItem,
} from "@/types";
import { parseCycleParam } from "@/utils/cycles";
import { isValidCurrencyCode } from "@/utils/money";

const DEFAULT_TRIP_AUTO_ARCHIVE_DAYS = 14;
const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const DEV_FALLBACK_SECRET = "ledgersplit-dev-invite-signing-secret-v1";

type RequestSupabaseClient = NonNullable<
  Awaited<ReturnType<typeof getRequestSupabaseClient>>
>;

interface AuthContext {
  supabase: RequestSupabaseClient;
  userId: string;
  memberships: GroupMember[];
}

async function resolveAuthContext(): Promise<AuthContext> {
  const [supabase, userId, memberships] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);

  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_NOT_CONFIGURED",
    );
  }

  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  return { supabase, userId, memberships };
}

function categoryToGroupType(category: GroupCategory): GroupType {
  if (category === "HOME" || category === "UTILITIES") return "RESIDENTIAL";
  if (category === "TRIP") return "TRIP";
  return "RECURRING";
}

function buildGroupSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "group"}-${suffix}`;
}

function signInitialInviteToken(groupId: string, slug: string): string {
  const secret =
    process.env.INVITE_TOKEN_SECRET?.trim() ||
    (process.env.NODE_ENV === "production" ? "" : DEV_FALLBACK_SECRET);
  if (!secret) {
    throw new InternalServerError(
      "INVITE_TOKEN_SECRET must be configured in production.",
      "SERVER_MISCONFIGURED",
    );
  }
  const nowMs = Date.now();
  const payload = {
    g: groupId,
    s: slug,
    v: 1,
    iat: nowMs,
    exp: nowMs + INVITE_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sigB64 = createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

export async function listGroups(
  request: ListGroupsRequest = {},
): Promise<ListGroupsOutput> {
  const { supabase, memberships } = await resolveAuthContext();
  const cycleSlug = parseCycleParam(request.cycleSlug);
  const groupIds = memberships.map((m) => m.group_id);

  if (groupIds.length === 0) {
    return { groups: [], cycleSlug };
  }

  let query = supabase
    .from("groups")
    .select("*")
    .in("id", groupIds)
    .order("created_at", { ascending: true });

  if (!request.includeArchived) {
    query = query.neq("status", "ARCHIVED");
  }

  const { data: rows, error } = await query;

  if (error) {
    throw new InternalServerError(
      error.message || "Unable to load split groups.",
      "SERVER_ERROR",
    );
  }

  return {
    groups: rows ?? [],
    cycleSlug,
  };
}

export async function createGroup(
  request: CreateGroupRequest,
): Promise<CreateGroupOutput> {
  const { supabase, userId } = await resolveAuthContext();
  const name = request.name?.trim() ?? "";
  if (!name) {
    throw new ValidationError("Group name is required.");
  }

  const baseCurrency = request.baseCurrency?.trim().toUpperCase() ?? "USD";
  if (!isValidCurrencyCode(baseCurrency)) {
    throw new BadRequestError(
      "Base currency must be a valid 3-letter ISO currency code.",
      "INVALID_CURRENCY",
    );
  }

  if (
    request.operationalBudgetCents !== null &&
    (!Number.isSafeInteger(request.operationalBudgetCents) ||
      request.operationalBudgetCents < 0)
  ) {
    throw new ValidationError(
      "Operational budget must be a non-negative integer or null.",
    );
  }

  const anchorDay = Math.trunc(request.billingCycleAnchorDay);
  if (anchorDay < 1 || anchorDay > 28) {
    throw new ValidationError(
      "Billing cycle anchor day must be between 1 and 28.",
    );
  }

  const groupId = randomUUID();
  const slug = buildGroupSlug(name);
  const inviteToken = signInitialInviteToken(groupId, slug);
  const insertPayload: GroupInsert = {
    id: groupId,
    name,
    slug,
    category: request.category,
    group_type: request.groupType ?? categoryToGroupType(request.category),
    status: "ACTIVE",
    base_currency: baseCurrency,
    default_split_mode: request.defaultSplitMode,
    operational_budget_cents: request.operationalBudgetCents,
    billing_cycle_anchor_day: anchorDay,
    cycle_reset_day: anchorDay,
    invite_token: inviteToken,
    invite_token_version: 1,
    created_by: userId,
  };

  const { data: created, error: insertErr } = await supabase
    .from("groups")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertErr || !created) {
    throw new InternalServerError(
      insertErr?.message || "Unable to create split group.",
      "SERVER_ERROR",
    );
  }

  const { error: memberErr } = await supabase.from("group_members").insert({
    group_id: created.id,
    user_id: userId,
    role: "ADMIN",
    status: "ACTIVE",
    share_percentage: 100,
    share_units: 1,
  });

  if (memberErr) {
    throw new InternalServerError(
      memberErr.message || "Unable to add group creator as admin.",
      "SERVER_ERROR",
    );
  }

  return { group: created };
}

export async function updateGroup(
  request: UpdateGroupRequest,
): Promise<UpdateGroupOutput> {
  const { supabase, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    throw new ForbiddenError(
      "Only active group admins can update group settings.",
    );
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("groups")
    .select("*")
    .eq("id", request.groupId)
    .maybeSingle();

  if (fetchErr) {
    throw new InternalServerError(
      fetchErr.message || "Unable to load group.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError("Split group not found.");
  }

  if (existing.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are read-only.",
      "GROUP_ARCHIVED",
    );
  }

  if (request.baseCurrency !== undefined) {
    const code = request.baseCurrency.trim().toUpperCase();
    if (!isValidCurrencyCode(code)) {
      throw new BadRequestError(
        "Base currency must be a valid 3-letter ISO currency code.",
        "INVALID_CURRENCY",
      );
    }
  }

  if (request.cycleResetDay !== undefined) {
    const day = Math.trunc(request.cycleResetDay);
    if (day < 1 || day > 28) {
      throw new ValidationError("Cycle reset day must be between 1 and 28.");
    }
  }

  const nextSplitMode =
    request.defaultSplitMode ?? existing.default_split_mode;
  const requiresPercentageValidation =
    nextSplitMode === "PERCENTAGE" ||
    nextSplitMode === "CUSTOM" ||
    nextSplitMode === "CUSTOM_RATIOS";

  if (
    request.allocations !== undefined ||
    (request.defaultSplitMode !== undefined && requiresPercentageValidation)
  ) {
    const { data: memberRows, error: memberErr } = await supabase
      .from("group_members")
      .select("user_id, share_percentage, share_units")
      .eq("group_id", request.groupId)
      .eq("status", "ACTIVE");

    if (memberErr) {
      throw new InternalServerError(
        memberErr.message || "Unable to load active group members.",
        "SERVER_ERROR",
      );
    }

    const activeMembers = memberRows ?? [];
    const activeMemberIds = activeMembers.map((m) => m.user_id);

    if (nextSplitMode === "SHARES" && request.allocations) {
      const shareCheck = validateShareUnits(
        request.allocations.map((a) => ({
          userId: a.userId,
          shareUnits: a.shareUnits ?? 1,
        })),
        activeMemberIds,
      );
      if (!shareCheck.ok) {
        throw new BadRequestError(shareCheck.message, "INVALID_RATIOS");
      }
      for (const alloc of request.allocations) {
        await supabase
          .from("group_members")
          .update({ share_units: alloc.shareUnits ?? 1 })
          .eq("group_id", request.groupId)
          .eq("user_id", alloc.userId);
      }
    } else if (requiresPercentageValidation) {
      const ratiosToCheck = request.allocations
        ? request.allocations.map((a) => ({
            userId: a.userId,
            sharePercentage: a.sharePercentage ?? 0,
          }))
        : activeMembers.map((m) => ({
            userId: m.user_id,
            sharePercentage: Number(m.share_percentage ?? 0),
          }));

      const ratioCheck = validateCustomRatios(ratiosToCheck, activeMemberIds);
      if (!ratioCheck.ok) {
        throw new BadRequestError(
          "Custom split percentages must sum to 100%",
          "INVALID_RATIOS",
        );
      }

      if (request.allocations) {
        for (const alloc of request.allocations) {
          await supabase
            .from("group_members")
            .update({
              share_percentage: alloc.sharePercentage ?? 0,
              ...(alloc.shareUnits !== undefined
                ? { share_units: alloc.shareUnits }
                : {}),
            })
            .eq("group_id", request.groupId)
            .eq("user_id", alloc.userId);
        }
      }
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from("groups")
    .update({
      ...(request.name !== undefined ? { name: request.name.trim() } : {}),
      ...(request.category !== undefined ? { category: request.category } : {}),
      ...(request.baseCurrency !== undefined
        ? { base_currency: request.baseCurrency.trim().toUpperCase() }
        : {}),
      ...(request.defaultSplitMode !== undefined
        ? { default_split_mode: request.defaultSplitMode }
        : {}),
      ...(request.cycleResetDay !== undefined
        ? { cycle_reset_day: Math.trunc(request.cycleResetDay) }
        : {}),
      ...(request.autoSettleOnReset !== undefined
        ? { auto_settle_on_reset: request.autoSettleOnReset }
        : {}),
      ...(request.allowAnyMemberAddExpense !== undefined
        ? { allow_any_member_add_expense: request.allowAnyMemberAddExpense }
        : {}),
      ...(request.requireReceiptOver100 !== undefined
        ? { require_receipt_over_100: request.requireReceiptOver100 }
        : {}),
      ...(request.sendCycleCloseReminders !== undefined
        ? { send_cycle_close_reminders: request.sendCycleCloseReminders }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", request.groupId)
    .select("*")
    .single();

  if (updateErr || !updated) {
    throw new InternalServerError(
      updateErr?.message || "Unable to update group.",
      "SERVER_ERROR",
    );
  }

  return { group: updated };
}

export async function updateGroupRatios(
  request: UpdateGroupRatiosRequest,
): Promise<UpdateGroupRatiosOutput> {
  const { supabase, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    throw new ForbiddenError(
      "Only active group admins can update split ratios.",
    );
  }

  const [{ data: existing, error: groupErr }, { data: memberRows, error: memberErr }] =
    await Promise.all([
      supabase
        .from("groups")
        .select("*")
        .eq("id", request.groupId)
        .maybeSingle(),
      supabase
        .from("group_members")
        .select("user_id")
        .eq("group_id", request.groupId)
        .eq("status", "ACTIVE"),
    ]);

  if (groupErr || memberErr) {
    throw new InternalServerError(
      groupErr?.message || memberErr?.message || "Unable to load group data.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError("Split group not found.");
  }

  if (existing.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are read-only.",
      "GROUP_ARCHIVED",
    );
  }

  const activeMemberIds = (memberRows ?? []).map((m) => m.user_id);

  if (request.defaultSplitMode === "SHARES") {
    const shareCheck = validateShareUnits(
      request.allocations.map((a) => ({
        userId: a.userId,
        shareUnits: a.shareUnits ?? 1,
      })),
      activeMemberIds,
    );
    if (!shareCheck.ok) {
      throw new BadRequestError(shareCheck.message, "INVALID_RATIOS");
    }

    for (const alloc of request.allocations) {
      const { error: memUpdErr } = await supabase
        .from("group_members")
        .update({
          share_units: alloc.shareUnits ?? 1,
          ...(alloc.sharePercentage !== undefined
            ? { share_percentage: alloc.sharePercentage }
            : {}),
        })
        .eq("group_id", request.groupId)
        .eq("user_id", alloc.userId);
      if (memUpdErr) {
        throw new InternalServerError(
          memUpdErr.message || "Unable to persist member share units.",
          "SERVER_ERROR",
        );
      }
    }
  } else if (request.defaultSplitMode !== "EQUAL") {
    const ratioCheck = validateCustomRatios(
      request.allocations.map((a) => ({
        userId: a.userId,
        sharePercentage: a.sharePercentage ?? 0,
      })),
      activeMemberIds,
    );
    if (!ratioCheck.ok) {
      throw new BadRequestError(ratioCheck.message, "INVALID_RATIOS");
    }

    for (const alloc of request.allocations) {
      const { error: memUpdErr } = await supabase
        .from("group_members")
        .update({
          share_percentage: alloc.sharePercentage ?? 0,
          ...(alloc.shareUnits !== undefined
            ? { share_units: alloc.shareUnits }
            : {}),
        })
        .eq("group_id", request.groupId)
        .eq("user_id", alloc.userId);
      if (memUpdErr) {
        throw new InternalServerError(
          memUpdErr.message || "Unable to persist member share percentages.",
          "SERVER_ERROR",
        );
      }
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from("groups")
    .update({
      default_split_mode: request.defaultSplitMode,
      status: "ACTIVE",
      updated_at: new Date().toISOString(),
    })
    .eq("id", request.groupId)
    .select("*")
    .single();

  if (updateErr || !updated) {
    throw new InternalServerError(
      updateErr?.message || "Unable to update group split mode.",
      "SERVER_ERROR",
    );
  }

  return { group: updated };
}

export async function archiveGroup(
  request: ArchiveGroupRequest,
): Promise<ArchiveGroupOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    throw new ForbiddenError(
      "Only active group admins can manage group archive status.",
    );
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("*")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    throw new InternalServerError(
      groupError.message || "Unable to load group details.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  const nextTripEnabled =
    request.tripAutoArchiveEnabled ?? group.trip_auto_archive_enabled ?? true;
  const nextTripDays =
    request.tripAutoArchiveDays ??
    group.trip_auto_archive_days ??
    DEFAULT_TRIP_AUTO_ARCHIVE_DAYS;
  const nextLeasePromptEnabled =
    request.residentialLeasePromptEnabled ??
    group.residential_lease_prompt_enabled ??
    true;

  if (
    typeof request.snoozeLeasePromptDays === "number" &&
    request.snoozeLeasePromptDays > 0
  ) {
    const snoozedUntil = new Date(
      Date.now() + Math.trunc(request.snoozeLeasePromptDays) * 86_400_000,
    ).toISOString();
    const { data: snoozed, error: snoozeErr } = await supabase
      .from("groups")
      .update({
        trip_auto_archive_enabled: nextTripEnabled,
        trip_auto_archive_days: nextTripDays,
        residential_lease_prompt_enabled: nextLeasePromptEnabled,
        lease_prompt_snoozed_until: snoozedUntil,
        updated_at: new Date().toISOString(),
      })
      .eq("id", group.id)
      .select("*")
      .single();

    if (snoozeErr || !snoozed) {
      throw new InternalServerError(
        snoozeErr?.message || "Failed to snooze lease archive prompt.",
        "SERVER_ERROR",
      );
    }

    return {
      groupId: snoozed.id,
      status: snoozed.status,
      tripAutoArchiveEnabled: snoozed.trip_auto_archive_enabled,
      tripAutoArchiveDays: snoozed.trip_auto_archive_days,
      residentialLeasePromptEnabled: snoozed.residential_lease_prompt_enabled,
      leasePromptSnoozedUntil: snoozed.lease_prompt_snoozed_until,
      archivedAt: snoozed.archived_at,
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      groupId: group.id,
      status: "ARCHIVED",
      tripAutoArchiveEnabled: nextTripEnabled,
      tripAutoArchiveDays: nextTripDays,
      residentialLeasePromptEnabled: nextLeasePromptEnabled,
      leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
      archivedAt: group.archived_at,
    };
  }

  const nowIso = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("groups")
    .update({
      status: "ARCHIVED",
      archived_at: nowIso,
      archived_by: userId,
      trip_auto_archive_enabled: nextTripEnabled,
      trip_auto_archive_days: nextTripDays,
      residential_lease_prompt_enabled: nextLeasePromptEnabled,
      updated_at: nowIso,
    })
    .eq("id", group.id);

  if (updateError) {
    throw new InternalServerError(
      updateError.message || "Failed to archive split group.",
      "SERVER_ERROR",
    );
  }

  return {
    groupId: group.id,
    status: "ARCHIVED",
    tripAutoArchiveEnabled: nextTripEnabled,
    tripAutoArchiveDays: nextTripDays,
    residentialLeasePromptEnabled: nextLeasePromptEnabled,
    leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
    archivedAt: nowIso,
  };
}

export async function restoreGroup(
  request: RestoreGroupRequest,
): Promise<RestoreGroupOutput> {
  const { supabase, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    throw new ForbiddenError(
      "Only active group admins can restore archived groups.",
    );
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("*")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    throw new InternalServerError(
      groupError.message || "Unable to load group details.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status !== "ARCHIVED") {
    return {
      groupId: group.id,
      status: group.status,
      tripAutoArchiveEnabled: group.trip_auto_archive_enabled,
      tripAutoArchiveDays: group.trip_auto_archive_days,
      residentialLeasePromptEnabled: group.residential_lease_prompt_enabled,
      leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
      archivedAt: null,
    };
  }

  let nextStatus: GroupStatus = "ACTIVE";
  if (
    group.default_split_mode === "CUSTOM_RATIOS" ||
    group.default_split_mode === "PERCENTAGE" ||
    group.default_split_mode === "CUSTOM"
  ) {
    const { data: activeMembers } = await supabase
      .from("group_members")
      .select("share_percentage")
      .eq("group_id", group.id)
      .eq("status", "ACTIVE");
    const sumBps = (activeMembers ?? []).reduce(
      (sum, m) => sum + Math.round(Number(m.share_percentage ?? 0) * 100),
      0,
    );
    if (sumBps !== 10_000) {
      nextStatus = "NEEDS_RATIO_UPDATE";
    }
  }

  const { error: updateError } = await supabase
    .from("groups")
    .update({
      status: nextStatus,
      archived_at: null,
      archived_by: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", group.id);

  if (updateError) {
    throw new InternalServerError(
      updateError.message || "Failed to restore archived group.",
      "SERVER_ERROR",
    );
  }

  return {
    groupId: group.id,
    status: nextStatus,
    tripAutoArchiveEnabled: group.trip_auto_archive_enabled,
    tripAutoArchiveDays: group.trip_auto_archive_days,
    residentialLeasePromptEnabled: group.residential_lease_prompt_enabled,
    leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
    archivedAt: null,
  };
}

export async function deleteGroup(
  request: DeleteGroupRequest,
): Promise<{ groupId: string }> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    throw new ForbiddenError(
      "Only active group admins can permanently delete an archived group.",
    );
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, name, status, billing_cycle_anchor_day")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    throw new InternalServerError(
      groupError.message || "Unable to load group details.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status !== "ARCHIVED") {
    throw new ConflictError(
      "Archive the group before permanently deleting it.",
      "GROUP_NOT_ARCHIVED",
    );
  }

  const [
    { data: memberRows, error: membersErr },
    { data: expenseRows, error: expensesErr },
    { data: settlementRows, error: settlementsErr },
  ] = await Promise.all([
    supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", group.id),
    supabase
      .from("expenses")
      .select(
        "group_id, paid_by, amount_cents, expense_date, split_breakdown, deleted_at",
      )
      .eq("group_id", group.id)
      .is("deleted_at", null),
    supabase
      .from("settlements")
      .select("group_id, payer_id, recipient_id, amount_cents, status")
      .eq("group_id", group.id),
  ]);

  if (membersErr || expensesErr || settlementsErr) {
    throw new InternalServerError(
      membersErr?.message ||
        expensesErr?.message ||
        settlementsErr?.message ||
        "Unable to verify group balances before deletion.",
      "SERVER_ERROR",
    );
  }

  const normalizedExpenses = (expenseRows ?? []).map((e) => ({
    group_id: e.group_id,
    paid_by: e.paid_by,
    amount_cents: e.amount_cents,
    split_breakdown: Array.isArray(e.split_breakdown)
      ? (e.split_breakdown as SplitBreakdownItem[])
      : [],
    deleted_at: e.deleted_at,
  }));

  const metrics = computeGroupLedgerMetrics({
    expenses: normalizedExpenses,
    settlements: settlementRows ?? [],
    memberIds: (memberRows ?? []).map((m) => m.user_id),
    currentUserId: userId,
    cycleSlug: parseCycleParam(undefined),
    anchorDay: group.billing_cycle_anchor_day ?? 1,
  });

  const unsettledMemberCount = Array.from(
    metrics.netBalanceByUser.values(),
  ).filter((bal) => Math.trunc(bal) !== 0).length;

  if (unsettledMemberCount > 0) {
    throw new ConflictError(
      `Cannot permanently delete ${group.name}: ${unsettledMemberCount} ${unsettledMemberCount === 1 ? "member still has" : "members still have"} an unsettled balance.`,
      "UNSETTLED_BALANCES",
    );
  }

  const { error: deleteError } = await supabase
    .from("groups")
    .delete()
    .eq("id", group.id);

  if (deleteError) {
    throw new InternalServerError(
      deleteError.message || "Failed to permanently delete group.",
      "SERVER_ERROR",
    );
  }

  return { groupId: group.id };
}
