import type { SplitMode } from "@/types";

export interface CreateExpenseAtomicRequest {
  p_group_id: string;
  p_actor_id: string;
  p_paid_by: string;
  p_description: string;
  p_category: string;
  p_expense_date: string;
  p_amount_cents: number;
  p_currency: string;
  p_split_method: string;
  p_split_breakdown: Record<string, unknown> | unknown[] | string | number | boolean | null;
  p_receipt_url?: string | null;
}

export interface UpdateExpenseAtomicRequest {
  p_group_id: string;
  p_expense_id: string;
  p_actor_id: string;
  p_paid_by?: string | null;
  p_description?: string | null;
  p_category?: string | null;
  p_expense_date?: string | null;
  p_amount_cents?: number | null;
  p_currency?: string | null;
  p_split_method?: string | null;
  p_split_breakdown?: Record<string, unknown> | unknown[] | string | number | boolean | null;
  p_receipt_url?: string | null;
  p_clear_receipt_url?: boolean;
}

export interface DeleteExpenseAtomicRequest {
  p_group_id: string;
  p_expense_id: string;
  p_actor_id?: string | null;
}

export interface CreateExpenseAdjustmentAtomicRequest {
  p_group_id: string;
  p_expense_id: string;
  p_actor_id: string;
  p_paid_by: string;
  p_reason: string;
  p_delta_cents: number;
  p_currency: string;
  p_split_method: string;
  p_split_breakdown: Record<string, unknown> | unknown[] | string | number | boolean | null;
  p_adjusted_at?: string | null;
}

export interface CreateSettlementAtomicRequest {
  p_group_id: string;
  p_actor_id: string;
  p_payer_id: string;
  p_recipient_id: string;
  p_amount_cents: number;
  p_currency: string;
  p_payment_rail?: string;
  p_settlement_handle_id?: string | null;
  p_status?: string | null;
  p_settled_at?: string | null;
}

export interface ConfirmSettlementAtomicRequest {
  p_group_id: string;
  p_settlement_id: string;
  p_actor_id?: string | null;
}

export interface DeleteSettlementAtomicRequest {
  p_group_id: string;
  p_settlement_id: string;
  p_actor_id?: string | null;
}

export interface ClaimReportOutboxBatchRequest {
  p_batch_size?: number;
  p_lease_timeout_seconds?: number;
}

export interface CloseBillingCycleAtomicRequest {
  groupId: string;
  periodStart: string;
  periodEnd: string;
  autoSettlements?: Array<{
    payerId: string;
    recipientId: string;
    amountCents: number;
    currency: string;
  }>;
}

export interface CloseBillingCycleAtomicOutput {
  billingCycleId: string;
  autoSettlementsCreated: number;
  lockedExpenseCount: number;
}

export interface CreateGroupAtomicRequest {
  name: string;
  slug: string;
  groupType: string;
  category: string;
  baseCurrency: string;
  splitMode: SplitMode;
  billingCycleAnchorDay: number;
}

export interface CreateGroupAtomicOutput {
  groupId: string;
  slug: string;
}

export interface SetDefaultSettlementHandleAtomicRequest {
  handleId: string;
}

export interface SetDefaultSettlementHandleAtomicOutput {
  handleId: string;
}
