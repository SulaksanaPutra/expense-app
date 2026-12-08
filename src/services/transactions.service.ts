import type { CurrencyCode, IsoDateString, Uuid } from "@/dto/common";
import {
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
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
): Promise<CloseBillingCycleAtomicOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  const groupId = request.groupId?.trim();
  if (!groupId || !request.periodStart || !request.periodEnd) {
    throw new BadRequestError(
      "groupId, periodStart, and periodEnd are required.",
      "INVALID_PAYLOAD",
    );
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
    const code = error?.code || "RPC_TRANSACTION_FAILED";
    const message =
      error?.message || "Failed to close billing cycle atomically.";
    if (error?.code === "P0001") {
      throw new ConflictError(message, code);
    }
    throw new InternalServerError(message, code);
  }

  return {
    billingCycleId: data.billing_cycle_id,
    autoSettlementsCreated: Number(data.auto_settlements_created ?? 0),
    lockedExpenseCount: Number(data.locked_expense_count ?? 0),
  };
}

export async function createGroupAtomic(
  request: CreateGroupAtomicRequest,
): Promise<CreateGroupAtomicOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  if (!request.name?.trim() || !request.slug?.trim()) {
    throw new BadRequestError(
      "Group name and slug are required.",
      "INVALID_PAYLOAD",
    );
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
    const code = error?.code || "RPC_TRANSACTION_FAILED";
    const message = error?.message || "Failed to create group atomically.";
    if (error?.code === "23505") {
      throw new ConflictError(message, code);
    }
    throw new InternalServerError(message, code);
  }

  return {
    groupId: data.group_id,
    slug: data.slug ?? request.slug.trim(),
  };
}

export async function setDefaultSettlementHandleAtomic(
  request: SetDefaultSettlementHandleAtomicRequest,
): Promise<SetDefaultSettlementHandleAtomicOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  const handleId = request.handleId?.trim();
  if (!handleId) {
    throw new BadRequestError(
      "Settlement handle ID is required.",
      "INVALID_HANDLE_ID",
    );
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
    const code = error?.code || "RPC_TRANSACTION_FAILED";
    const message =
      error?.message ||
      "Failed to update default settlement handle atomically.";
    if (error?.code === "P0002") {
      throw new NotFoundError(message, code);
    }
    throw new InternalServerError(message, code);
  }

  return {
    handleId: data.handle_id,
  };
}
