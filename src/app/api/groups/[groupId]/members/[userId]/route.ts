import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  RemoveGroupMemberOutput,
  RemoveGroupMemberResponse,
} from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { removeGroupMember } from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string; userId: string }>;
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      {
        error: "Supabase environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
    );
  }

  const { groupId, userId: targetUserId } = await context.params;
  if (!groupId || !groupId.trim() || !targetUserId || !targetUserId.trim()) {
    return NextResponse.json(
      {
        error: "Group ID and target user ID are required.",
        code: "MISSING_PARAMETERS",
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

  const result = await removeGroupMember(
    supabase,
    user.id,
    groupId.trim(),
    targetUserId.trim(),
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: result.code,
        ...(result.netBalanceCents !== undefined
          ? { details: { netBalanceCents: result.netBalanceCents } }
          : {}),
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const data: RemoveGroupMemberOutput = {
    groupId: result.groupId,
    targetUserId: result.targetUserId,
    transition: result.transition,
    netBalanceCents: result.netBalanceCents,
    groupStatus: result.groupStatus,
    memberShares: result.memberShares,
    auditEntry: result.auditEntry,
  };

  return NextResponse.json(
    { data } satisfies RemoveGroupMemberResponse,
    { status: 200 },
  );
}
