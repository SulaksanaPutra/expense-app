import type { NextRequest } from "next/server";
import { errorResponse, okResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { withIdempotency } from "@/lib/security/idempotency";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import {
  dbSettlementToResource,
  listGroupSettlements,
} from "@/services/expenses";
import { createGroupSettlement } from "@/services/groups/ledger-guards";
import type { PaymentRail } from "@/dto/expenses";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const { groupId } = await context.params;
  const trimmedGroupId = groupId?.trim() ?? "";
  if (!trimmedGroupId) {
    return errorResponse("Group ID is required.", 400, {
      code: "INVALID_GROUP_ID",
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
    key: `group-settlements-read:${user.id}`,
    limit: 120,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return errorResponse("Too many requests. Please try again shortly.", 429, {
      code: "RATE_LIMITED",
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    });
  }

  const result = await listGroupSettlements(supabase, {
    actorUserId: user.id,
    groupId: trimmedGroupId,
  });

  if (!result.ok) {
    return errorResponse(result.error, result.status ?? 500, {
      code: result.code,
      details: result.details,
    });
  }

  return okResponse(result.data, {
    groupId: trimmedGroupId,
    count: result.data.length,
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_NOT_CONFIGURED",
    });
  }

  const { groupId } = await context.params;
  const trimmedGroupId = groupId?.trim() ?? "";
  if (!trimmedGroupId) {
    return errorResponse("Group ID is required.", 400, {
      code: "INVALID_GROUP_ID",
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

  const record = body as Record<string, unknown>;
  const payerIdRaw = record.payerId ?? record.payer_id;
  const recipientIdRaw = record.recipientId ?? record.recipient_id;
  const amountCentsRaw = record.amountCents ?? record.amount_cents;
  const paymentRailRaw = record.paymentRail ?? record.payment_rail;
  const settlementHandleIdRaw =
    record.settlementHandleId ?? record.settlement_handle_id;

  const paymentRail =
    paymentRailRaw === undefined || paymentRailRaw === null
      ? "OTHER"
      : typeof paymentRailRaw === "string"
        ? (paymentRailRaw.trim().toUpperCase() as PaymentRail)
        : ("__INVALID__" as PaymentRail);

  return withIdempotency(
    request,
    user.id,
    `POST:/api/groups/${trimmedGroupId}/settlements`,
    async () => {
      const result = await createGroupSettlement(supabase, {
        groupId: trimmedGroupId,
        userId: user.id,
        payerId: typeof payerIdRaw === "string" ? payerIdRaw : "",
        recipientId: typeof recipientIdRaw === "string" ? recipientIdRaw : "",
        amountCents: Number(amountCentsRaw),
        paymentRail,
        settlementHandleId:
          typeof settlementHandleIdRaw === "string" &&
          settlementHandleIdRaw.trim()
            ? settlementHandleIdRaw.trim()
            : null,
      });

      if (!result.ok) {
        return errorResponse(result.message, result.status, {
          code: result.code,
        });
      }

      return okResponse(
        dbSettlementToResource(result.settlement),
        undefined,
        201,
      );
    },
  );
}
