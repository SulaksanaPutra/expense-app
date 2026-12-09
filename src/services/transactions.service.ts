import type {
  CloseBillingCycleAtomicOutput,
  CloseBillingCycleAtomicRequest,
  CreateGroupAtomicOutput,
  CreateGroupAtomicRequest,
  SetDefaultSettlementHandleAtomicOutput,
  SetDefaultSettlementHandleAtomicRequest,
} from "@/dto/transactions";
import {
  DatabaseOperationError,
  RecordNotFoundError,
} from "@/lib/errors";
import { sessionService } from "@/services/session.service";
import type {
  ClaimReportOutboxBatchArgs,
  ConfirmSettlementAtomicArgs,
  CreateExpenseAdjustmentAtomicArgs,
  CreateExpenseAtomicArgs,
  CreateSettlementAtomicArgs,
  DeleteExpenseAtomicArgs,
  DeleteSettlementAtomicArgs,
  Expense,
  ExpenseAdjustment,
  ReportOutboxEvent,
  Settlement,
  UpdateExpenseAtomicArgs,
} from "@/types";
import type { Json } from "@/types/common";

async function createExpenseAtomic(
  args: CreateExpenseAtomicArgs,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    "create_expense_atomic",
    args,
  )) as unknown as Expense;
}

async function updateExpenseAtomic(
  args: UpdateExpenseAtomicArgs,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    "update_expense_atomic",
    args,
  )) as unknown as Expense;
}

async function deleteExpenseAtomic(
  args: DeleteExpenseAtomicArgs,
): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    "delete_expense_atomic",
    args,
  )) as unknown as Expense;
}

async function createExpenseAdjustmentAtomic(
  args: CreateExpenseAdjustmentAtomicArgs,
): Promise<ExpenseAdjustment> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    "create_expense_adjustment_atomic",
    args,
  )) as unknown as ExpenseAdjustment;
}

async function createSettlementAtomic(
  args: CreateSettlementAtomicArgs,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    "create_settlement_atomic",
    args,
  )) as unknown as Settlement;
}

async function confirmSettlementAtomic(
  args: ConfirmSettlementAtomicArgs,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    "confirm_settlement_atomic",
    args,
  )) as unknown as Settlement;
}

async function deleteSettlementAtomic(
  args: DeleteSettlementAtomicArgs,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  return (await supabase.rpc(
    "delete_settlement_atomic",
    args,
  )) as unknown as Settlement;
}

async function closeBillingCycleAtomic(
  request: CloseBillingCycleAtomicRequest,
): Promise<CloseBillingCycleAtomicOutput> {
  const supabase = await sessionService.getClient();
  const userId = await sessionService.getUserId();
  const data = (await supabase.rpc("close_billing_cycle_atomic", {
    p_group_id: request.groupId.trim(),
    p_period_start: request.periodStart,
    p_period_end: request.periodEnd,
    p_closed_by: userId,
    p_auto_settlements: (request.autoSettlements ?? []) as unknown as Json,
  })) as {
    billing_cycle_id?: string;
    auto_settlements_created?: number;
    locked_expense_count?: number;
  } | null;

  if (!data?.billing_cycle_id) {
    throw new DatabaseOperationError({ code: "RPC_TRANSACTION_FAILED" });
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
  const data = (await supabase.rpc("create_group_with_admin", {
    p_name: request.name.trim(),
    p_slug: request.slug.trim(),
    p_group_type: request.groupType,
    p_category: request.category,
    p_base_currency: request.baseCurrency,
    p_split_mode: request.splitMode,
    p_billing_cycle_anchor_day: request.billingCycleAnchorDay,
    p_created_by: userId,
  })) as { group_id?: string; slug?: string } | null;

  if (!data?.group_id) {
    throw new DatabaseOperationError({ code: "RPC_TRANSACTION_FAILED" });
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
  const data = (await supabase.rpc("set_default_settlement_handle", {
    p_user_id: userId,
    p_handle_id: request.handleId.trim(),
  })) as { handle_id?: string } | null;

  if (!data?.handle_id) {
    throw new DatabaseOperationError({ code: "RPC_TRANSACTION_FAILED" });
  }

  return {
    handleId: data.handle_id,
  };
}

async function claimReportOutboxBatch(
  args: ClaimReportOutboxBatchArgs = {},
): Promise<ReportOutboxEvent[]> {
  const adminSupabase = await sessionService.getAdminClient();
  try {
    return (await adminSupabase.rpc(
      "claim_report_outbox_batch",
      args,
    )) as unknown as ReportOutboxEvent[];
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return [];
    }
    throw err;
  }
}

async function deleteAccountAtomic(userId?: string): Promise<Json> {
  const supabase = await sessionService.getClient();
  const resolvedUserId = userId ?? (await sessionService.getUserId());
  return (await supabase.rpc("delete_account_atomic", {
    p_user_id: resolvedUserId,
  })) as unknown as Json;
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
