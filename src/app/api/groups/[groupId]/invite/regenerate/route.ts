import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  GroupInviteResource,
  RegenerateGroupInviteResponse,
} from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { regenerateGroupInviteLink } from "@/services/groups";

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

  const result = await regenerateGroupInviteLink(
    supabase,
    user.id,
    groupId.trim(),
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "REGENERATE_INVITE_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const invite: GroupInviteResource = {
    groupId: result.groupId,
    slug: result.slug,
    inviteToken: result.inviteToken,
    inviteTokenVersion: result.inviteTokenVersion,
    invitePath: result.invitePath,
  };

  const payload: RegenerateGroupInviteResponse = {
    data: invite,
  };

  return NextResponse.json(payload, { status: 200 });
}
