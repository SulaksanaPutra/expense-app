import { RecordNotFoundError } from "@/lib/errors";
import type { PaginationRequest } from "@/dto/common";
import type { ListGroupsOutput, ListGroupsRequest } from "@/dto/groups";
import { getPaginationRange } from "@/lib/pagination";
import { sessionService } from "@/services/session.service";
import { GROUP_STATUS, type Group, type GroupStatus, type GroupUpdate } from "@/types";

async function list(
  request: ListGroupsRequest & PaginationRequest = {},
): Promise<ListGroupsOutput & { totalCount: number }> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(request);

  let query = supabase
    .from("groups")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: true });

  if (request.status) {
    query = query.eq("status", request.status);
  }

  const { data, count } = await query.range(from, to);
  return {
    groups: data,
    totalCount: count ?? data.length,
  };
}

async function getById(groupId: string): Promise<Group> {
  const supabase = await sessionService.getClient();
  return supabase.from("groups").select("*").eq("id", groupId).single();
}

async function getBySlug(slug: string): Promise<Group> {
  const supabase = await sessionService.getClient();
  return supabase.from("groups").select("*").eq("slug", slug).single();
}

async function listByIds(groupIds: string[]): Promise<Group[]> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  const supabase = await sessionService.getClient();
  return supabase
    .from("groups")
    .select("*")
    .in("id", uniqueIds)
    .order("created_at", { ascending: true });
}

async function update(groupId: string, payload: GroupUpdate): Promise<Group> {
  const supabase = await sessionService.getClient();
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
  const supabase = await sessionService.getClient();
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
      ? { residential_lease_prompt_enabled: options.residentialLeasePromptEnabled }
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
  const supabase = await sessionService.getClient();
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
  const supabase = await sessionService.getClient();
  return supabase
    .from("groups")
    .delete()
    .eq("id", groupId)
    .select("*")
    .single();
}

async function hasLedgerEntries(groupId: string): Promise<boolean> {
  const supabase = await sessionService.getClient();
  try {
    const expenses = await supabase
      .from("expenses")
      .select("id")
      .eq("group_id", groupId)
      .is("deleted_at", null)
      .limit(1);
    if (expenses.length > 0) {
      return true;
    }
  } catch (err) {
    if (!(err instanceof RecordNotFoundError)) {
      throw err;
    }
  }
  try {
    const settlements = await supabase
      .from("settlements")
      .select("id")
      .eq("group_id", groupId)
      .limit(1);
    return settlements.length > 0;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return false;
    }
    throw err;
  }
}

export const groupsService = {
  list,
  getById,
  getBySlug,
  listByIds,
  hasLedgerEntries,
  update,
  archive,
  restore,
  remove,
};
