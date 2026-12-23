import type { PaginationRequest } from "@/dto/common";
import { getPaginationRange } from "@/lib/api/pagination";
import { authSession } from "@/lib/auth/session";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import {
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupMember,
  type GroupMemberInsert,
  type GroupMemberUpdate,
  type MemberRole,
} from "@/types";

async function listByGroup(
  groupId: string,
  request: PaginationRequest = {},
): Promise<{ members: GroupMember[]; totalCount: number }> {
  const supabase = await authSession.getClient();
  const { from, to } = getPaginationRange(request);

  const result = await loadOptionalRecord(() =>
    supabase
      .from("group_members")
      .select("*", { count: "exact" })
      .eq("group_id", groupId)
      .order("joined_at", { ascending: true })
      .range(from, to),
  );
  const members = result?.data ?? [];

  return {
    members,
    totalCount: result?.count ?? members.length,
  };
}

async function listByGroups(groupIds: string[]): Promise<GroupMember[]> {
  const uniqueGroupIds = Array.from(new Set(groupIds.filter(Boolean)));
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .select("*")
    .in("group_id", uniqueGroupIds)
    .order("joined_at", { ascending: true });
}

async function listByUser(userId: string): Promise<GroupMember[]> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .select("*")
    .eq("user_id", userId)
    .order("joined_at", { ascending: true });
}

async function listActiveGroupIdsByUser(userId: string): Promise<string[]> {
  const supabase = await authSession.getClient();
  const rows = await supabase
    .from("group_members")
    .select("group_id, groups!inner(status)")
    .eq("user_id", userId)
    .eq("status", MEMBER_STATUS.ACTIVE)
    .eq("groups.status", GROUP_STATUS.ACTIVE);
  return Array.from(new Set(rows.map((row) => row.group_id)));
}

async function listByUserAndGroups(
  userId: string,
  groupIds: string[],
): Promise<GroupMember[]> {
  const uniqueGroupIds = Array.from(new Set(groupIds));
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .select("*")
    .eq("user_id", userId)
    .in("group_id", uniqueGroupIds);
}

async function getByGroupAndUser(
  groupId: string,
  userId: string,
): Promise<GroupMember> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .select("*")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .single();
}

async function add(payload: GroupMemberInsert): Promise<GroupMember> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .insert({
      ...payload,
      role: payload.role ?? MEMBER_ROLE.MEMBER,
      status: payload.status ?? MEMBER_STATUS.ACTIVE,
      share_percentage: payload.share_percentage ?? 0,
      share_units: payload.share_units ?? 1,
    })
    .select("*")
    .single();
}

async function updateRole(
  groupId: string,
  userId: string,
  role: MemberRole,
): Promise<GroupMember> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .update({ role })
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .select("*")
    .single();
}

async function update(
  groupId: string,
  userId: string,
  payload: GroupMemberUpdate,
): Promise<GroupMember> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .update(payload)
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .select("*")
    .single();
}

async function remove(groupId: string, userId: string): Promise<GroupMember> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .select("*")
    .single();
}

async function updateSharesBatch(
  groupId: string,
  shares: Array<{
    userId: string;
    sharePercentage: number;
    shareUnits?: number;
  }>,
): Promise<GroupMember[]> {
  const supabase = await authSession.getClient();
  const rows: GroupMemberInsert[] = shares.map((share) => ({
    group_id: groupId,
    user_id: share.userId,
    share_percentage: share.sharePercentage,
    ...(share.shareUnits !== undefined ? { share_units: share.shareUnits } : {}),
  }));
  return supabase
    .from("group_members")
    .upsert(rows, { onConflict: "group_id,user_id" })
    .select("*");
}

export const groupMembersService = {
  listByGroup,
  listByGroups,
  listByUser,
  listActiveGroupIdsByUser,
  listByUserAndGroups,
  getByGroupAndUser,
  add,
  updateRole,
  update,
  updateSharesBatch,
  remove,
};
