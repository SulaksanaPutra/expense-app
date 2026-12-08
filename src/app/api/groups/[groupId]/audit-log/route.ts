import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type { ListGroupAuditLogsResponse } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { getGroupAuditLogs } from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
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

  const result = await getGroupAuditLogs(supabase, user.id, groupId.trim());
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "AUDIT_LOG_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: ListGroupAuditLogsResponse = {
    data: result.entries,
    meta: {
      groupId: result.groupId,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}
