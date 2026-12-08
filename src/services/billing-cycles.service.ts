import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CloseBillingCycleOutput,
  CloseBillingCycleRequest,
  ListBillingCyclesOutput,
  ListBillingCyclesRequest,
} from "@/dto/billing-cycles";
import type { ActionResult } from "@/dto/common";
import { getBillingCycleDateRange } from "@/services/engines/expense-ledger";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type { GroupMember } from "@/types";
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

export async function listBillingCycles(
  request: ListBillingCyclesRequest,
): Promise<ActionResult<ListBillingCyclesOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const isMember = memberships.some((m) => m.group_id === request.groupId);
  if (!isMember) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "You do not have access to this group's billing cycles.",
    };
  }

  const { data: rows, error } = await supabase
    .from("billing_cycles")
    .select("*")
    .eq("group_id", request.groupId)
    .order("period_start", { ascending: false });

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to load billing cycles.",
    };
  }

  return {
    ok: true,
    data: {
      billingCycles: rows ?? [],
    },
  };
}

export async function closeBillingCycle(
  request: CloseBillingCycleRequest,
): Promise<ActionResult<CloseBillingCycleOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can close a billing cycle.",
    };
  }

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, status, billing_cycle_anchor_day")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupErr.message || "Unable to verify group.",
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

  const cycleSlug = parseCycleParam(request.cycleSlug);
  const { periodStart, periodEnd } = getBillingCycleDateRange(
    cycleSlug,
    group.billing_cycle_anchor_day ?? 1,
  );

  const { data: existing, error: fetchErr } = await supabase
    .from("billing_cycles")
    .select("*")
    .eq("group_id", request.groupId)
    .eq("period_start", periodStart)
    .eq("period_end", periodEnd)
    .maybeSingle();

  if (fetchErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchErr.message || "Unable to check existing billing cycle.",
    };
  }

  if (existing && existing.status === "CLOSED") {
    return {
      ok: false,
      status: 409,
      code: "CYCLE_ALREADY_CLOSED",
      error: "This billing cycle is already closed.",
    };
  }

  const nowIso = new Date().toISOString();
  const { data: closedCycle, error: upsertErr } = existing
    ? await supabase
        .from("billing_cycles")
        .update({
          status: "CLOSED",
          closed_by: userId,
          closed_at: nowIso,
        })
        .eq("id", existing.id)
        .select("*")
        .single()
    : await supabase
        .from("billing_cycles")
        .insert({
          group_id: request.groupId,
          period_start: periodStart,
          period_end: periodEnd,
          status: "CLOSED",
          closed_by: userId,
          closed_at: nowIso,
        })
        .select("*")
        .single();

  if (upsertErr || !closedCycle) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: upsertErr?.message || "Unable to close billing cycle.",
    };
  }

  const { data: lockedRows } = await supabase
    .from("expenses")
    .update({ is_locked: true })
    .eq("group_id", request.groupId)
    .eq("is_locked", false)
    .is("deleted_at", null)
    .gte("expense_date", periodStart)
    .lte("expense_date", periodEnd)
    .select("id");

  return {
    ok: true,
    data: {
      billingCycle: closedCycle,
      lockedExpenseCount: (lockedRows ?? []).length,
    },
  };
}
