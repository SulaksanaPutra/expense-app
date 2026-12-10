import type {
  ClaimReportOutboxBatchRequest,
  CloseBillingCycleAtomicOutput,
  CloseBillingCycleAtomicRequest,
  ConfirmSettlementAtomicRequest,
  CreateExpenseAdjustmentAtomicRequest,
  CreateExpenseAtomicRequest,
  CreateGroupAtomicOutput,
  CreateGroupAtomicRequest,
  CreateSettlementAtomicRequest,
  DeleteExpenseAtomicRequest,
  DeleteSettlementAtomicRequest,
  SetDefaultSettlementHandleAtomicOutput,
  SetDefaultSettlementHandleAtomicRequest,
  UpdateExpenseAtomicRequest,
} from "@/dto/transactions";
import {
  DatabaseOperationError,
  RecordNotFoundError,
} from "@/lib/errors";
import { sessionService } from "@/services/session.service";
import {
  TRANSACTION_ERROR_CODES,
  TRANSACTION_RPC_NAME,
  type Expense,
  type ExpenseAdjustment,
  type ReportOutboxEvent,
  type Settlement,
} from "@/types";

async function createExpenseAtomic(
  args: CreateExpenseAtomicRequest,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.CREATE_EXPENSE_ATOMIC,
    args as never,
  )) as unknown as Expense;
}

async function updateExpenseAtomic(
  args: UpdateExpenseAtomicRequest,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.UPDATE_EXPENSE_ATOMIC,
    args as never,
  )) as unknown as Expense;
}

async function deleteExpenseAtomic(
  args: DeleteExpenseAtomicRequest,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.DELETE_EXPENSE_ATOMIC,
    args,
  )) as unknown as Expense;
}

async function createExpenseAdjustmentAtomic(
  args: CreateExpenseAdjustmentAtomicRequest,
): Promise<ExpenseAdjustment> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.CREATE_EXPENSE_ADJUSTMENT_ATOMIC,
    args as never,
  )) as unknown as ExpenseAdjustment;
}

async function createSettlementAtomic(
  args: CreateSettlementAtomicRequest,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.CREATE_SETTLEMENT_ATOMIC,
    args,
  )) as unknown as Settlement;
}

async function confirmSettlementAtomic(
  args: ConfirmSettlementAtomicRequest,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.CONFIRM_SETTLEMENT_ATOMIC,
    args,
  )) as unknown as Settlement;
}

async function deleteSettlementAtomic(
  args: DeleteSettlementAtomicRequest,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    TRANSACTION_RPC_NAME.DELETE_SETTLEMENT_ATOMIC,
    args,
  )) as unknown as Settlement;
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

async function deleteAccountAtomic(userId?: string): Promise<Record<string, unknown> | unknown[] | string | number | boolean | null> {
  const supabase = await sessionService.getClient();
  const resolvedUserId = userId ?? (await sessionService.getUserId());
  return (await supabase.rpc(TRANSACTION_RPC_NAME.DELETE_ACCOUNT_ATOMIC, {
    p_user_id: resolvedUserId,
  })) as unknown as Record<string, unknown> | unknown[] | string | number | boolean | null;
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
  claimReportOutboxBatch,
  deleteAccountAtomic,
};
