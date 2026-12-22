import type { PaginationRequest } from "@/dto/common";
import type { ListGroupsOutput, ListGroupsRequest } from "@/dto/groups";
import { getPaginationRange } from "@/lib/api/pagination";
import { authSession } from "@/lib/auth/session";
import { RecordNotFoundError } from "@/lib/errors";
import {
  COMMON_CHAR,
  COMMON_POSTGREST_FILTER,
  GROUP_COLUMN,
  GROUP_STATUS,
  type Group,
  type GroupMember,
  type GroupMemberUpdate,
  type GroupStatus,
  type GroupUpdate,
} from "@/types";

async function list(
  request: ListGroupsRequest & PaginationRequest = {},
): Promise<ListGroupsOutput & { totalCount: number }> {
  const supabase = await authSession.getClient();
  const { from, to } = getPaginationRange(request);

  let query = supabase
    .from("groups")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: true });

  if (request.status) {
    query = query.eq("status", request.status);
  }

  const rawSearch = request.q?.trim();
  if (rawSearch) {
    const cleaned = rawSearch.replace(/[%_\\,()"]/g, COMMON_CHAR.SPACE).trim();
    if (!cleaned) {
      throw new RecordNotFoundError();
    }
    const pattern =
      COMMON_POSTGREST_FILTER.ILIKE_PREFIX +
      cleaned +
      COMMON_POSTGREST_FILTER.ILIKE_SUFFIX;
    query = query.or(
      [GROUP_COLUMN.NAME + pattern, GROUP_COLUMN.SLUG + pattern].join(
        COMMON_POSTGREST_FILTER.OR_SEPARATOR,
      ),
    );
  }

  const { data, count } = await query.range(from, to);
  return {
    groups: data,
    totalCount: count ?? data.length,
  };
}

async function getById(groupId: string): Promise<Group> {
  const supabase = await authSession.getClient();
  return supabase.from("groups").select("*").eq("id", groupId).single();
}

async function getBySlug(slug: string): Promise<Group> {
  const supabase = await authSession.getClient();
  return supabase.from("groups").select("*").eq("slug", slug).single();
}

async function listByIds(groupIds: string[]): Promise<Group[]> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  const supabase = await authSession.getClient();
  return supabase
    .from("groups")
    .select("*")
    .in("id", uniqueIds)
    .order("created_at", { ascending: true });
}

async function update(groupId: string, payload: GroupUpdate): Promise<Group> {
  const supabase = await authSession.getClient();
  return supabase
    .from("groups")
    .update({
      ...payload,
      updated_at: new Date().toISOString(),
    })
    .eq("id", groupId)
    .select("*")
    .single();
}

async function archive(
  groupId: string,
  archivedBy: string,
  options?: {
    tripAutoArchiveEnabled?: boolean;
    tripAutoArchiveDays?: number;
    residentialLeasePromptEnabled?: boolean;
    leasePromptSnoozedUntil?: string | null;
  },
): Promise<Group> {
  const supabase = await authSession.getClient();
  const nowIso = new Date().toISOString();
  const payload: GroupUpdate = {
    status: GROUP_STATUS.ARCHIVED,
    archived_at: nowIso,
    archived_by: archivedBy,
    updated_at: nowIso,
    ...(options?.tripAutoArchiveEnabled !== undefined
      ? { trip_auto_archive_enabled: options.tripAutoArchiveEnabled }
      : {}),
    ...(options?.tripAutoArchiveDays !== undefined
      ? { trip_auto_archive_days: options.tripAutoArchiveDays }
      : {}),
    ...(options?.residentialLeasePromptEnabled !== undefined
      ? {
          residential_lease_prompt_enabled:
            options.residentialLeasePromptEnabled,
        }
      : {}),
    ...(options?.leasePromptSnoozedUntil !== undefined
      ? { lease_prompt_snoozed_until: options.leasePromptSnoozedUntil }
      : {}),
  };

  return supabase
    .from("groups")
    .update(payload)
    .eq("id", groupId)
    .select("*")
    .single();
}

async function restore(
  groupId: string,
  nextStatus: GroupStatus = GROUP_STATUS.ACTIVE,
): Promise<Group> {
  const supabase = await authSession.getClient();
  return supabase
    .from("groups")
    .update({
      status: nextStatus,
      archived_at: null,
      archived_by: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", groupId)
    .select("*")
    .single();
}

async function remove(groupId: string): Promise<Group> {
  const supabase = await authSession.getClient();
  return supabase
    .from("groups")
    .delete()
    .eq("id", groupId)
    .select("*")
    .single();
}

async function updateMemberShares(
  groupId: string,
  shares: Array<{
    userId: string;
    sharePercentage: number;
    shareUnits?: number;
  }>,
): Promise<GroupMember[]> {
  const supabase = await authSession.getClient();
  const updated: GroupMember[] = [];
  for (const share of shares) {
    const patch: GroupMemberUpdate = {
      share_percentage: share.sharePercentage,
      ...(share.shareUnits !== undefined
        ? { share_units: share.shareUnits }
        : {}),
    };
    const row = await supabase
      .from("group_members")
      .update(patch)
      .eq("group_id", groupId)
      .eq("user_id", share.userId)
      .select("*")
      .single();
    updated.push(row);
  }
  return updated;
}

export const groupsService = {
  list,
  getById,
  getBySlug,
  listByIds,
  update,
  updateMemberShares,
  archive,
  restore,
  remove,
};
