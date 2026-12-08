import { createHmac, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/dto/common";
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
import type { Database } from "@/types/database";
import { parseCycleParam } from "@/utils/cycles";
import { isValidCurrencyCode } from "@/utils/money";

const DEFAULT_TRIP_AUTO_ARCHIVE_DAYS = 14;
const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const DEV_FALLBACK_SECRET = "ledgersplit-dev-invite-signing-secret-v1";

interface AuthContext {
  supabase: SupabaseClient<Database>;
  userId: string;
  memberships: GroupMember[];
}

async function resolveAuthContext(): Promise<
  { ok: true; ctx: AuthContext } | { ok: false; failure: ActionResult<never> }
> {
  const [supabase, userId, memberships] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);

  if (!supabase) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 503,
        code: "SUPABASE_NOT_CONFIGURED",
        error: "Supabase environment is not configured.",
      },
    };
  }

  if (!userId) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "Authentication required.",
      },
    };
  }

  return { ok: true, ctx: { supabase, userId, memberships } };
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
    throw new Error("INVITE_TOKEN_SECRET must be configured in production.");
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
): Promise<ActionResult<ListGroupsOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const cycleSlug = parseCycleParam(request.cycleSlug);
  const groupIds = memberships.map((m) => m.group_id);

  if (groupIds.length === 0) {
    return { ok: true, data: { groups: [], cycleSlug } };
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to load split groups.",
    };
  }

  return {
    ok: true,
    data: {
      groups: rows ?? [],
      cycleSlug,
    },
  };
}

export async function createGroup(
  request: CreateGroupRequest,
): Promise<ActionResult<CreateGroupOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId } = auth.ctx;
  const name = request.name?.trim() ?? "";
  if (!name) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Group name is required.",
    };
  }

  const baseCurrency = request.baseCurrency?.trim().toUpperCase() ?? "USD";
  if (!isValidCurrencyCode(baseCurrency)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CURRENCY",
      error: "Base currency must be a valid 3-letter ISO currency code.",
    };
  }

  if (
    request.operationalBudgetCents !== null &&
    (!Number.isSafeInteger(request.operationalBudgetCents) ||
      request.operationalBudgetCents < 0)
  ) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Operational budget must be a non-negative integer or null.",
    };
  }

  const anchorDay = Math.trunc(request.billingCycleAnchorDay);
  if (anchorDay < 1 || anchorDay > 28) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Billing cycle anchor day must be between 1 and 28.",
    };
  }

  const slug = buildGroupSlug(name);
  const insertPayload: GroupInsert = {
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
    invite_token_version: 1,
    created_by: userId,
  };

  const { data: created, error: insertErr } = await supabase
    .from("groups")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertErr || !created) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: insertErr?.message || "Unable to create split group.",
    };
  }

  const inviteToken = signInitialInviteToken(created.id, created.slug);
  const { data: updated, error: tokenErr } = await supabase
    .from("groups")
    .update({ invite_token: inviteToken })
    .eq("id", created.id)
    .select("*")
    .maybeSingle();

  if (tokenErr) {
    return { ok: true, data: { group: { ...created, invite_token: inviteToken } } };
  }

  return { ok: true, data: { group: updated ?? { ...created, invite_token: inviteToken } } };
}

export async function updateGroup(
  request: UpdateGroupRequest,
): Promise<ActionResult<UpdateGroupOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can update group settings.",
    };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("groups")
    .select("*")
    .eq("id", request.groupId)
    .maybeSingle();

  if (fetchErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchErr.message || "Unable to load group.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (existing.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only.",
    };
  }

  if (request.baseCurrency !== undefined) {
    const code = request.baseCurrency.trim().toUpperCase();
    if (!isValidCurrencyCode(code)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_CURRENCY",
        error: "Base currency must be a valid 3-letter ISO currency code.",
      };
    }
  }

  if (request.cycleResetDay !== undefined) {
    const day = Math.trunc(request.cycleResetDay);
    if (day < 1 || day > 28) {
      return {
        ok: false,
        status: 400,
        code: "VALIDATION_ERROR",
        error: "Cycle reset day must be between 1 and 28.",
      };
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: updateErr?.message || "Unable to update group.",
    };
  }

  return { ok: true, data: { group: updated } };
}

export async function updateGroupRatios(
  request: UpdateGroupRatiosRequest,
): Promise<ActionResult<UpdateGroupRatiosOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can update split ratios.",
    };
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        groupErr?.message || memberErr?.message || "Unable to load group data.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (existing.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only.",
    };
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
      return {
        ok: false,
        status: 400,
        code: "INVALID_RATIOS",
        error: shareCheck.message,
      };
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
      return {
        ok: false,
        status: 400,
        code: "INVALID_RATIOS",
        error: ratioCheck.message,
      };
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: updateErr?.message || "Unable to update group split mode.",
    };
  }

  return { ok: true, data: { group: updated } };
}

export async function archiveGroup(
  request: ArchiveGroupRequest,
): Promise<ActionResult<ArchiveGroupOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can manage group archive status.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("*")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupError.message || "Unable to load group details.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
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
      return {
        ok: false,
        status: 500,
        code: "SERVER_ERROR",
        error: snoozeErr?.message || "Failed to snooze lease archive prompt.",
      };
    }

    return {
      ok: true,
      data: {
        groupId: snoozed.id,
        status: snoozed.status,
        tripAutoArchiveEnabled: snoozed.trip_auto_archive_enabled,
        tripAutoArchiveDays: snoozed.trip_auto_archive_days,
        residentialLeasePromptEnabled: snoozed.residential_lease_prompt_enabled,
        leasePromptSnoozedUntil: snoozed.lease_prompt_snoozed_until,
        archivedAt: snoozed.archived_at,
      },
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: true,
      data: {
        groupId: group.id,
        status: "ARCHIVED",
        tripAutoArchiveEnabled: nextTripEnabled,
        tripAutoArchiveDays: nextTripDays,
        residentialLeasePromptEnabled: nextLeasePromptEnabled,
        leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
        archivedAt: group.archived_at,
      },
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: updateError.message || "Failed to archive split group.",
    };
  }

  return {
    ok: true,
    data: {
      groupId: group.id,
      status: "ARCHIVED",
      tripAutoArchiveEnabled: nextTripEnabled,
      tripAutoArchiveDays: nextTripDays,
      residentialLeasePromptEnabled: nextLeasePromptEnabled,
      leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
      archivedAt: nowIso,
    },
  };
}

export async function restoreGroup(
  request: RestoreGroupRequest,
): Promise<ActionResult<RestoreGroupOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can restore archived groups.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("*")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupError.message || "Unable to load group details.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status !== "ARCHIVED") {
    return {
      ok: true,
      data: {
        groupId: group.id,
        status: group.status,
        tripAutoArchiveEnabled: group.trip_auto_archive_enabled,
        tripAutoArchiveDays: group.trip_auto_archive_days,
        residentialLeasePromptEnabled: group.residential_lease_prompt_enabled,
        leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
        archivedAt: null,
      },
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: updateError.message || "Failed to restore archived group.",
    };
  }

  return {
    ok: true,
    data: {
      groupId: group.id,
      status: nextStatus,
      tripAutoArchiveEnabled: group.trip_auto_archive_enabled,
      tripAutoArchiveDays: group.trip_auto_archive_days,
      residentialLeasePromptEnabled: group.residential_lease_prompt_enabled,
      leasePromptSnoozedUntil: group.lease_prompt_snoozed_until,
      archivedAt: null,
    },
  };
}

export async function deleteGroup(
  request: DeleteGroupRequest,
): Promise<ActionResult<{ groupId: string }>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error:
        "Only active group admins can permanently delete an archived group.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, name, status, billing_cycle_anchor_day")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupError.message || "Unable to load group details.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status !== "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_NOT_ARCHIVED",
      error: "Archive the group before permanently deleting it.",
    };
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        membersErr?.message ||
        expensesErr?.message ||
        settlementsErr?.message ||
        "Unable to verify group balances before deletion.",
    };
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
    return {
      ok: false,
      status: 409,
      code: "UNSETTLED_BALANCES",
      error: `Cannot permanently delete ${group.name}: ${unsettledMemberCount} ${unsettledMemberCount === 1 ? "member still has" : "members still have"} an unsettled balance.`,
    };
  }

  const { error: deleteError } = await supabase
    .from("groups")
    .delete()
    .eq("id", group.id);

  if (deleteError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: deleteError.message || "Failed to permanently delete group.",
    };
  }

  return { ok: true, data: { groupId: group.id } };
}
