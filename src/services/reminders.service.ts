import { getPaginationRange } from "@/lib/pagination";
import { sessionService } from "@/services/session.service";
import type {
  ReminderLog,
  ReminderLogInsert,
  ReminderLogUpdate,
} from "@/types";

async function list(
  request: {
    groupId?: string;
    creditorId?: string;
    sentAfterIso?: string;
    page?: number;
    pageSize?: number;
    cursor?: string;
  } = {},
): Promise<{ logs: ReminderLog[]; totalCount: number }> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(request);

  let query = supabase
    .from("reminder_logs")
    .select("*", { count: "exact" })
    .order("sent_at", { ascending: false });

  if (request.groupId) {
    query = query.eq("group_id", request.groupId);
  }
  if (request.creditorId) {
    query = query.eq("creditor_id", request.creditorId);
  }
  if (request.sentAfterIso) {
    query = query.gte("sent_at", request.sentAfterIso);
  }

  const { data, count } = await query.range(from, to);
  return {
    logs: data,
    totalCount: count ?? data.length,
  };
}

async function getById(reminderId: string): Promise<ReminderLog> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("reminder_logs")
    .select("*")
    .eq("id", reminderId)
    .single();
}

async function create(payload: ReminderLogInsert): Promise<ReminderLog> {
  const supabase = await sessionService.getClient();
  const record: ReminderLogInsert = {
    ...payload,
    id: payload.id ?? crypto.randomUUID(),
    sent_at: payload.sent_at ?? new Date().toISOString(),
  };

  return supabase
    .from("reminder_logs")
    .insert(record)
    .select("*")
    .single();
}

async function createBatch(
  payloads: ReminderLogInsert[],
): Promise<ReminderLog[]> {
  const supabase = await sessionService.getClient();
  const records: ReminderLogInsert[] = payloads.map((payload) => ({
    ...payload,
    id: payload.id ?? crypto.randomUUID(),
    sent_at: payload.sent_at ?? new Date().toISOString(),
  }));

  return supabase.from("reminder_logs").insert(records).select("*");
}

async function update(
  reminderId: string,
  creditorId: string,
  payload: ReminderLogUpdate,
): Promise<ReminderLog> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("reminder_logs")
    .update(payload)
    .eq("id", reminderId)
    .eq("creditor_id", creditorId)
    .select("*")
    .single();
}

async function remove(
  reminderId: string,
  creditorId: string,
): Promise<ReminderLog> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("reminder_logs")
    .delete()
    .eq("id", reminderId)
    .eq("creditor_id", creditorId)
    .select("*")
    .single();
}

export const remindersService = {
  list,
  getById,
  create,
  createBatch,
  update,
  remove,
};
