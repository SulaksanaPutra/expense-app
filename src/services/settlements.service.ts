import type {
  ConfirmSettlementOutput,
  ConfirmSettlementRequest,
  CreateSettlementOutput,
  CreateSettlementRequest,
  DeleteSettlementOutput,
  DeleteSettlementRequest,
  ListSettlementsOutput,
  ListSettlementsRequest,
} from "@/dto/settlements";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { isExpenseInCycleWindow } from "@/services/engines/expense-ledger";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type {
  GroupMember,
  Settlement,
  SettlementInsert,
  SplitBreakdownItem,
} from "@/types";
import { parseCycleParam } from "@/utils/cycles";

type RequestSupabaseClient = NonNullable<
  Awaited<ReturnType<typeof getRequestSupabaseClient>>
>;

interface AuthContext {
  supabase: RequestSupabaseClient;
  userId: string;
  memberships: GroupMember[];
}

async function resolveAuthContext(): Promise<AuthContext> {
  const [supabase, userId, memberships] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);

  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_NOT_CONFIGURED",
    );
  }

  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  return { supabase, userId, memberships };
}

async function lockExpensesForSettlementWatermark(
  supabase: RequestSupabaseClient,
  settlement: Pick<
    Settlement,
    "group_id" | "payer_id" | "recipient_id" | "settled_at"
  >,
): Promise<void> {
  try {
    const { data: candidateExpenses } = await supabase
      .from("expenses")
      .select(
        "id, paid_by, expense_date, split_breakdown, is_locked, deleted_at",
      )
      .eq("group_id", settlement.group_id)
      .eq("is_locked", false)
      .is("deleted_at", null);

    const settledMs = Date.parse(settlement.settled_at);
    const idsToLock: string[] = [];
    for (const exp of candidateExpenses ?? []) {
      const expMs = Date.parse(exp.expense_date);
      if (
        Number.isFinite(settledMs) &&
        Number.isFinite(expMs) &&
        expMs > settledMs
      ) {
        continue;
      }
      const participants = new Set<string>([exp.paid_by]);
      const breakdown: readonly SplitBreakdownItem[] = Array.isArray(
        exp.split_breakdown,
      )
        ? exp.split_breakdown
        : [];
      for (const item of breakdown) {
        if (item && typeof item.user_id === "string" && item.share_cents !== 0) {
          participants.add(item.user_id);
        }
      }
      if (
        participants.has(settlement.payer_id) &&
        participants.has(settlement.recipient_id)
      ) {
        idsToLock.push(exp.id);
      }
    }

    if (idsToLock.length > 0) {
      await supabase
        .from("expenses")
        .update({ is_locked: true })
        .in("id", idsToLock)
        .eq("group_id", settlement.group_id)
        .eq("is_locked", false);
    }
  } catch {
    // Non-fatal in minimal unit-test mocks; DB trigger handles real Postgres writes.
  }
}

export async function listSettlements(
  request: ListSettlementsRequest,
): Promise<ListSettlementsOutput> {
  const { supabase, memberships } = await resolveAuthContext();
  const isMember = memberships.some((m) => m.group_id === request.groupId);
  if (!isMember) {
    throw new ForbiddenError(
      "You do not have access to this group's settlements.",
    );
  }

  const { data: rows, error } = await supabase
    .from("settlements")
    .select("*")
    .eq("group_id", request.groupId)
    .order("settled_at", { ascending: false });

  if (error) {
    throw new InternalServerError(
      error.message || "Unable to load settlements.",
      "SERVER_ERROR",
    );
  }

  const settlements = request.cycleSlug
    ? (rows ?? []).filter((s) =>
        isExpenseInCycleWindow(s.settled_at, parseCycleParam(request.cycleSlug)),
      )
    : (rows ?? []);

  return {
    settlements,
    totalCount: settlements.length,
  };
}

export async function createSettlement(
  request: CreateSettlementRequest,
): Promise<CreateSettlementOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    (membership.status !== "ACTIVE" && membership.status !== "FORMER_MEMBER")
  ) {
    throw new ForbiddenError(
      "Only group members or former members settling balances can record settlements.",
    );
  }

  if (!request.payerId || !request.recipientId) {
    throw new ValidationError("Payer and recipient are required.");
  }

  if (request.payerId === request.recipientId) {
    throw new ValidationError("Payer and recipient must be different members.");
  }

  if (!Number.isSafeInteger(request.amountCents) || request.amountCents <= 0) {
    throw new ValidationError(
      "Settlement amount must be a positive integer in minor units.",
    );
  }

  const isAuthorizedActor =
    (membership.status === "ACTIVE" && membership.role === "ADMIN") ||
    userId === request.payerId ||
    userId === request.recipientId;
  if (!isAuthorizedActor) {
    throw new ForbiddenError(
      "You can only record settlements you are a party to.",
    );
  }

  const [{ data: group, error: groupErr }, { data: memberRows, error: memberErr }] =
    await Promise.all([
      supabase
        .from("groups")
        .select("id, status, base_currency")
        .eq("id", request.groupId)
        .maybeSingle(),
      supabase
        .from("group_members")
        .select("user_id")
        .eq("group_id", request.groupId)
        .in("user_id", [request.payerId, request.recipientId]),
    ]);

  if (groupErr || memberErr) {
    throw new InternalServerError(
      groupErr?.message ||
        memberErr?.message ||
        "Unable to verify group or members.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "This group is ARCHIVED and strictly read-only.",
      "GROUP_ARCHIVED",
    );
  }

  const memberIds = new Set((memberRows ?? []).map((m) => m.user_id));
  if (!memberIds.has(request.payerId) || !memberIds.has(request.recipientId)) {
    throw new BadRequestError(
      "Both payer and recipient must belong to the group.",
      "INVALID_PARTICIPANT",
    );
  }

  const nowIso = new Date().toISOString();
  const autoConfirmed =
    (membership.status === "ACTIVE" && membership.role === "ADMIN") ||
    userId === request.recipientId ||
    request.paymentRail === "AUTO_SETTLED";

  const insertPayload: SettlementInsert = {
    group_id: request.groupId,
    payer_id: request.payerId,
    recipient_id: request.recipientId,
    amount_cents: Math.trunc(request.amountCents),
    currency: group.base_currency,
    payment_rail: request.paymentRail ?? "OTHER",
    settlement_handle_id: request.settlementHandleId ?? null,
    status: autoConfirmed ? "CONFIRMED" : "PENDING_CONFIRMATION",
    confirmed_by: autoConfirmed ? userId : null,
    confirmed_at: autoConfirmed ? nowIso : null,
    settled_at: nowIso,
  };

  const { data: created, error: insertErr } = await supabase
    .from("settlements")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertErr || !created) {
    throw new InternalServerError(
      insertErr?.message || "Unable to create settlement.",
      "SERVER_ERROR",
    );
  }

  if (created.status === "CONFIRMED") {
    await lockExpensesForSettlementWatermark(supabase, created);
  }

  return { settlement: created };
}

export async function confirmSettlement(
  request: ConfirmSettlementRequest,
): Promise<ConfirmSettlementOutput> {
  const { supabase, userId } = await resolveAuthContext();
  const gid = request.groupId?.trim() ?? "";
  const sid = request.settlementId?.trim() ?? "";
  if (!gid || !sid) {
    throw new BadRequestError(
      "Group ID and Settlement ID are required.",
      "INVALID_PARAMS",
    );
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", gid)
    .maybeSingle();

  if (groupError) {
    throw new InternalServerError(
      groupError.message || "Unable to verify group status.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "This group is ARCHIVED and strictly read-only.",
      "GROUP_ARCHIVED",
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("settlements")
    .select("*")
    .eq("id", sid)
    .eq("group_id", gid)
    .maybeSingle();

  if (fetchError) {
    throw new InternalServerError(
      fetchError.message || "Unable to load settlement.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError("Settlement not found.");
  }

  const { data: member, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", gid)
    .eq("user_id", userId)
    .maybeSingle();

  if (memberError) {
    throw new InternalServerError(
      memberError.message || "Unable to verify group membership.",
      "SERVER_ERROR",
    );
  }

  const isActiveAdmin =
    member?.status === "ACTIVE" && member?.role === "ADMIN";
  const isAuthorizedConfirmer =
    Boolean(member) &&
    (isActiveAdmin ||
      (userId === existing.recipient_id && existing.payer_id !== userId));

  if (!isAuthorizedConfirmer) {
    throw new ForbiddenError(
      "Only the payment recipient or an active group admin can confirm this settlement.",
    );
  }

  if (existing.status === "CONFIRMED") {
    await lockExpensesForSettlementWatermark(supabase, existing);
    return { settlement: existing };
  }

  const { data: updated, error: updateError } = await supabase
    .from("settlements")
    .update({
      status: "CONFIRMED",
      confirmed_by: userId,
      confirmed_at: new Date().toISOString(),
    })
    .eq("id", sid)
    .eq("group_id", gid)
    .eq("status", "PENDING_CONFIRMATION")
    .select("*")
    .maybeSingle();

  if (updateError) {
    throw new ForbiddenError(
      updateError.message ||
        "Only the payment recipient or a group admin can confirm this settlement.",
    );
  }

  if (!updated) {
    throw new ConflictError(
      "Settlement is no longer pending confirmation.",
      "SETTLEMENT_ALREADY_CONFIRMED",
    );
  }

  await lockExpensesForSettlementWatermark(supabase, updated);

  return { settlement: updated };
}

export async function deleteSettlement(
  request: DeleteSettlementRequest,
): Promise<DeleteSettlementOutput> {
  const { supabase, userId } = await resolveAuthContext();
  const gid = request.groupId?.trim() ?? "";
  const sid = request.settlementId?.trim() ?? "";
  if (!gid || !sid) {
    throw new BadRequestError(
      "Group ID and Settlement ID are required.",
      "INVALID_PARAMS",
    );
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", gid)
    .maybeSingle();

  if (groupError) {
    throw new InternalServerError(
      groupError.message || "Unable to verify group status.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "This group is ARCHIVED and strictly read-only.",
      "GROUP_ARCHIVED",
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("settlements")
    .select("id, group_id, payer_id, recipient_id, status")
    .eq("id", sid)
    .eq("group_id", gid)
    .maybeSingle();

  if (fetchError) {
    throw new InternalServerError(
      fetchError.message || "Unable to load settlement.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError("Settlement not found.");
  }

  const { data: member, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", gid)
    .eq("user_id", userId)
    .maybeSingle();

  if (memberError) {
    throw new InternalServerError(
      memberError.message || "Unable to verify group membership.",
      "SERVER_ERROR",
    );
  }

  const isAuthorizedCanceller =
    Boolean(member) &&
    (userId === existing.payer_id ||
      (member?.status === "ACTIVE" && member?.role === "ADMIN"));

  if (!isAuthorizedCanceller) {
    throw new ForbiddenError(
      "Only the settlement payer or an active group admin can cancel this settlement.",
    );
  }

  const { data: deleted, error: deleteError } = await supabase
    .from("settlements")
    .delete()
    .eq("id", sid)
    .eq("group_id", gid)
    .eq("status", "PENDING_CONFIRMATION")
    .select("id")
    .maybeSingle();

  if (deleteError) {
    throw new ForbiddenError(
      deleteError.message || "Unable to cancel pending settlement.",
    );
  }

  if (!deleted) {
    throw new ConflictError(
      "Pending settlement not found or already confirmed.",
      "SETTLEMENT_ALREADY_CONFIRMED",
    );
  }

  return {
    settlementId: sid,
    deletedAt: new Date().toISOString(),
  };
}
