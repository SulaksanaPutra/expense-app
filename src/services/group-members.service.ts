import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/dto/common";
import type {
  ClaimGroupGuestOutput,
  ClaimGroupGuestRequest,
  CreateGroupGuestOutput,
  CreateGroupGuestRequest,
  LeaveGroupOutput,
  LeaveGroupRequest,
  RemoveGroupMemberOutput,
  RemoveGroupMemberRequest,
} from "@/dto/group-members";
import { computeGroupMemberNetBalances } from "@/services/engines/debt-simplification";
import { computeEqualSharePercentages } from "@/services/engines/split-engine";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type {
  GroupMember,
  GroupStatus,
  MemberStatus,
  SplitBreakdownItem,
  SplitMode,
} from "@/types";
import type { Database } from "@/types/database";
import { formatMinorUnits } from "@/utils/money";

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

async function rebalanceRemainingActiveMembers(params: {
  supabase: SupabaseClient<Database>;
  groupId: string;
  currentStatus: GroupStatus;
  defaultSplitMode: SplitMode;
  remainingActiveMembers: readonly GroupMember[];
}): Promise<{
  ok: boolean;
  nextGroupStatus: GroupStatus;
  updatedShares: Map<string, number>;
  errorMessage?: string;
}> {
  const {
    supabase,
    groupId,
    currentStatus,
    defaultSplitMode,
    remainingActiveMembers,
  } = params;

  const updatedShares = new Map<string, number>();
  let nextGroupStatus: GroupStatus = currentStatus;

  if (remainingActiveMembers.length === 0) {
    return { ok: true, nextGroupStatus, updatedShares };
  }

  if (defaultSplitMode === "EQUAL") {
    const equalShares = computeEqualSharePercentages(
      remainingActiveMembers.map((m) => m.user_id),
    );
    for (const member of remainingActiveMembers) {
      const nextShare = equalShares.get(member.user_id) ?? 0;
      updatedShares.set(member.user_id, nextShare);
      const { error } = await supabase
        .from("group_members")
        .update({ share_percentage: nextShare })
        .eq("group_id", groupId)
        .eq("user_id", member.user_id);
      if (error) {
        return {
          ok: false,
          nextGroupStatus,
          updatedShares,
          errorMessage:
            error.message || "Failed to recalculate equal member shares.",
        };
      }
    }
    return { ok: true, nextGroupStatus, updatedShares };
  }

  let totalBps = 0;
  for (const member of remainingActiveMembers) {
    const share = Number(member.share_percentage ?? 0);
    updatedShares.set(member.user_id, share);
    totalBps += Math.round(share * 100);
  }

  if (totalBps !== 10_000 && currentStatus === "ACTIVE") {
    nextGroupStatus = "NEEDS_RATIO_UPDATE";
  } else if (totalBps === 10_000 && currentStatus === "NEEDS_RATIO_UPDATE") {
    nextGroupStatus = "ACTIVE";
  }

  return { ok: true, nextGroupStatus, updatedShares };
}

async function fetchGroupBalances(
  supabase: SupabaseClient<Database>,
  groupId: string,
): Promise<
  | {
      ok: true;
      members: GroupMember[];
      netBalanceByUser: Map<string, number>;
    }
  | { ok: false; message: string }
> {
  const [
    { data: memberRows, error: membersErr },
    { data: expenseRows, error: expensesErr },
    { data: settlementRows, error: settlementsErr },
  ] = await Promise.all([
    supabase
      .from("group_members")
      .select("*")
      .eq("group_id", groupId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("expenses")
      .select("group_id, paid_by, amount_cents, split_breakdown, deleted_at")
      .eq("group_id", groupId)
      .is("deleted_at", null),
    supabase
      .from("settlements")
      .select("group_id, payer_id, recipient_id, amount_cents, status")
      .eq("group_id", groupId),
  ]);

  if (membersErr || expensesErr || settlementsErr) {
    return {
      ok: false,
      message:
        membersErr?.message ||
        expensesErr?.message ||
        settlementsErr?.message ||
        "Unable to compute member balances.",
    };
  }

  const members = memberRows ?? [];
  const normalizedExpenses = (expenseRows ?? []).map((row) => ({
    group_id: row.group_id,
    paid_by: row.paid_by,
    amount_cents: row.amount_cents,
    split_breakdown: Array.isArray(row.split_breakdown)
      ? (row.split_breakdown as SplitBreakdownItem[])
      : [],
    deleted_at: row.deleted_at,
  }));

  const netBalanceByUser = computeGroupMemberNetBalances({
    groupId,
    memberIds: members.map((m) => m.user_id),
    expenses: normalizedExpenses,
    settlements: settlementRows ?? [],
  });

  return { ok: true, members, netBalanceByUser };
}

export async function listGroupMembers(
  groupId: string,
): Promise<ActionResult<{ members: GroupMember[] }>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const isMember = memberships.some((m) => m.group_id === groupId);
  if (!isMember) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "You do not have access to this group's members.",
    };
  }

  const { data: rows, error } = await supabase
    .from("group_members")
    .select("*")
    .eq("group_id", groupId)
    .order("joined_at", { ascending: true });

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to load group members.",
    };
  }

  return { ok: true, data: { members: rows ?? [] } };
}

export async function createGroupGuest(
  request: CreateGroupGuestRequest,
): Promise<ActionResult<CreateGroupGuestOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group members can add guest members.",
    };
  }

  const fullName = request.name?.trim() ?? "";
  if (!fullName) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Guest name is required.",
    };
  }

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupErr.message || "Unable to verify group status.",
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

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only.",
    };
  }

  const guestUserId = randomUUID();
  const { data: member, error: insertErr } = await supabase
    .from("group_members")
    .insert({
      group_id: request.groupId,
      user_id: guestUserId,
      role: "MEMBER",
      status: "ACTIVE",
      share_percentage: 0,
      share_units: 1,
    })
    .select("*")
    .single();

  if (insertErr || !member) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: insertErr?.message || "Unable to add guest member.",
    };
  }

  return {
    ok: true,
    data: {
      member,
      fullName,
      isGuest: true,
    },
  };
}

export async function claimGroupGuest(
  request: ClaimGroupGuestRequest,
): Promise<ActionResult<ClaimGroupGuestOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId } = auth.ctx;

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupErr.message || "Unable to verify group.",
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

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only.",
    };
  }

  const { data: guestRow, error: guestErr } = await supabase
    .from("group_members")
    .select("*")
    .eq("group_id", request.groupId)
    .eq("user_id", request.guestUserId)
    .maybeSingle();

  if (guestErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: guestErr.message || "Unable to load guest membership.",
    };
  }

  if (!guestRow) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Guest member not found in this group.",
    };
  }

  const { error: claimErr } = await supabase
    .from("group_members")
    .update({ user_id: userId })
    .eq("group_id", request.groupId)
    .eq("user_id", request.guestUserId);

  if (claimErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: claimErr.message || "Unable to claim guest membership.",
    };
  }

  return {
    ok: true,
    data: {
      groupId: request.groupId,
      guestUserId: request.guestUserId,
    },
  };
}

export async function leaveGroup(
  request: LeaveGroupRequest,
): Promise<ActionResult<LeaveGroupOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId } = auth.ctx;

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, name, status, base_currency, default_split_mode")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupError.message || "Unable to load split group.",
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

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error:
        "Archived groups are read-only and memberships cannot be altered.",
    };
  }

  const ledger = await fetchGroupBalances(supabase, group.id);
  if (!ledger.ok) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: ledger.message,
    };
  }

  const selfMember = ledger.members.find((m) => m.user_id === userId);
  if (!selfMember) {
    return {
      ok: false,
      status: 403,
      code: "NOT_MEMBER",
      error: "You are not a member of this split group.",
    };
  }

  const netBalanceCents = ledger.netBalanceByUser.get(userId) ?? 0;
  if (netBalanceCents !== 0) {
    const absFormatted = formatMinorUnits(
      Math.abs(netBalanceCents),
      group.base_currency,
    );
    return {
      ok: false,
      status: 409,
      code: "UNSETTLED_BALANCE",
      error: `Cannot leave ${group.name} while you have an unpaid balance of ${absFormatted}. Settle all balances to zero first.`,
    };
  }

  const remainingActiveMembers = ledger.members.filter(
    (m) => m.user_id !== userId && m.status === "ACTIVE",
  );
  const remainingActiveAdmins = remainingActiveMembers.filter(
    (m) => m.role === "ADMIN",
  );

  if (
    selfMember.role === "ADMIN" &&
    remainingActiveMembers.length > 0 &&
    remainingActiveAdmins.length === 0
  ) {
    const successor = remainingActiveMembers[0];
    const { error: promoteError } = await supabase
      .from("group_members")
      .update({ role: "ADMIN" })
      .eq("group_id", group.id)
      .eq("user_id", successor.user_id);

    if (promoteError) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_ERROR",
        error:
          promoteError.message ||
          "Unable to promote a successor Admin before leaving.",
      };
    }
  }

  const { error: deleteError } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", group.id)
    .eq("user_id", userId);

  if (deleteError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: deleteError.message || "Unable to leave split group.",
    };
  }

  const rebalanced = await rebalanceRemainingActiveMembers({
    supabase,
    groupId: group.id,
    currentStatus: group.status,
    defaultSplitMode: group.default_split_mode,
    remainingActiveMembers,
  });

  if (!rebalanced.ok) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        rebalanced.errorMessage || "Unable to update member split shares.",
    };
  }

  return {
    ok: true,
    data: {
      groupId: group.id,
      groupName: group.name,
      groupStatus: rebalanced.nextGroupStatus,
      remainingActiveCount: remainingActiveMembers.length,
    },
  };
}

export async function removeGroupMember(
  request: RemoveGroupMemberRequest,
): Promise<ActionResult<RemoveGroupMemberOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId } = auth.ctx;
  if (userId === request.targetUserId) {
    return {
      ok: false,
      status: 400,
      code: "SELF_REMOVE_USE_LEAVE",
      error: "Use Leave Group to depart from a group yourself.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, name, status, base_currency, default_split_mode")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupError.message || "Unable to load split group.",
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

  const ledger = await fetchGroupBalances(supabase, group.id);
  if (!ledger.ok) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: ledger.message,
    };
  }

  const actorMember = ledger.members.find((m) => m.user_id === userId);
  if (
    !actorMember ||
    actorMember.status !== "ACTIVE" ||
    actorMember.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can remove members.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only and members cannot be removed.",
    };
  }

  const targetMember = ledger.members.find(
    (m) => m.user_id === request.targetUserId,
  );
  if (!targetMember) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Target member not found in this group.",
    };
  }

  const netBalanceCents =
    ledger.netBalanceByUser.get(request.targetUserId) ?? 0;

  if (targetMember.status === "FORMER_MEMBER" && netBalanceCents !== 0) {
    return {
      ok: false,
      status: 409,
      code: "UNSETTLED_BALANCE",
      error:
        "This former member still has an unsettled balance and must remain in FORMER_MEMBER status until settled.",
    };
  }

  let transition: "FORMER_MEMBER" | "REMOVED";
  if (netBalanceCents !== 0) {
    transition = "FORMER_MEMBER";
    const { error: updateError } = await supabase
      .from("group_members")
      .update({
        status: "FORMER_MEMBER",
        role: "MEMBER",
        share_percentage: 0,
      })
      .eq("group_id", group.id)
      .eq("user_id", request.targetUserId);

    if (updateError) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_ERROR",
        error:
          updateError.message ||
          "Unable to transition member to FORMER_MEMBER.",
      };
    }
  } else {
    transition = "REMOVED";
    const { error: deleteError } = await supabase
      .from("group_members")
      .delete()
      .eq("group_id", group.id)
      .eq("user_id", request.targetUserId);

    if (deleteError) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_ERROR",
        error: deleteError.message || "Unable to remove member from group.",
      };
    }
  }

  const remainingActiveMembers = ledger.members.filter(
    (m) => m.user_id !== request.targetUserId && m.status === "ACTIVE",
  );

  const rebalanced = await rebalanceRemainingActiveMembers({
    supabase,
    groupId: group.id,
    currentStatus: group.status,
    defaultSplitMode: group.default_split_mode,
    remainingActiveMembers,
  });

  if (!rebalanced.ok) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        rebalanced.errorMessage || "Unable to update member split shares.",
    };
  }

  const memberShares: Array<{
    userId: string;
    status: MemberStatus;
    sharePercentage: number;
  }> = remainingActiveMembers.map((m) => ({
    userId: m.user_id,
    status: "ACTIVE" as MemberStatus,
    sharePercentage:
      rebalanced.updatedShares.get(m.user_id) ?? Number(m.share_percentage),
  }));

  if (transition === "FORMER_MEMBER") {
    memberShares.push({
      userId: request.targetUserId,
      status: "FORMER_MEMBER",
      sharePercentage: 0,
    });
  }

  return {
    ok: true,
    data: {
      groupId: group.id,
      targetUserId: request.targetUserId,
      transition,
      netBalanceCents,
      groupStatus: rebalanced.nextGroupStatus,
      memberShares,
    },
  };
}
