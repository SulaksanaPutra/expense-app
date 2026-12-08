import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { claimGroupGuestMember } from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  if (!trimmedGroupId || !UUID_REGEX.test(trimmedGroupId)) {
    return NextResponse.json(
      {
        error: "Valid group ID UUID is required.",
        code: "INVALID_GROUP_ID",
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

  const record =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const guestUserId =
    typeof record.guestUserId === "string"
      ? record.guestUserId.trim()
      : typeof record.guest_user_id === "string"
        ? record.guest_user_id.trim()
        : "";

  if (!guestUserId || !UUID_REGEX.test(guestUserId)) {
    return NextResponse.json(
      {
        error: "Valid guest_user_id UUID is required.",
        code: "INVALID_GUEST_USER_ID",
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

  const result = await claimGroupGuestMember(supabase, {
    groupId: trimmedGroupId,
    guestUserId,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "CLAIM_GUEST_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: ApiResponse<{
    groupId: string;
    guestUserId: string;
    claimed: true;
  }> = {
    data: {
      groupId: trimmedGroupId,
      guestUserId,
      claimed: true,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}
