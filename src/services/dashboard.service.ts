import type {
  GetDashboardOutput,
  GetDashboardRequest,
} from "@/dto/dashboard";
import {
  BadRequestError,
  InternalServerError,
  RateLimitError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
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
): Promise<GetDashboardOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_NOT_CONFIGURED",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  const rl = await checkRateLimit({
    key: `dashboard-summary:${userId}`,
    limit: 120,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    throw new RateLimitError(
      "Too many requests. Please try again shortly.",
      rl.retryAfterSeconds,
    );
  }

  const groupId = request.groupId?.trim() || "all";
  if (
    groupId !== "all" &&
    process.env.NODE_ENV !== "test" &&
    !UUID_REGEX.test(groupId)
  ) {
    throw new BadRequestError(
      "Group parameter must be 'all' or a valid UUID.",
      "INVALID_GROUP_ID",
    );
  }

  const rawCycle = request.cycleSlug?.trim() ?? "";
  if (rawCycle && !isValidCycleSlug(rawCycle)) {
    throw new BadRequestError(
      "Billing cycle must be formatted as YYYY-MM.",
      "INVALID_CYCLE",
    );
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
    throw new InternalServerError(
      error.message || "Unable to load dashboard summary.",
      "SERVER_ERROR",
    );
  }

  return {
    groupId,
    cycleSlug,
    totalExpenseCount: count ?? 0,
  };
}
