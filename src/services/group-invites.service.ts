import type { PaginationRequest } from "@/dto/common";
import { getPaginationRange } from "@/lib/api/pagination";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import {
  createSignedInviteToken,
  verifySignedInviteToken,
} from "@/lib/security/invite-token";
import { authSession } from "@/lib/auth/session";
import {
  GROUP_INVITE_STATUS,
  type GroupInvite,
  type GroupInviteInsert,
} from "@/types";

async function listByGroup(
  groupId: string,
  request: PaginationRequest = {},
): Promise<{ invites: GroupInvite[]; totalCount: number }> {
  const supabase = await authSession.getClient();
  const { from, to } = getPaginationRange(request);

  const result = await loadOptionalRecord(() =>
    supabase
      .from("group_invites")
      .select("*", { count: "exact" })
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .range(from, to),
  );
  const invites = result?.data ?? [];

  return {
    invites,
    totalCount: result?.count ?? invites.length,
  };
}

async function getById(
  inviteId: string,
  groupId?: string,
): Promise<GroupInvite> {
  const supabase = await authSession.getClient();
  let query = supabase.from("group_invites").select("*").eq("id", inviteId);
  if (groupId) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

async function getByToken(token: string): Promise<GroupInvite> {
  const supabase = await authSession.getClient();
  return supabase.from("group_invites").select("*").eq("token", token).single();
}

async function create(payload: GroupInviteInsert): Promise<GroupInvite> {
  const supabase = await authSession.getClient();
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
  const supabase = await authSession.getClient();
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
  const supabase = await authSession.getClient();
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
  create,
  revoke,
  accept,
  createSignedToken: createSignedInviteToken,
  verifySignedToken: verifySignedInviteToken,
};
