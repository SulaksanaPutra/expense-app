import { RecordNotFoundError } from "@/lib/errors";
import type {
  CreateSettlementHandleRequest,
  UpdateSettlementHandleRequest,
} from "@/dto/settlement-handles";
import { sessionService } from "@/services/session.service";
import type {
  SettlementHandle,
  SettlementHandleInsert,
  SettlementHandleUpdate,
} from "@/types";

async function listByUser(userId: string): Promise<SettlementHandle[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("settlement_handles")
    .select("*")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
}

async function getById(handleId: string, userId: string): Promise<SettlementHandle> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("settlement_handles")
    .select("*")
    .eq("id", handleId)
    .eq("user_id", userId)
    .single();
}

async function create(
  userId: string,
  request: CreateSettlementHandleRequest,
): Promise<SettlementHandle> {
  const supabase = await sessionService.getClient();
  const payload: SettlementHandleInsert = {
    user_id: userId,
    provider: request.provider,
    handle: request.handle.trim(),
    display_note:
      request.displayNote !== undefined ? request.displayNote?.trim() || null : null,
    is_default: Boolean(request.isDefault),
  };

  return supabase
    .from("settlement_handles")
    .insert(payload)
    .select("*")
    .single();
}

async function update(
  handleId: string,
  userId: string,
  request: Omit<UpdateSettlementHandleRequest, "handleId">,
): Promise<SettlementHandle> {
  const supabase = await sessionService.getClient();
  const payload: SettlementHandleUpdate = {
    ...(request.provider !== undefined ? { provider: request.provider } : {}),
    ...(request.handle !== undefined ? { handle: request.handle.trim() } : {}),
    ...(request.displayNote !== undefined
      ? { display_note: request.displayNote?.trim() || null }
      : {}),
    ...(request.isDefault !== undefined ? { is_default: request.isDefault } : {}),
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from("settlement_handles")
    .update(payload)
    .eq("id", handleId)
    .eq("user_id", userId)
    .select("*")
    .single();
}

async function remove(handleId: string, userId: string): Promise<SettlementHandle> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("settlement_handles")
    .delete()
    .eq("id", handleId)
    .eq("user_id", userId)
    .select("*")
    .single();
}

async function findFirstByUser(userId: string): Promise<SettlementHandle | null> {
  try {
    const handles = await listByUser(userId);
    return handles[0] ?? null;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return null;
    }
    throw err;
  }
}

export const settlementHandlesService = {
  listByUser,
  findFirstByUser,
  getById,
  create,
  update,
  remove,
};
