import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/dto/common";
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
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import { isExpenseInCycleWindow } from "@/services/engines/expense-ledger";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type { GroupMember, SettlementInsert, SplitBreakdownItem } from "@/types";
import type { Database } from "@/types/database";
import { parseCycleParam } from "@/utils/cycles";

interface AuthContext {
  supabase: SupabaseClient<Database>;
  userId: string;
  memberships: GroupMember[];
}

async function resolveAuthContext(): Promise<
  { ok: true; ctx: AuthContext } | { ok: false; failure: ActionResult<never> }
> {
  const [supabase, userId, memberships] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);

  if (!supabase) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 503,
        code: "SUPABASE_NOT_CONFIGURED",
        error: "Supabase environment is not configured.",
      },
    };
  }

  if (!userId) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "Authentication required.",
      },
    };
  }

  return { ok: true, ctx: { supabase, userId, memberships } };
}

export async function listSettlements(
  request: ListSettlementsRequest,
): Promise<ActionResult<ListSettlementsOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const isMember = memberships.some((m) => m.group_id === request.groupId);
  if (!isMember) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "You do not have access to this group's settlements.",
    };
  }

  const { data: rows, error } = await supabase
    .from("settlements")
    .select("*")
    .eq("group_id", request.groupId)
    .order("settled_at", { ascending: false });

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to load settlements.",
    };
  }

  const settlements = request.cycleSlug
    ? (rows ?? []).filter((s) =>
        isExpenseInCycleWindow(s.settled_at, parseCycleParam(request.cycleSlug)),
      )
    : (rows ?? []);

  return {
    ok: true,
    data: {
      settlements,
      totalCount: settlements.length,
    },
  };
}

export async function createSettlement(
  request: CreateSettlementRequest,
): Promise<ActionResult<CreateSettlementOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group members can record settlements.",
    };
  }

  if (!request.payerId || !request.recipientId) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Payer and recipient are required.",
    };
  }

  if (request.payerId === request.recipientId) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Payer and recipient must be different members.",
    };
  }

  if (!Number.isSafeInteger(request.amountCents) || request.amountCents <= 0) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Settlement amount must be a positive integer in minor units.",
    };
  }

  const isAuthorizedActor =
    membership.role === "ADMIN" ||
    userId === request.payerId ||
    userId === request.recipientId;
  if (!isAuthorizedActor) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "You can only record settlements you are a party to.",
    };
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        groupErr?.message ||
        memberErr?.message ||
        "Unable to verify group or members.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "This group is ARCHIVED and strictly read-only.",
    };
  }

  const memberIds = new Set((memberRows ?? []).map((m) => m.user_id));
  if (!memberIds.has(request.payerId) || !memberIds.has(request.recipientId)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PARTICIPANT",
      error: "Both payer and recipient must belong to the group.",
    };
  }

  const nowIso = new Date().toISOString();
  const autoConfirmed =
    membership.role === "ADMIN" ||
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
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: insertErr?.message || "Unable to create settlement.",
    };
  }

  return { ok: true, data: { settlement: created } };
}

export async function confirmSettlement(
  request: ConfirmSettlementRequest,
): Promise<ActionResult<ConfirmSettlementOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId } = auth.ctx;
  const gid = request.groupId?.trim() ?? "";
  const sid = request.settlementId?.trim() ?? "";
  if (!gid || !sid) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PARAMS",
      error: "Group ID and Settlement ID are required.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", gid)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupError.message || "Unable to verify group status.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "This group is ARCHIVED and strictly read-only.",
    };
  }

  const { data: existing, error: fetchError } = await supabase
    .from("settlements")
    .select("*")
    .eq("id", sid)
    .eq("group_id", gid)
    .maybeSingle();

  if (fetchError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchError.message || "Unable to load settlement.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Settlement not found.",
    };
  }

  const { data: member, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", gid)
    .eq("user_id", userId)
    .maybeSingle();

  if (memberError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: memberError.message || "Unable to verify group membership.",
    };
  }

  const isActiveAdmin =
    member?.status === "ACTIVE" && member?.role === "ADMIN";
  const isAuthorizedConfirmer =
    Boolean(member) &&
    (isActiveAdmin ||
      (userId === existing.recipient_id && existing.payer_id !== userId));

  if (!isAuthorizedConfirmer) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error:
        "Only the payment recipient or an active group admin can confirm this settlement.",
    };
  }

  if (existing.status === "CONFIRMED") {
    return { ok: true, data: { settlement: existing } };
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
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error:
        updateError.message ||
        "Only the payment recipient or a group admin can confirm this settlement.",
    };
  }

  if (!updated) {
    return {
      ok: false,
      status: 409,
      code: "SETTLEMENT_ALREADY_CONFIRMED",
      error: "Settlement is no longer pending confirmation.",
    };
  }

  try {
    const lockClient = hasSupabaseAdminEnv() ? createAdminClient() : supabase;
    const { data: candidateExpenses } = await lockClient
      .from("expenses")
      .select(
        "id, paid_by, expense_date, split_breakdown, is_locked, deleted_at",
      )
      .eq("group_id", gid)
      .eq("is_locked", false)
      .is("deleted_at", null);

    const settledMs = Date.parse(updated.settled_at);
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
        participants.has(updated.payer_id) &&
        participants.has(updated.recipient_id)
      ) {
        idsToLock.push(exp.id);
      }
    }

    if (idsToLock.length > 0) {
      await lockClient
        .from("expenses")
        .update({ is_locked: true })
        .in("id", idsToLock)
        .eq("group_id", gid)
        .eq("is_locked", false);
    }
  } catch {
    // Non-fatal in minimal unit-test mocks; DB trigger handles real Postgres writes.
  }

  return { ok: true, data: { settlement: updated } };
}

export async function deleteSettlement(
  request: DeleteSettlementRequest,
): Promise<ActionResult<DeleteSettlementOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId } = auth.ctx;
  const gid = request.groupId?.trim() ?? "";
  const sid = request.settlementId?.trim() ?? "";
  if (!gid || !sid) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PARAMS",
      error: "Group ID and Settlement ID are required.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", gid)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupError.message || "Unable to verify group status.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "This group is ARCHIVED and strictly read-only.",
    };
  }

  const { data: existing, error: fetchError } = await supabase
    .from("settlements")
    .select("id, group_id, payer_id, recipient_id, status")
    .eq("id", sid)
    .eq("group_id", gid)
    .maybeSingle();

  if (fetchError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchError.message || "Unable to load settlement.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Settlement not found.",
    };
  }

  const { data: member, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", gid)
    .eq("user_id", userId)
    .maybeSingle();

  if (memberError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: memberError.message || "Unable to verify group membership.",
    };
  }

  const isAuthorizedCanceller =
    Boolean(member) &&
    (userId === existing.payer_id ||
      (member?.status === "ACTIVE" && member?.role === "ADMIN"));

  if (!isAuthorizedCanceller) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error:
        "Only the settlement payer or an active group admin can cancel this settlement.",
    };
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
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: deleteError.message || "Unable to cancel pending settlement.",
    };
  }

  if (!deleted) {
    return {
      ok: false,
      status: 409,
      code: "SETTLEMENT_ALREADY_CONFIRMED",
      error: "Pending settlement not found or already confirmed.",
    };
  }

  return {
    ok: true,
    data: {
      settlementId: sid,
      deletedAt: new Date().toISOString(),
    },
  };
}
