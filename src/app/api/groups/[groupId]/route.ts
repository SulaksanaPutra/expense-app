import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import type { UpdateGroupResponse } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  deleteArchivedGroup,
  toShellGroupSummary,
  updateSplitGroup,
  validateUpdateGroupPayload,
} from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Invalid JSON request body.",
        code: "INVALID_JSON",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  const validation = validateUpdateGroupPayload(body);
  if (!validation.ok) {
    return NextResponse.json(
      {
        error: validation.message,
        code: "VALIDATION_ERROR",
        details: validation.errors,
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

  const metaName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : null;

  const result = await updateSplitGroup(
    supabase,
    {
      id: user.id,
      email: user.email,
      fullName: metaName,
    },
    groupId,
    validation.data,
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "UPDATE_GROUP_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: UpdateGroupResponse = {
    data: result.group,
    meta: {
      shellGroup: toShellGroupSummary(result.group),
      invitedEmails: result.invitedEmails,
      removedMemberIds: result.removedMemberIds,
    },
  };

  return NextResponse.json(payload, { status: 200 });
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

  const result = await deleteArchivedGroup(supabase, user.id, groupId);
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        ...(result.code ? { code: result.code } : {}),
        ...(result.unsettledMemberCount !== undefined
          ? { details: { unsettledMemberCount: result.unsettledMemberCount } }
          : {}),
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: ApiResponse<{ groupId: string; groupName: string }> = {
    data: {
      groupId: result.groupId,
      groupName: result.groupName,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}
