import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { closeGroupBillingCycle } from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

interface CloseBillingCycleResource {
  billingCycle: {
    id: string;
    groupId: string;
    periodStart: string;
    periodEnd: string;
    status: string;
    closedAt: string | null;
    closedBy: string | null;
  };
  lockedExpenseCount: number;
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      {
        error: "Supabase environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
    );
  }

  const { groupId } = await context.params;
  if (!groupId || !groupId.trim()) {
    return NextResponse.json(
      {
        error: "Group ID is required.",
        code: "MISSING_GROUP_ID",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json(
      {
        error: "Invalid JSON request body.",
        code: "INVALID_JSON",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        error: "Invalid request payload.",
        code: "INVALID_PAYLOAD",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      {
        error: "Authentication required.",
        code: "UNAUTHORIZED",
      } satisfies ApiErrorResponse,
      { status: 401 },
    );
  }

  const record = body as Record<string, unknown>;
  const cycleSlug =
    typeof record.cycleSlug === "string"
      ? record.cycleSlug.trim()
      : typeof record.cycle === "string"
        ? record.cycle.trim()
        : undefined;
  const periodStart =
    typeof record.periodStart === "string"
      ? record.periodStart.trim()
      : typeof record.period_start === "string"
        ? record.period_start.trim()
        : undefined;
  const periodEnd =
    typeof record.periodEnd === "string"
      ? record.periodEnd.trim()
      : typeof record.period_end === "string"
        ? record.period_end.trim()
        : undefined;

  const result = await closeGroupBillingCycle(supabase, {
    groupId: groupId.trim(),
    userId: user.id,
    cycleSlug,
    periodStart,
    periodEnd,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        ...(result.code ? { code: result.code } : {}),
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: ApiResponse<CloseBillingCycleResource> = {
    data: {
      billingCycle: {
        id: result.billingCycle.id,
        groupId: result.billingCycle.group_id,
        periodStart: result.billingCycle.period_start,
        periodEnd: result.billingCycle.period_end,
        status: result.billingCycle.status,
        closedAt: result.billingCycle.closed_at ?? null,
        closedBy: result.billingCycle.closed_by ?? null,
      },
      lockedExpenseCount: result.lockedExpenseCount,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}
