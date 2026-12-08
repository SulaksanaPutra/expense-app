import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type { CreateGroupGuestResponse } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { createGroupGuestMember } from "@/services/groups";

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
  const trimmedGroupId = groupId?.trim() ?? "";
  if (!trimmedGroupId) {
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

  const rawName =
    body && typeof body === "object" && "name" in body
      ? String((body as { name?: unknown }).name ?? "").trim()
      : "";

  if (!rawName || rawName.length > 80) {
    return NextResponse.json(
      {
        error: "Guest name must be between 1 and 80 characters.",
        code: "INVALID_GUEST_NAME",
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

  const result = await createGroupGuestMember(supabase, {
    actorUserId: user.id,
    groupId: trimmedGroupId,
    name: rawName,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "CREATE_GUEST_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: CreateGroupGuestResponse = {
    data: result.member,
    meta: {
      guest: result.guest,
    },
  };

  return NextResponse.json(payload, { status: 201 });
}
