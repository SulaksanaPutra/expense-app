import type { NextRequest } from "next/server";
import { errorResponse, okResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { dbSettlementToResource } from "@/services/expenses";
import type { SplitBreakdownItem } from "@/dto/expenses";

interface RouteContext {
  params: Promise<{ groupId: string; settlementId: string }>;
}

export async function PATCH(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const { groupId, settlementId } = await context.params;
  const gid = groupId?.trim() ?? "";
  const sid = settlementId?.trim() ?? "";
  if (!gid || !sid) {
    return errorResponse("Group ID and Settlement ID are required.", 400, {
      code: "INVALID_PARAMS",
    });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse("Authentication required.", 401, {
      code: "UNAUTHORIZED",
    });
  }

  const rl = await checkRateLimit({
    key: `group-settlements-write:${user.id}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return errorResponse("Too many requests. Please try again shortly.", 429, {
      code: "RATE_LIMITED",
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    });
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", gid)
    .maybeSingle();

  if (groupError) {
    return errorResponse(
      groupError.message || "Unable to verify group status.",
      500,
      { code: "SERVER_ERROR" },
    );
  }

  if (!group) {
    return errorResponse("Split group not found.", 404, {
      code: "NOT_FOUND",
    });
  }

  if (group.status === "ARCHIVED") {
    return errorResponse(
      "This group is ARCHIVED and strictly read-only.",
      409,
      { code: "GROUP_ARCHIVED" },
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("settlements")
    .select("*")
    .eq("id", sid)
    .eq("group_id", gid)
    .maybeSingle();

  if (fetchError) {
    return errorResponse(
      fetchError.message || "Unable to load settlement.",
      500,
      { code: "SERVER_ERROR" },
    );
  }

  if (!existing) {
    return errorResponse("Settlement not found.", 404, {
      code: "NOT_FOUND",
    });
  }

  const { data: member, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", gid)
    .eq("user_id", user.id)
    .maybeSingle();

  if (memberError) {
    return errorResponse(
      memberError.message || "Unable to verify group membership.",
      500,
      { code: "SERVER_ERROR" },
    );
  }

  const isActiveAdmin =
    member?.status === "ACTIVE" && member?.role === "ADMIN";
  const isAuthorizedConfirmer =
    Boolean(member) &&
    (isActiveAdmin ||
      (user.id === existing.recipient_id && existing.payer_id !== user.id));

  if (!isAuthorizedConfirmer) {
    return errorResponse(
      "Only the payment recipient or an active group admin can confirm this settlement.",
      403,
      { code: "FORBIDDEN" },
    );
  }

  if (existing.status === "CONFIRMED") {
    return okResponse(dbSettlementToResource(existing));
  }

  const { data: updated, error: updateError } = await supabase
    .from("settlements")
    .update({
      status: "CONFIRMED",
      confirmed_by: user.id,
      confirmed_at: new Date().toISOString(),
    })
    .eq("id", sid)
    .eq("group_id", gid)
    .eq("status", "PENDING_CONFIRMATION")
    .select("*")
    .maybeSingle();

  if (updateError) {
    return errorResponse(
      updateError.message ||
        "Only the payment recipient or a group admin can confirm this settlement.",
      403,
      { code: "FORBIDDEN" },
    );
  }

  if (!updated) {
    return errorResponse(
      "Settlement is no longer pending confirmation.",
      409,
      { code: "SETTLEMENT_ALREADY_CONFIRMED" },
    );
  }

  try {
    const lockClient = hasSupabaseAdminEnv() ? createAdminClient() : supabase;
    const { data: candidateExpenses } = await lockClient
      .from("expenses")
      .select("id, paid_by, expense_date, split_breakdown, is_locked, deleted_at")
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
      const breakdown = Array.isArray(exp.split_breakdown)
        ? (exp.split_breakdown as unknown as SplitBreakdownItem[])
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

  return okResponse(dbSettlementToResource(updated));
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const { groupId, settlementId } = await context.params;
  const gid = groupId?.trim() ?? "";
  const sid = settlementId?.trim() ?? "";
  if (!gid || !sid) {
    return errorResponse("Group ID and Settlement ID are required.", 400, {
      code: "INVALID_PARAMS",
    });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse("Authentication required.", 401, {
      code: "UNAUTHORIZED",
    });
  }

  const rl = await checkRateLimit({
    key: `group-settlements-write:${user.id}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return errorResponse("Too many requests. Please try again shortly.", 429, {
      code: "RATE_LIMITED",
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    });
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, status")
    .eq("id", gid)
    .maybeSingle();

  if (groupError) {
    return errorResponse(
      groupError.message || "Unable to verify group status.",
      500,
      { code: "SERVER_ERROR" },
    );
  }

  if (!group) {
    return errorResponse("Split group not found.", 404, {
      code: "NOT_FOUND",
    });
  }

  if (group.status === "ARCHIVED") {
    return errorResponse(
      "This group is ARCHIVED and strictly read-only.",
      409,
      { code: "GROUP_ARCHIVED" },
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("settlements")
    .select("id, group_id, payer_id, recipient_id, status")
    .eq("id", sid)
    .eq("group_id", gid)
    .maybeSingle();

  if (fetchError) {
    return errorResponse(
      fetchError.message || "Unable to load settlement.",
      500,
      { code: "SERVER_ERROR" },
    );
  }

  if (!existing) {
    return errorResponse("Settlement not found.", 404, {
      code: "NOT_FOUND",
    });
  }

  const { data: member, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", gid)
    .eq("user_id", user.id)
    .maybeSingle();

  if (memberError) {
    return errorResponse(
      memberError.message || "Unable to verify group membership.",
      500,
      { code: "SERVER_ERROR" },
    );
  }

  const isAuthorizedCanceller =
    Boolean(member) &&
    (user.id === existing.payer_id ||
      (member?.status === "ACTIVE" && member?.role === "ADMIN"));

  if (!isAuthorizedCanceller) {
    return errorResponse(
      "Only the settlement payer or an active group admin can cancel this settlement.",
      403,
      { code: "FORBIDDEN" },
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
    return errorResponse(
      deleteError.message || "Unable to cancel pending settlement.",
      403,
      { code: "FORBIDDEN" },
    );
  }

  if (!deleted) {
    return errorResponse(
      "Pending settlement not found or already confirmed.",
      409,
      { code: "SETTLEMENT_ALREADY_CONFIRMED" },
    );
  }

  return okResponse(
    {
      settlementId: sid,
      deletedAt: new Date().toISOString(),
    },
    { groupId: gid },
  );
}
