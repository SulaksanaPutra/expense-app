import type { NextRequest } from "next/server";
import type {
  ExpenseOwnershipFilter,
  ExpenseSortOption,
  ExpenseStatusFilter,
} from "@/dto/expenses";
import { errorResponse, okResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { isValidCycleSlugParam, listExpenses } from "@/services/expenses";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseOwnershipParam(raw: string | null): ExpenseOwnershipFilter {
  if (raw === "paid-by-me" || raw === "split-with-me") return raw;
  return "all";
}

function parseStatusParam(raw: string | null): ExpenseStatusFilter {
  if (raw === "settled" || raw === "pending") return raw;
  return "all";
}

function parseCategoryParam(raw: string | null): string {
  if (!raw) return "all";
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .trim()
    .slice(0, 64)
    .trim();
  if (!cleaned || cleaned.toLowerCase() === "all") {
    return "all";
  }
  return cleaned;
}

function parseSortParam(raw: string | null): ExpenseSortOption {
  if (
    raw === "date-desc" ||
    raw === "date-asc" ||
    raw === "amount-desc" ||
    raw === "amount-asc" ||
    raw === "share-desc"
  ) {
    return raw;
  }
  return "date-desc";
}

function parsePositiveIntParam(raw: string | null): number | undefined | null {
  if (raw === null || raw.trim() === "") return undefined;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return null;
  }
  return parsed;
}

export async function GET(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const sp = request.nextUrl.searchParams;
  const groupId = (sp.get("group") ?? sp.get("groupId") ?? "all").trim() || "all";
  if (
    groupId !== "all" &&
    process.env.NODE_ENV !== "test" &&
    !UUID_REGEX.test(groupId)
  ) {
    return errorResponse(
      "Group parameter must be 'all' or a valid UUID.",
      400,
      { code: "INVALID_GROUP_ID" },
    );
  }

  const rawCycle = (sp.get("cycle") ?? sp.get("cycleSlug") ?? "").trim();
  if (rawCycle && !isValidCycleSlugParam(rawCycle)) {
    return errorResponse("Billing cycle must be formatted as YYYY-MM.", 400, {
      code: "INVALID_CYCLE",
    });
  }

  const page = parsePositiveIntParam(sp.get("page"));
  const pageSize = parsePositiveIntParam(sp.get("pageSize"));
  if (page === null || pageSize === null) {
    return errorResponse(
      "Pagination parameters page and pageSize must be positive integers.",
      400,
      { code: "INVALID_PAGINATION" },
    );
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
    key: `expenses-summary:${user.id}`,
    limit: 120,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return errorResponse(
      "Too many requests. Please try again shortly.",
      429,
      {
        code: "RATE_LIMITED",
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  const result = await listExpenses(supabase, {
    actorUserId: user.id,
    groupId,
    cycleSlug: rawCycle || undefined,
    category: parseCategoryParam(sp.get("cat") ?? sp.get("category")),
    ownership: parseOwnershipParam(sp.get("ownership") ?? sp.get("tab")),
    status: parseStatusParam(sp.get("status")),
    searchQuery: sp.get("q") ?? sp.get("search") ?? sp.get("searchQuery") ?? "",
    sortBy: parseSortParam(sp.get("sort") ?? sp.get("sortBy")),
    ...(page !== undefined ? { page } : {}),
    ...(pageSize !== undefined ? { pageSize } : {}),
  });

  if (!result.ok) {
    return errorResponse(result.error, result.status ?? 500, {
      code: result.code,
      details: result.details,
    });
  }

  const { expenses, ...meta } = result.data;
  return okResponse(expenses, meta);
}
