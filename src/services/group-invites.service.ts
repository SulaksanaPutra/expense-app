import type { PaginationRequest } from "@/dto/common";
import { getPaginationRange } from "@/lib/api/pagination";
import {
  createSignedInviteToken,
  verifySignedInviteToken,
} from "@/lib/security/invite-token";
import { queryGroupById, queryGroupBySlug } from "@/services/readers/groups";
import { sessionService } from "@/services/session.service";
import {
  GROUP_INVITE_STATUS,
  type Group,
  type GroupInvite,
  type GroupInviteInsert,
} from "@/types";

async function listByGroup(
  groupId: string,
  request: PaginationRequest = {},
): Promise<{ invites: GroupInvite[]; totalCount: number }> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(request);

  const { data, count } = await supabase
    .from("group_invites")
    .select("*", { count: "exact" })
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .range(from, to);

  return {
    invites: data,
    totalCount: count ?? data.length,
  };
}

async function getById(inviteId: string, groupId?: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  let query = supabase.from("group_invites").select("*").eq("id", inviteId);
  if (groupId) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

async function getByToken(token: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase.from("group_invites").select("*").eq("token", token).single();
}

async function getGroupById(groupId: string): Promise<Group> {
  const supabase = await sessionService.getClient();
  return queryGroupById(supabase, groupId);
}

async function getGroupBySlug(slug: string): Promise<Group> {
  const supabase = await sessionService.getClient();
  return queryGroupBySlug(supabase, slug);
}

async function create(payload: GroupInviteInsert): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_invites")
    .insert({
      ...payload,
      status: payload.status ?? GROUP_INVITE_STATUS.PENDING,
    })
    .select("*")
    .single();
}

async function revoke(groupId: string, inviteId: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_invites")
    .update({ status: GROUP_INVITE_STATUS.REVOKED })
    .eq("id", inviteId)
    .eq("group_id", groupId)
    .eq("status", GROUP_INVITE_STATUS.PENDING)
    .select("*")
    .single();
}

async function accept(inviteId: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_invites")
    .update({ status: GROUP_INVITE_STATUS.ACCEPTED })
    .eq("id", inviteId)
    .eq("status", GROUP_INVITE_STATUS.PENDING)
    .select("*")
    .single();
}

export const groupInvitesService = {
  listByGroup,
  getById,
  getByToken,
  getGroupById,
  getGroupBySlug,
  create,
  revoke,
  accept,
  createSignedToken: createSignedInviteToken,
  verifySignedToken: verifySignedInviteToken,
};
