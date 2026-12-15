import type {
  AcceptGroupInviteAtomicRequest,
  ClaimReportOutboxBatchRequest,
  CloseBillingCycleAtomicOutput,
  CloseBillingCycleAtomicRequest,
  ConfirmSettlementAtomicRequest,
  CreateExpenseAdjustmentAtomicRequest,
  CreateExpenseAtomicRequest,
  CreateGroupAtomicOutput,
  CreateGroupAtomicRequest,
  CreateSettlementAtomicRequest,
  CreateSettlementHandleAtomicRequest,
  DeleteExpenseAtomicRequest,
  DeleteSettlementAtomicRequest,
  SetDefaultSettlementHandleAtomicOutput,
  SetDefaultSettlementHandleAtomicRequest,
  UpdateExpenseAtomicRequest,
  UpdateGroupSettingsAtomicRequest,
  UpdateSettlementHandleAtomicRequest,
} from "@/dto/transactions";
import {
  DatabaseOperationError,
  RecordNotFoundError,
} from "@/lib/errors";
import { sessionService } from "@/services/session.service";
import {
  REPORT_KPI_KEY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_LIMITS,
  TRANSACTION_ERROR_CODES,
  TRANSACTION_RPC_NAME,
  type Expense,
  type ExpenseAdjustment,
  type GroupMember,
  type GroupSetting,
  type ReportGroupBy,
  type ReportKpiKey,
  type ReportMetric,
  type ReportOutboxEvent,
  type ReportSortDirection,
  type ReportSortField,
  type Settlement,
  type SettlementHandle,
} from "@/types";

async function createExpenseAtomic(
  args: CreateExpenseAtomicRequest,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.CREATE_EXPENSE_ATOMIC, args as never)) as unknown as Expense;
}

async function updateExpenseAtomic(
  args: UpdateExpenseAtomicRequest,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.UPDATE_EXPENSE_ATOMIC, args as never)) as unknown as Expense;
}

async function deleteExpenseAtomic(
  args: DeleteExpenseAtomicRequest,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.DELETE_EXPENSE_ATOMIC, args)) as unknown as Expense;
}

async function createExpenseAdjustmentAtomic(
  args: CreateExpenseAdjustmentAtomicRequest,
): Promise<ExpenseAdjustment> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.CREATE_EXPENSE_ADJUSTMENT_ATOMIC, args as never)) as unknown as ExpenseAdjustment;
}

async function createSettlementAtomic(
  args: CreateSettlementAtomicRequest,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.CREATE_SETTLEMENT_ATOMIC, args)) as unknown as Settlement;
}

async function confirmSettlementAtomic(
  args: ConfirmSettlementAtomicRequest,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.CONFIRM_SETTLEMENT_ATOMIC, args)) as unknown as Settlement;
}

async function deleteSettlementAtomic(
  args: DeleteSettlementAtomicRequest,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.DELETE_SETTLEMENT_ATOMIC, args)) as unknown as Settlement;
}

async function closeBillingCycleAtomic(
  request: CloseBillingCycleAtomicRequest,
): Promise<CloseBillingCycleAtomicOutput> {
  const supabase = await sessionService.getClient();
  const userId = await sessionService.getUserId();
  const data = (await supabase.rpc(
    TRANSACTION_RPC_NAME.CLOSE_BILLING_CYCLE_ATOMIC,
    {
      p_group_id: request.groupId.trim(),
      p_period_start: request.periodStart,
      p_period_end: request.periodEnd,
      p_closed_by: userId,
      p_auto_settlements: (request.autoSettlements ?? []) as never,
    },
  )) as {
    billing_cycle_id?: string;
    auto_settlements_created?: number;
    locked_expense_count?: number;
  } | null;

  if (!data?.billing_cycle_id) {
    throw new DatabaseOperationError({
      code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED,
    });
  }

  return {
    billingCycleId: data.billing_cycle_id,
    autoSettlementsCreated: Number(data.auto_settlements_created ?? 0),
    lockedExpenseCount: Number(data.locked_expense_count ?? 0),
  };
}

async function createGroupWithAdmin(
  request: CreateGroupAtomicRequest,
): Promise<CreateGroupAtomicOutput> {
  const supabase = await sessionService.getClient();
  const userId = await sessionService.getUserId();
  const data = (await supabase.rpc(
    TRANSACTION_RPC_NAME.CREATE_GROUP_WITH_ADMIN,
    {
      p_name: request.name.trim(),
      p_slug: request.slug.trim(),
      p_group_type: request.groupType,
      p_category: request.category,
      p_base_currency: request.baseCurrency,
      p_split_mode: request.splitMode,
      p_billing_cycle_anchor_day: request.billingCycleAnchorDay,
      p_created_by: userId,
    },
  )) as { group_id?: string; slug?: string } | null;

  if (!data?.group_id) {
    throw new DatabaseOperationError({
      code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED,
    });
  }

  return {
    groupId: data.group_id,
    slug: data.slug ?? request.slug.trim(),
  };
}

async function setDefaultSettlementHandle(
  request: SetDefaultSettlementHandleAtomicRequest,
): Promise<SetDefaultSettlementHandleAtomicOutput> {
  const supabase = await sessionService.getClient();
  const userId = await sessionService.getUserId();
  const data = (await supabase.rpc(
    TRANSACTION_RPC_NAME.SET_DEFAULT_SETTLEMENT_HANDLE,
    {
      p_user_id: userId,
      p_handle_id: request.handleId.trim(),
    },
  )) as { handle_id?: string } | null;

  if (!data?.handle_id) {
    throw new DatabaseOperationError({
      code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED,
    });
  }

  return {
    handleId: data.handle_id,
  };
}

async function acceptGroupInviteAtomic(
  request: AcceptGroupInviteAtomicRequest,
): Promise<GroupMember> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.ACCEPT_GROUP_INVITE_ATOMIC, {
    p_group_id: request.groupId.trim(),
    p_user_id: request.userId.trim(),
    p_invite_id: request.inviteId ?? null,
  })) as unknown as GroupMember;
}

async function updateGroupSettingsAtomic(
  request: UpdateGroupSettingsAtomicRequest,
): Promise<GroupSetting> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(TRANSACTION_RPC_NAME.UPDATE_GROUP_SETTINGS_ATOMIC, {
    p_group_id: request.groupId.trim(),
    p_user_id: request.userId.trim(),
    p_auto_settle_on_reset: request.autoSettleOnReset ?? null,
    p_allow_any_member_add_expense: request.allowAnyMemberAddExpense ?? null,
    p_require_receipt_over_100: request.requireReceiptOver100 ?? null,
    p_send_cycle_close_reminders: request.sendCycleCloseReminders ?? null,
    p_default_settlement_handle_id: request.defaultSettlementHandleId ?? null,
  })) as unknown as GroupSetting;
}

async function createSettlementHandleAtomic(
  request: CreateSettlementHandleAtomicRequest,
): Promise<SettlementHandle> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.CREATE_SETTLEMENT_HANDLE_ATOMIC,
    {
      p_user_id: request.userId.trim(),
      p_provider: request.provider,
      p_handle: request.handle.trim(),
      p_display_note:
        request.displayNote !== undefined
          ? request.displayNote?.trim() || null
          : null,
      p_is_default: Boolean(request.isDefault),
    },
  )) as unknown as SettlementHandle;
}

async function updateSettlementHandleAtomic(
  request: UpdateSettlementHandleAtomicRequest,
): Promise<SettlementHandle> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.UPDATE_SETTLEMENT_HANDLE_ATOMIC,
    {
      p_handle_id: request.handleId.trim(),
      p_user_id: request.userId.trim(),
      p_provider: request.provider ?? null,
      p_handle: request.handle !== undefined ? request.handle.trim() : null,
      p_display_note:
        request.displayNote !== undefined
          ? request.displayNote?.trim() || null
          : null,
      p_clear_display_note: Boolean(request.clearDisplayNote),
      p_is_default: request.isDefault ?? null,
    },
  )) as unknown as SettlementHandle;
}

async function claimReportOutboxBatch(
  args: ClaimReportOutboxBatchRequest = {},
): Promise<ReportOutboxEvent[]> {
  const adminSupabase = await sessionService.getAdminClient();
  try {
    return (await adminSupabase.rpc(
      TRANSACTION_RPC_NAME.CLAIM_REPORT_OUTBOX_BATCH,
      args,
    )) as unknown as ReportOutboxEvent[];
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return [];
    }
    throw err;
  }
}

async function deleteAccountAtomic(
  userId?: string,
): Promise<Record<string, unknown> | unknown[] | string | number | boolean | null> {
  const supabase = await sessionService.getClient();
  const resolvedUserId = userId ?? (await sessionService.getUserId());
  return (await supabase.rpc(TRANSACTION_RPC_NAME.DELETE_ACCOUNT_ATOMIC, {
    p_user_id: resolvedUserId,
  })) as unknown as Record<string, unknown> | unknown[] | string | number | boolean | null;
}

async function runExpenseReportQuery(
  request: {
    groupIds?: string[] | null;
    cycleSlugs?: string[] | null;
    categories?: string[] | null;
    paidByIds?: string[] | null;
    splitMethods?: readonly string[] | null;
    isLocked?: boolean | null;
    description?: string | null;
    groupBy?: ReportGroupBy[];
    metrics?: ReportMetric[];
    sortField?: ReportSortField;
    sortDirection?: ReportSortDirection;
    kpis?: ReportKpiKey[];
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
  } = {},
): Promise<{
  rows: Array<Record<string, string | number | boolean | null>>;
  totalCount: number;
  truncated: boolean;
  lastSyncedAt: string | null;
  summary: Array<{
    kpiKey: ReportKpiKey;
    currency: string | null;
    amountCents: number | null;
    count: number | null;
    lockedCount: number | null;
    totalCount: number | null;
    percentage: number | null;
    entityId: string | null;
    otherCurrencyCount: number | null;
  }>;
}> {
  const supabase = await sessionService.getClient();
  const groupBy = request.groupBy ?? [];
  const page =
    typeof request.page === "number" && Number.isFinite(request.page)
      ? Math.max(Math.trunc(request.page), 1)
      : 1;
  const pageSize =
    typeof request.pageSize === "number" && Number.isFinite(request.pageSize)
      ? Math.min(Math.max(Math.trunc(request.pageSize), 1), REPORT_TEMPLATE_LIMITS.MAX_PAGE_SIZE)
      : 25;
  const defaultSortField =
    groupBy.length > 0 ? REPORT_SORT_FIELD.SUM_AMOUNT : REPORT_SORT_FIELD.EXPENSE_DATE;
  const data = (await supabase.rpc(TRANSACTION_RPC_NAME.RUN_EXPENSE_REPORT_QUERY, {
    p_group_ids: request.groupIds ?? null,
    p_cycle_slugs: request.cycleSlugs ?? null,
    p_categories: request.categories ?? null,
    p_paid_by_ids: request.paidByIds ?? null,
    p_split_methods:
      request.splitMethods && request.splitMethods.length > 0
        ? [...request.splitMethods]
        : null,
    p_is_locked: request.isLocked ?? null,
    p_description: request.description ?? null,
    p_group_by: groupBy,
    p_metrics: request.metrics ?? [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
    p_sort_field: request.sortField ?? defaultSortField,
    p_sort_direction: request.sortDirection ?? REPORT_SORT_DIRECTION.DESC,
    p_kpis: request.kpis ?? [
      REPORT_KPI_KEY.TOTAL_SPEND,
      REPORT_KPI_KEY.TOP_SPENDER,
      REPORT_KPI_KEY.LOCK_COVERAGE,
    ],
    p_page: page,
    p_page_size: pageSize,
    p_export: request.exportAll ?? false,
  })) as {
    rows?: Array<Record<string, string | number | boolean | null>>;
    total_count?: number;
    truncated?: boolean;
    last_synced_at?: string | null;
    summary?: Array<{
      kpi_key: ReportKpiKey;
      currency: string | null;
      amount_cents: number | null;
      count: number | null;
      locked_count: number | null;
      total_count: number | null;
      percentage: number | null;
      entity_id: string | null;
      other_currency_count: number | null;
    }>;
  } | null;

  if (!data || !Array.isArray(data.rows)) {
    throw new DatabaseOperationError({
      code: TRANSACTION_ERROR_CODES.RPC_TRANSACTION_FAILED,
    });
  }

  return {
    rows: data.rows,
    totalCount: Number(data.total_count ?? 0),
    truncated: Boolean(data.truncated),
    lastSyncedAt: typeof data.last_synced_at === "string" ? data.last_synced_at : null,
    summary: (Array.isArray(data.summary) ? data.summary : []).map((item) => ({
      kpiKey: item.kpi_key,
      currency: item.currency ?? null,
      amountCents: item.amount_cents == null ? null : Number(item.amount_cents),
      count: item.count == null ? null : Number(item.count),
      lockedCount: item.locked_count == null ? null : Number(item.locked_count),
      totalCount: item.total_count == null ? null : Number(item.total_count),
      percentage: item.percentage == null ? null : Number(item.percentage),
      entityId: item.entity_id ?? null,
      otherCurrencyCount:
        item.other_currency_count == null ? null : Number(item.other_currency_count),
    })),
  };
}

export const transactionsService = {
  createExpenseAtomic,
  updateExpenseAtomic,
  deleteExpenseAtomic,
  createExpenseAdjustmentAtomic,
  createSettlementAtomic,
  confirmSettlementAtomic,
  deleteSettlementAtomic,
  closeBillingCycleAtomic,
  createGroupWithAdmin,
  setDefaultSettlementHandle,
  acceptGroupInviteAtomic,
  updateGroupSettingsAtomic,
  createSettlementHandleAtomic,
  updateSettlementHandleAtomic,
  claimReportOutboxBatch,
  deleteAccountAtomic,
  runExpenseReportQuery,
};
