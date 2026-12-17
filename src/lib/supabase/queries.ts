import {
  COMMON_DB_SELECT,
  EXPENSE_TABLE,
  NOTIFICATIONS_COLUMN,
  NOTIFICATIONS_SELECT,
  NOTIFICATIONS_TABLE,
  REPORT_TEMPLATE_COLUMN,
  REPORT_TEMPLATE_TABLE,
  USER_SETTINGS_COLUMN,
  USER_SETTINGS_TABLE,
  USERS_COLUMN,
  USERS_TABLE,
  type Expense,
  type Group,
  type GroupBalance,
  type GroupDebt,
  type GroupMember,
  type GroupSetting,
  type Notification,
  type ReportTemplate,
  type ReportTemplateUpdate,
  type Settlement,
  type SettlementHandle,
  type User,
  type UserSetting,
} from "@/types";
import type { createWrappedClient } from "./server";

export async function queryGroups(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  limit?: number,
): Promise<Group[]> {
  let query = supabase
    .from("groups")
    .select("*")
    .order("created_at", { ascending: true });
  if (limit !== undefined) {
    query = query.limit(limit);
  }
  return query;
}

export async function queryGroupById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
): Promise<Group> {
  return supabase.from("groups").select("*").eq("id", groupId).single();
}

export async function queryGroupBySlug(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  slug: string,
): Promise<Group> {
  return supabase.from("groups").select("*").eq("slug", slug).single();
}

export async function queryGroupsByIds(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupIds: string[],
): Promise<Group[]> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  return supabase
    .from("groups")
    .select("*")
    .in("id", uniqueIds)
    .order("created_at", { ascending: true });
}

export async function queryGroupSettingsByGroup(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
): Promise<GroupSetting> {
  return supabase
    .from("group_settings")
    .select("*")
    .eq("group_id", groupId)
    .single();
}

export async function queryGroupMembersByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<GroupMember[]> {
  return supabase
    .from("group_members")
    .select("*")
    .eq("user_id", userId)
    .order("joined_at", { ascending: true });
}

export async function queryGroupMembersByGroup(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
  limit?: number,
): Promise<GroupMember[]> {
  let query = supabase
    .from("group_members")
    .select("*")
    .eq("group_id", groupId)
    .order("joined_at", { ascending: true });
  if (limit !== undefined) {
    query = query.limit(limit);
  }
  return query;
}

export async function queryGroupBalancesByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<GroupBalance[]> {
  return supabase
    .from("group_balances")
    .select("*")
    .eq("user_id", userId)
    .order("group_id", { ascending: true });
}

export async function queryGroupDebtsByGroups(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupIds: string[],
): Promise<GroupDebt[]> {
  const uniqueIds = Array.from(new Set(groupIds));
  return supabase
    .from("group_debts")
    .select("*")
    .in("group_id", uniqueIds)
    .order("amount_cents", { ascending: false });
}

export async function queryExpenseById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  expenseId: string,
  groupId?: string,
): Promise<Expense> {
  let query = supabase
    .from(EXPENSE_TABLE.EXPENSES)
    .select("*")
    .eq("id", expenseId)
    .is("deleted_at", null);
  if (groupId !== undefined) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

export async function queryExpenses(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  options: {
    groupId?: string;
    search?: string;
    orderByCreatedAtDesc?: boolean;
    limit?: number;
    rangeEnd?: number;
  } = {},
): Promise<Expense[]> {
  let query = supabase
    .from(EXPENSE_TABLE.EXPENSES)
    .select("*")
    .is("deleted_at", null);
  if (options.groupId !== undefined) {
    query = query.eq("group_id", options.groupId);
  }
  if (options.search !== undefined && options.search.length > 0) {
    query = query.ilike("description", `%${options.search}%`);
  }
  query = query.order("expense_date", { ascending: false });
  if (options.orderByCreatedAtDesc) {
    query = query.order("created_at", { ascending: false });
  }
  if (options.rangeEnd !== undefined) {
    query = query.range(0, options.rangeEnd);
  } else if (options.limit !== undefined) {
    query = query.limit(options.limit);
  }
  return query;
}

export async function querySettlementsByGroup(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
  options: { startIso?: string; endIso?: string; limit?: number } = {},
): Promise<Settlement[]> {
  let query = supabase
    .from("settlements")
    .select("*")
    .eq("group_id", groupId)
    .order("settled_at", { ascending: false });
  if (options.startIso !== undefined) {
    query = query.gte("settled_at", options.startIso);
  }
  if (options.endIso !== undefined) {
    query = query.lt("settled_at", options.endIso);
  }
  if (options.limit !== undefined) {
    query = query.limit(options.limit);
  }
  return query;
}

export async function querySettlementHandlesByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
  limit?: number,
): Promise<SettlementHandle[]> {
  let query = supabase
    .from("settlement_handles")
    .select("*")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  if (limit !== undefined) {
    query = query.limit(limit);
  }
  return query;
}

export async function queryNotificationsByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
  options: { limit?: number; rangeEnd?: number } = {},
): Promise<Notification[]> {
  let query = supabase
    .from(NOTIFICATIONS_TABLE.NOTIFICATIONS)
    .select(NOTIFICATIONS_SELECT.LIST)
    .eq(NOTIFICATIONS_COLUMN.USER_ID, userId)
    .order(NOTIFICATIONS_COLUMN.CREATED_AT, { ascending: false });
  if (options.rangeEnd !== undefined) {
    query = query.range(0, options.rangeEnd);
  } else if (options.limit !== undefined) {
    query = query.limit(options.limit);
  }
  return query;
}

export async function queryUserById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<User> {
  return supabase
    .from(USERS_TABLE.USERS)
    .select(COMMON_DB_SELECT.ALL)
    .eq(USERS_COLUMN.ID, userId)
    .single();
}

export async function queryUsersByIds(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userIds: string[],
): Promise<User[]> {
  const uniqueIds = Array.from(new Set(userIds));
  return supabase
    .from(USERS_TABLE.USERS)
    .select(COMMON_DB_SELECT.ALL)
    .in(USERS_COLUMN.ID, uniqueIds);
}

export async function queryUserSettingsByUserId(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<UserSetting> {
  return supabase
    .from(USER_SETTINGS_TABLE.USER_SETTINGS)
    .select(COMMON_DB_SELECT.ALL)
    .eq(USER_SETTINGS_COLUMN.USER_ID, userId)
    .single();
}

export async function queryReportTemplateById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  templateId: string,
  userId: string,
): Promise<ReportTemplate> {
  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .select(COMMON_DB_SELECT.ALL)
    .eq(REPORT_TEMPLATE_COLUMN.ID, templateId)
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId)
    .single();
}

export async function updateReportTemplateRun(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  templateId: string,
  userId: string,
  lastRunRowCount: number,
): Promise<ReportTemplate> {
  const now = new Date().toISOString();
  const payload: ReportTemplateUpdate = {
    last_run_at: now,
    last_run_row_count: lastRunRowCount,
    updated_at: now,
  };
  return supabase
    .from(REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES)
    .update(payload)
    .eq(REPORT_TEMPLATE_COLUMN.ID, templateId)
    .eq(REPORT_TEMPLATE_COLUMN.USER_ID, userId)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}
