import { RecordNotFoundError } from "@/lib/errors";
import { getPaginationRange } from "@/lib/api/pagination";
import { sessionService } from "@/services/session.service";
import {
  COMMON_DB_COUNT,
  COMMON_DB_SELECT,
  REMINDERS_COLUMN,
  REMINDERS_TABLE,
  type GroupDebt,
  type ReminderLog,
  type ReminderLogInsert,
  type ReminderLogUpdate,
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
    .from(REMINDERS_TABLE.REMINDER_LOGS)
    .select(COMMON_DB_SELECT.ALL, { count: COMMON_DB_COUNT.EXACT })
    .order(REMINDERS_COLUMN.SENT_AT, { ascending: false });

  if (request.groupId) {
    query = query.eq(REMINDERS_COLUMN.GROUP_ID, request.groupId);
  }
  if (request.creditorId) {
    query = query.eq(REMINDERS_COLUMN.CREDITOR_ID, request.creditorId);
  }
  if (request.sentAfterIso) {
    query = query.gte(REMINDERS_COLUMN.SENT_AT, request.sentAfterIso);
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
    .from(REMINDERS_TABLE.REMINDER_LOGS)
    .select(COMMON_DB_SELECT.ALL)
    .eq(REMINDERS_COLUMN.ID, reminderId)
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
    .from(REMINDERS_TABLE.REMINDER_LOGS)
    .insert(record)
    .select(COMMON_DB_SELECT.ALL)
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

  return supabase
    .from(REMINDERS_TABLE.REMINDER_LOGS)
    .insert(records)
    .select(COMMON_DB_SELECT.ALL);
}

async function update(
  reminderId: string,
  creditorId: string,
  payload: ReminderLogUpdate,
): Promise<ReminderLog> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(REMINDERS_TABLE.REMINDER_LOGS)
    .update(payload)
    .eq(REMINDERS_COLUMN.ID, reminderId)
    .eq(REMINDERS_COLUMN.CREDITOR_ID, creditorId)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}

async function remove(
  reminderId: string,
  creditorId: string,
): Promise<ReminderLog> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(REMINDERS_TABLE.REMINDER_LOGS)
    .delete()
    .eq(REMINDERS_COLUMN.ID, reminderId)
    .eq(REMINDERS_COLUMN.CREDITOR_ID, creditorId)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}

async function listRecentForCooldown(request: {
  groupId?: string;
  creditorId?: string;
  sentAfterIso?: string;
  page?: number;
  pageSize?: number;
}): Promise<ReminderLog[]> {
  try {
    const output = await list(request);
    return output.logs;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return [];
    }
    throw err;
  }
}

async function findGroupDebtsByGroups(
  groupIds: string[],
): Promise<GroupDebt[]> {
  const uniqueIds = Array.from(new Set(groupIds));
  const supabase = await sessionService.getClient();
  try {
    return await supabase
      .from("group_debts")
      .select("*")
      .in("group_id", uniqueIds)
      .order("amount_cents", { ascending: false });
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return [];
    }
    throw err;
  }
}

export const remindersService = {
  list,
  listRecentForCooldown,
  findGroupDebtsByGroups,
  getById,
  create,
  createBatch,
  update,
  remove,
};
