import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type { RestoreGroupOutput, RestoreGroupResponse } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { unarchiveGroup } from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

export async function POST(_request: NextRequest, context: RouteContext) {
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

  const result = await unarchiveGroup(supabase, user.id, groupId);
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "RESTORE_GROUP_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const data: RestoreGroupOutput = {
    groupId: result.groupId,
    status: result.status,
    tripAutoArchiveEnabled: result.tripAutoArchiveEnabled,
    tripAutoArchiveDays: result.tripAutoArchiveDays,
    residentialLeasePromptEnabled: result.residentialLeasePromptEnabled,
    leaseEndDate: result.leaseEndDate,
    leasePromptSnoozedUntil: result.leasePromptSnoozedUntil,
    archivedAt: result.archivedAt,
    auditEntry: result.auditEntry,
  };

  return NextResponse.json(
    { data } satisfies RestoreGroupResponse,
    { status: 200 },
  );
}
