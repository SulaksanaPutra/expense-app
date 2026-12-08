import type {
  CloseBillingCycleOutput,
  CloseBillingCycleRequest,
  ListBillingCyclesOutput,
  ListBillingCyclesRequest,
} from "@/dto/billing-cycles";
import {
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
import { getBillingCycleDateRange } from "@/services/engines/expense-ledger";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type { GroupMember } from "@/types";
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

export async function listBillingCycles(
  request: ListBillingCyclesRequest,
): Promise<ListBillingCyclesOutput> {
  const { supabase, memberships } = await resolveAuthContext();
  const isMember = memberships.some((m) => m.group_id === request.groupId);
  if (!isMember) {
    throw new ForbiddenError(
      "You do not have access to this group's billing cycles.",
    );
  }

  const { data: rows, error } = await supabase
    .from("billing_cycles")
    .select("*")
    .eq("group_id", request.groupId)
    .order("period_start", { ascending: false });

  if (error) {
    throw new InternalServerError(
      error.message || "Unable to load billing cycles.",
      "SERVER_ERROR",
    );
  }

  return {
    billingCycles: rows ?? [],
  };
}

export async function closeBillingCycle(
  request: CloseBillingCycleRequest,
): Promise<CloseBillingCycleOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    throw new ForbiddenError(
      "Only active group admins can close a billing cycle.",
    );
  }

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, status, billing_cycle_anchor_day")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    throw new InternalServerError(
      groupErr.message || "Unable to verify group.",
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
    throw new InternalServerError(
      fetchErr.message || "Unable to check existing billing cycle.",
      "SERVER_ERROR",
    );
  }

  if (existing && existing.status === "CLOSED") {
    throw new ConflictError(
      "This billing cycle is already closed.",
      "CYCLE_ALREADY_CLOSED",
    );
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
    throw new InternalServerError(
      upsertErr?.message || "Unable to close billing cycle.",
      "SERVER_ERROR",
    );
  }

  const { data: candidateExpenses } = await supabase
    .from("expenses")
    .select("id, expense_date")
    .eq("group_id", request.groupId)
    .eq("is_locked", false)
    .is("deleted_at", null);

  const idsToLock = (candidateExpenses ?? [])
    .filter((exp) => {
      const day = exp.expense_date.slice(0, 10);
      return day >= periodStart && day <= periodEnd;
    })
    .map((exp) => exp.id);

  let lockedExpenseCount = idsToLock.length;
  if (idsToLock.length > 0) {
    const { data: updatedRows } = await supabase
      .from("expenses")
      .update({ is_locked: true })
      .in("id", idsToLock)
      .eq("group_id", request.groupId)
      .eq("is_locked", false)
      .select("id");
    if (Array.isArray(updatedRows)) {
      lockedExpenseCount = updatedRows.length;
    }
  } else {
    const { data: updatedRows } = await supabase
      .from("expenses")
      .update({ is_locked: true })
      .eq("group_id", request.groupId)
      .eq("is_locked", false)
      .is("deleted_at", null)
      .gte("expense_date", periodStart)
      .lte("expense_date", periodEnd)
      .select("id");
    if (Array.isArray(updatedRows)) {
      lockedExpenseCount = updatedRows.length;
    }
  }

  return {
    billingCycle: closedCycle,
    lockedExpenseCount,
  };
}
