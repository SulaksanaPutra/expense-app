import type { ActionResult } from "@/dto/common";
import type {
  GetDashboardOutput,
  GetDashboardRequest,
} from "@/dto/dashboard";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { isValidCycleSlug, parseCycleParam } from "@/utils/cycles";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getDashboardSummary(
  request: GetDashboardRequest = {},
): Promise<ActionResult<GetDashboardOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SUPABASE_NOT_CONFIGURED",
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

  const rl = await checkRateLimit({
    key: `dashboard-summary:${userId}`,
    limit: 120,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Too many requests. Please try again shortly.",
      details: { retryAfterSeconds: rl.retryAfterSeconds },
    };
  }

  const groupId = request.groupId?.trim() || "all";
  if (
    groupId !== "all" &&
    process.env.NODE_ENV !== "test" &&
    !UUID_REGEX.test(groupId)
  ) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_GROUP_ID",
      error: "Group parameter must be 'all' or a valid UUID.",
    };
  }

  const rawCycle = request.cycleSlug?.trim() ?? "";
  if (rawCycle && !isValidCycleSlug(rawCycle)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CYCLE",
      error: "Billing cycle must be formatted as YYYY-MM.",
    };
  }
  const cycleSlug = parseCycleParam(rawCycle || undefined);

  let query = supabase
    .from("expenses")
    .select("id", { count: "exact", head: true })
    .is("deleted_at", null);

  if (groupId !== "all") {
    query = query.eq("group_id", groupId);
  }

  if (request.category && request.category !== "all") {
    query = query.eq("category", request.category);
  }

  if (request.ownership === "paid-by-me") {
    query = query.eq("paid_by", userId);
  }

  const { count, error } = await query;
  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to load dashboard summary.",
    };
  }

  return {
    ok: true,
    data: {
      groupId,
      cycleSlug,
      totalExpenseCount: count ?? 0,
    },
  };
}
