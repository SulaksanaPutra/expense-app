import { randomUUID } from "node:crypto";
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
import { formatMinorUnits } from "@/utils/money";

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

async function rebalanceRemainingActiveMembers(params: {
  supabase: RequestSupabaseClient;
  groupId: string;
  currentStatus: GroupStatus;
  defaultSplitMode: SplitMode;
  remainingActiveMembers: readonly GroupMember[];
}): Promise<{
  nextGroupStatus: GroupStatus;
  updatedShares: Map<string, number>;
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
    return { nextGroupStatus, updatedShares };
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
        throw new InternalServerError(
          error.message || "Failed to recalculate equal member shares.",
          "SERVER_ERROR",
        );
      }
    }
    return { nextGroupStatus, updatedShares };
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

  return { nextGroupStatus, updatedShares };
}

async function fetchGroupBalances(
  supabase: RequestSupabaseClient,
  groupId: string,
): Promise<{
  members: GroupMember[];
  netBalanceByUser: Map<string, number>;
}> {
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
    throw new InternalServerError(
      membersErr?.message ||
        expensesErr?.message ||
        settlementsErr?.message ||
        "Unable to compute member balances.",
      "SERVER_ERROR",
    );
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

  return { members, netBalanceByUser };
}

export async function listGroupMembers(
  groupId: string,
): Promise<{ members: GroupMember[] }> {
  const { supabase, memberships } = await resolveAuthContext();
  const isMember = memberships.some((m) => m.group_id === groupId);
  if (!isMember) {
    throw new ForbiddenError(
      "You do not have access to this group's members.",
    );
  }

  const { data: rows, error } = await supabase
    .from("group_members")
    .select("*")
    .eq("group_id", groupId)
    .order("joined_at", { ascending: true });

  if (error) {
    throw new InternalServerError(
      error.message || "Unable to load group members.",
      "SERVER_ERROR",
    );
  }

  return { members: rows ?? [] };
}

export async function createGroupGuest(
  request: CreateGroupGuestRequest,
): Promise<CreateGroupGuestOutput> {
  const { supabase, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    throw new ForbiddenError(
      "Only active group members can add guest members.",
    );
  }

  const fullName = request.name?.trim() ?? "";
  if (!fullName) {
    throw new ValidationError("Guest name is required.");
  }

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    throw new InternalServerError(
      groupErr.message || "Unable to verify group status.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are read-only.",
      "GROUP_ARCHIVED",
    );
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
    throw new InternalServerError(
      insertErr?.message || "Unable to add guest member.",
      "SERVER_ERROR",
    );
  }

  return {
    member,
    fullName,
    isGuest: true,
  };
}

export async function claimGroupGuest(
  request: ClaimGroupGuestRequest,
): Promise<ClaimGroupGuestOutput> {
  const { supabase, userId } = await resolveAuthContext();

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    throw new InternalServerError(
      groupErr.message || "Unable to verify group.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are read-only.",
      "GROUP_ARCHIVED",
    );
  }

  const { data: guestRow, error: guestErr } = await supabase
    .from("group_members")
    .select("*")
    .eq("group_id", request.groupId)
    .eq("user_id", request.guestUserId)
    .maybeSingle();

  if (guestErr) {
    throw new InternalServerError(
      guestErr.message || "Unable to load guest membership.",
      "SERVER_ERROR",
    );
  }

  if (!guestRow) {
    throw new NotFoundError("Guest member not found in this group.");
  }

  const { error: claimErr } = await supabase
    .from("group_members")
    .update({ user_id: userId })
    .eq("group_id", request.groupId)
    .eq("user_id", request.guestUserId);

  if (claimErr) {
    throw new InternalServerError(
      claimErr.message || "Unable to claim guest membership.",
      "SERVER_ERROR",
    );
  }

  return {
    groupId: request.groupId,
    guestUserId: request.guestUserId,
  };
}

export async function leaveGroup(
  request: LeaveGroupRequest,
): Promise<LeaveGroupOutput> {
  const { supabase, userId } = await resolveAuthContext();

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, name, status, base_currency, default_split_mode")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    throw new InternalServerError(
      groupError.message || "Unable to load split group.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are read-only and memberships cannot be altered.",
      "GROUP_ARCHIVED",
    );
  }

  const ledger = await fetchGroupBalances(supabase, group.id);
  const selfMember = ledger.members.find((m) => m.user_id === userId);
  if (!selfMember) {
    throw new ForbiddenError(
      "You are not a member of this split group.",
      "NOT_MEMBER",
    );
  }

  const netBalanceCents = ledger.netBalanceByUser.get(userId) ?? 0;
  if (netBalanceCents !== 0) {
    const absFormatted = formatMinorUnits(
      Math.abs(netBalanceCents),
      group.base_currency,
    );
    throw new ConflictError(
      `Cannot leave ${group.name} while you have an unpaid balance of ${absFormatted}. Settle all balances to zero first.`,
      "UNSETTLED_BALANCE",
    );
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
      throw new InternalServerError(
        promoteError.message ||
          "Unable to promote a successor Admin before leaving.",
        "SERVER_ERROR",
      );
    }
  }

  const { error: deleteError } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", group.id)
    .eq("user_id", userId);

  if (deleteError) {
    throw new InternalServerError(
      deleteError.message || "Unable to leave split group.",
      "SERVER_ERROR",
    );
  }

  const rebalanced = await rebalanceRemainingActiveMembers({
    supabase,
    groupId: group.id,
    currentStatus: group.status,
    defaultSplitMode: group.default_split_mode,
    remainingActiveMembers,
  });

  return {
    groupId: group.id,
    groupName: group.name,
    groupStatus: rebalanced.nextGroupStatus,
    remainingActiveCount: remainingActiveMembers.length,
  };
}

export async function removeGroupMember(
  request: RemoveGroupMemberRequest,
): Promise<RemoveGroupMemberOutput> {
  const { supabase, userId } = await resolveAuthContext();
  if (userId === request.targetUserId) {
    throw new BadRequestError(
      "Use Leave Group to depart from a group yourself.",
      "SELF_REMOVE_USE_LEAVE",
    );
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, name, status, base_currency, default_split_mode")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupError) {
    throw new InternalServerError(
      groupError.message || "Unable to load split group.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  const ledger = await fetchGroupBalances(supabase, group.id);
  const actorMember = ledger.members.find((m) => m.user_id === userId);
  if (
    !actorMember ||
    actorMember.status !== "ACTIVE" ||
    actorMember.role !== "ADMIN"
  ) {
    throw new ForbiddenError("Only active group admins can remove members.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are read-only and members cannot be removed.",
      "GROUP_ARCHIVED",
    );
  }

  const targetMember = ledger.members.find(
    (m) => m.user_id === request.targetUserId,
  );
  if (!targetMember) {
    throw new NotFoundError("Target member not found in this group.");
  }

  const netBalanceCents =
    ledger.netBalanceByUser.get(request.targetUserId) ?? 0;

  if (targetMember.status === "FORMER_MEMBER" && netBalanceCents !== 0) {
    throw new ConflictError(
      "This former member still has an unsettled balance and must remain in FORMER_MEMBER status until settled.",
      "UNSETTLED_BALANCE",
    );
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
      throw new InternalServerError(
        updateError.message ||
          "Unable to transition member to FORMER_MEMBER.",
        "SERVER_ERROR",
      );
    }
  } else {
    transition = "REMOVED";
    const { error: deleteError } = await supabase
      .from("group_members")
      .delete()
      .eq("group_id", group.id)
      .eq("user_id", request.targetUserId);

    if (deleteError) {
      throw new InternalServerError(
        deleteError.message || "Unable to remove member from group.",
        "SERVER_ERROR",
      );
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
    groupId: group.id,
    targetUserId: request.targetUserId,
    transition,
    netBalanceCents,
    groupStatus: rebalanced.nextGroupStatus,
    memberShares,
  };
}
