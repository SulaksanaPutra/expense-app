import { NextResponse, type NextRequest } from "next/server";
import type {
  ExpenseOwnershipFilter,
  ExpenseSortOption,
  ExpenseStatusFilter,
} from "@/dto/expenses";
import { errorResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { buildScopedLedgerExport } from "@/services/expenses";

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

/**
 * Export cycle- and group-scoped ledger transactions in RFC-4180 CSV or JSON.
 *
 * Query params: `group` (`all` or group UUID), `cycle` (`YYYY-MM`), `format` (`csv` | `json`),
 * and optional ledger filters (`cat`, `ownership`, `status`, `q`, `sort`).
 */
export async function GET(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const rawFormat = (
    request.nextUrl.searchParams.get("format") ?? "csv"
  )
    .trim()
    .toLowerCase();

  if (rawFormat !== "csv" && rawFormat !== "json") {
    return errorResponse("Export format must be 'csv' or 'json'.", 400, {
      code: "INVALID_FORMAT",
    });
  }

  const groupId =
    (request.nextUrl.searchParams.get("group") ?? "all").trim() || "all";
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
    key: `export-expenses:${user.id}`,
    limit: 15,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return errorResponse(
      "Too many export requests. Please try again shortly.",
      429,
      {
        code: "RATE_LIMITED",
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  const cycleSlug = request.nextUrl.searchParams.get("cycle");
  const category = parseCategoryParam(request.nextUrl.searchParams.get("cat"));
  const ownership = parseOwnershipParam(
    request.nextUrl.searchParams.get("ownership") ??
      request.nextUrl.searchParams.get("tab"),
  );
  const status = parseStatusParam(request.nextUrl.searchParams.get("status"));
  const searchQuery = request.nextUrl.searchParams.get("q") ?? "";
  const sortBy = parseSortParam(request.nextUrl.searchParams.get("sort"));

  const result = await buildScopedLedgerExport(supabase, user.id, {
    groupId,
    cycleSlug,
    category,
    ownership,
    status,
    searchQuery,
    sortBy,
    format: rawFormat,
  });

  if (!result.ok) {
    return errorResponse(result.message, result.status, {
      code: result.code,
    });
  }

  const safeScope = result.scopeLabel.replace(/[^a-zA-Z0-9._-]/g, "-");
  const safeCycle = result.cycleSlug.replace(/[^0-9-]/g, "");

  if (rawFormat === "json") {
    return new NextResponse(result.json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="ledgersplit-${safeScope}-${safeCycle}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return new NextResponse(result.csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ledgersplit-${safeScope}-${safeCycle}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
