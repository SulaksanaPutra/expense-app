import type { ActionResult, CurrencyCode, IsoDateString, Uuid } from "@/dto/common";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export interface CloseBillingCycleAtomicRequest {
  groupId: Uuid;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  autoSettlements?: Array<{
    payerId: Uuid;
    recipientId: Uuid;
    amountCents: number;
    currency: CurrencyCode;
  }>;
}

export interface CloseBillingCycleAtomicOutput {
  billingCycleId: Uuid;
  autoSettlementsCreated: number;
  lockedExpenseCount: number;
}

export interface CreateGroupAtomicRequest {
  name: string;
  slug: string;
  groupType: string;
  category: string;
  baseCurrency: CurrencyCode;
  defaultSplitMode: string;
  billingCycleAnchorDay: number;
}

export interface CreateGroupAtomicOutput {
  groupId: Uuid;
  slug: string;
}

export interface SetDefaultSettlementHandleAtomicRequest {
  handleId: Uuid;
}

export interface SetDefaultSettlementHandleAtomicOutput {
  handleId: Uuid;
}

interface TransactionRpcClient {
  rpc: <TData>(
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{
    data: TData | null;
    error: { code?: string; message?: string } | null;
  }>;
}

export async function closeBillingCycleAtomic(
  request: CloseBillingCycleAtomicRequest,
): Promise<ActionResult<CloseBillingCycleAtomicOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const groupId = request.groupId?.trim();
  if (!groupId || !request.periodStart || !request.periodEnd) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PAYLOAD",
      error: "groupId, periodStart, and periodEnd are required.",
    };
  }

  const rpcClient = supabase as unknown as TransactionRpcClient;
  const { data, error } = await rpcClient.rpc<{
    billing_cycle_id?: string;
    auto_settlements_created?: number;
    locked_expense_count?: number;
  }>("close_billing_cycle_atomic", {
    p_group_id: groupId,
    p_period_start: request.periodStart,
    p_period_end: request.periodEnd,
    p_closed_by: userId,
    p_auto_settlements: request.autoSettlements ?? [],
  });

  if (error || !data?.billing_cycle_id) {
    const status = error?.code === "P0001" ? 409 : 500;
    return {
      ok: false,
      status,
      code: error?.code || "RPC_TRANSACTION_FAILED",
      error: error?.message || "Failed to close billing cycle atomically.",
    };
  }

  return {
    ok: true,
    data: {
      billingCycleId: data.billing_cycle_id,
      autoSettlementsCreated: Number(data.auto_settlements_created ?? 0),
      lockedExpenseCount: Number(data.locked_expense_count ?? 0),
    },
  };
}

export async function createGroupAtomic(
  request: CreateGroupAtomicRequest,
): Promise<ActionResult<CreateGroupAtomicOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  if (!request.name?.trim() || !request.slug?.trim()) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PAYLOAD",
      error: "Group name and slug are required.",
    };
  }

  const rpcClient = supabase as unknown as TransactionRpcClient;
  const { data, error } = await rpcClient.rpc<{
    group_id?: string;
    slug?: string;
  }>("create_group_with_admin", {
    p_name: request.name.trim(),
    p_slug: request.slug.trim(),
    p_group_type: request.groupType,
    p_category: request.category,
    p_base_currency: request.baseCurrency,
    p_default_split_mode: request.defaultSplitMode,
    p_billing_cycle_anchor_day: request.billingCycleAnchorDay,
    p_created_by: userId,
  });

  if (error || !data?.group_id) {
    const status = error?.code === "23505" ? 409 : 500;
    return {
      ok: false,
      status,
      code: error?.code || "RPC_TRANSACTION_FAILED",
      error: error?.message || "Failed to create group atomically.",
    };
  }

  return {
    ok: true,
    data: {
      groupId: data.group_id,
      slug: data.slug ?? request.slug.trim(),
    },
  };
}

export async function setDefaultSettlementHandleAtomic(
  request: SetDefaultSettlementHandleAtomicRequest,
): Promise<ActionResult<SetDefaultSettlementHandleAtomicOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const handleId = request.handleId?.trim();
  if (!handleId) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_HANDLE_ID",
      error: "Settlement handle ID is required.",
    };
  }

  const rpcClient = supabase as unknown as TransactionRpcClient;
  const { data, error } = await rpcClient.rpc<{ handle_id?: string }>(
    "set_default_settlement_handle",
    {
      p_user_id: userId,
      p_handle_id: handleId,
    },
  );

  if (error || !data?.handle_id) {
    const status = error?.code === "P0002" ? 404 : 500;
    return {
      ok: false,
      status,
      code: error?.code || "RPC_TRANSACTION_FAILED",
      error:
        error?.message || "Failed to update default settlement handle atomically.",
    };
  }

  return {
    ok: true,
    data: {
      handleId: data.handle_id,
    },
  };
}
