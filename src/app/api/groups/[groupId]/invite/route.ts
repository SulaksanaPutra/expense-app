import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { sendGroupEmailInvite } from "@/services/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

interface EmailInviteResource {
  id: string;
  groupId: string;
  invitedEmail: string;
  status: "PENDING";
  expiresAt: string;
  createdAt: string;
  invitePath: string;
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

  const rawEmail =
    body &&
    typeof body === "object" &&
    typeof (body as Record<string, unknown>).email === "string"
      ? ((body as Record<string, unknown>).email as string)
      : "";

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

  const trimmedGroupId = groupId.trim();
  const rl = await checkRateLimit({
    key: `invite:${user.id}:${trimmedGroupId}`,
    limit: 20,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: "Too many invite requests. Please try again shortly.",
        code: "RATE_LIMITED",
      } satisfies ApiErrorResponse,
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  const metaName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : null;

  const result = await sendGroupEmailInvite(
    supabase,
    {
      id: user.id,
      email: user.email,
      fullName: metaName,
    },
    trimmedGroupId,
    rawEmail,
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "INVITE_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: ApiResponse<EmailInviteResource> = {
    data: result.invite,
  };

  return NextResponse.json(payload, { status: 201 });
}
