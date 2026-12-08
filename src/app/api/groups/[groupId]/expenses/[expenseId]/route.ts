import type { NextRequest } from "next/server";
import { errorResponse, okResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { hydrateExpenseResources } from "@/services/expenses";
import {
  softDeleteGroupExpense,
  updateGroupExpense,
} from "@/services/groups/ledger-guards";
import type {
  ExpenseSplitMethod,
  SplitBreakdownItem,
} from "@/dto/expenses";

interface RouteContext {
  params: Promise<{ groupId: string; expenseId: string }>;
}

function normalizeSplitBreakdownInput(
  raw: unknown,
): SplitBreakdownItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map((item) => {
    const rec = (item && typeof item === "object" ? item : {}) as Record<
      string,
      unknown
    >;
    return {
      user_id:
        typeof rec.user_id === "string"
          ? rec.user_id
          : typeof rec.userId === "string"
            ? rec.userId
            : "",
      share_cents: Number(
        rec.share_cents !== undefined ? rec.share_cents : rec.shareCents,
      ),
      ...(rec.percentage !== undefined
        ? { percentage: Number(rec.percentage) }
        : {}),
      ...(rec.shares !== undefined ? { shares: Number(rec.shares) } : {}),
    };
  });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const { groupId, expenseId } = await context.params;
  if (!groupId?.trim() || !expenseId?.trim()) {
    return errorResponse("Group ID and Expense ID are required.", 400, {
      code: "INVALID_PARAMS",
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON request body.", 400, {
      code: "INVALID_JSON",
    });
  }

  if (!body || typeof body !== "object") {
    return errorResponse("Invalid request payload.", 400, {
      code: "INVALID_PAYLOAD",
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
    key: `group-expenses-write:${user.id}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return errorResponse("Too many requests. Please try again shortly.", 429, {
      code: "RATE_LIMITED",
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    });
  }

  const record = body as Record<string, unknown>;
  const paidByRaw = record.paidBy ?? record.paid_by;
  const amountCentsRaw = record.amountCents ?? record.amount_cents;
  const expenseDateRaw = record.expenseDate ?? record.expense_date;
  const splitMethodRaw = record.splitMethod ?? record.split_method;
  const splitBreakdownRaw = record.splitBreakdown ?? record.split_breakdown;
  const receiptUrlRaw =
    record.receiptUrl !== undefined ? record.receiptUrl : record.receipt_url;

  const result = await updateGroupExpense(supabase, {
    groupId: groupId.trim(),
    expenseId: expenseId.trim(),
    userId: user.id,
    paidBy: typeof paidByRaw === "string" ? paidByRaw : undefined,
    description:
      typeof record.description === "string" ? record.description : "",
    category:
      typeof record.category === "string" ? record.category : "General",
    amountCents: Number(amountCentsRaw),
    expenseDate: typeof expenseDateRaw === "string" ? expenseDateRaw : undefined,
    splitMethod:
      typeof splitMethodRaw === "string"
        ? (splitMethodRaw as ExpenseSplitMethod)
        : undefined,
    splitBreakdown: normalizeSplitBreakdownInput(splitBreakdownRaw),
    receiptUrl:
      receiptUrlRaw === undefined
        ? undefined
        : typeof receiptUrlRaw === "string"
          ? receiptUrlRaw
          : null,
  });

  if (!result.ok) {
    return errorResponse(result.message, result.status, {
      code: result.code,
    });
  }

  const [hydrated] = await hydrateExpenseResources(
    supabase,
    [result.expense],
    user.id,
  );

  return okResponse(hydrated, {
    revisionId: result.revision?.id ?? null,
    notificationCount: result.notifications.length,
  });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const { groupId, expenseId } = await context.params;
  if (!groupId?.trim() || !expenseId?.trim()) {
    return errorResponse("Group ID and Expense ID are required.", 400, {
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
    key: `group-expenses-write:${user.id}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return errorResponse("Too many requests. Please try again shortly.", 429, {
      code: "RATE_LIMITED",
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    });
  }

  const result = await softDeleteGroupExpense(supabase, {
    groupId: groupId.trim(),
    expenseId: expenseId.trim(),
    userId: user.id,
  });

  if (!result.ok) {
    return errorResponse(result.message, result.status, {
      code: result.code,
    });
  }

  return okResponse(
    {
      expenseId: result.expenseId,
      deletedAt: result.deletedAt,
    },
    { groupId: result.groupId },
  );
}
