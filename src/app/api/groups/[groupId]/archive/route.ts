import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type { ArchiveGroupOutput, ArchiveGroupResponse } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { archiveGroup } from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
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

  let reason: string | undefined;
  try {
    const body = (await request.json().catch(() => null)) as {
      reason?: unknown;
    } | null;
    if (body && typeof body.reason === "string") {
      reason = body.reason;
    }
  } catch {
    reason = undefined;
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

  const result = await archiveGroup(supabase, user.id, groupId, reason);
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "ARCHIVE_GROUP_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const data: ArchiveGroupOutput = {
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
    { data } satisfies ArchiveGroupResponse,
    { status: 200 },
  );
}
