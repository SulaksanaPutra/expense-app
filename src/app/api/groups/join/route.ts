import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type { JoinGroupResponse } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { acceptGroupInvite } from "@/services/groups";

export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv() || !hasSupabaseAdminEnv()) {
    return NextResponse.json(
      {
        error: "Supabase invite onboarding environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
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

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        error: "Request body must be a JSON object.",
        code: "INVALID_PAYLOAD",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const slug = typeof record.slug === "string" ? record.slug.trim() : "";
  const token = typeof record.token === "string" ? record.token.trim() : "";

  if (!slug) {
    return NextResponse.json(
      {
        error: "Group slug is required.",
        code: "MISSING_SLUG",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  if (!token) {
    return NextResponse.json(
      {
        error: "Invite token is required.",
        code: "MISSING_TOKEN",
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
        error: "Authentication required to accept an invite.",
        code: "UNAUTHORIZED",
      } satisfies ApiErrorResponse,
      { status: 401 },
    );
  }

  const rl = await checkRateLimit({
    key: `join:${user.id}`,
    limit: 20,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: "Too many join attempts. Please try again shortly.",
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
      : typeof user.user_metadata?.name === "string"
        ? user.user_metadata.name
        : null;

  const adminSupabase = createAdminClient();
  const result = await acceptGroupInvite(adminSupabase, {
    slug,
    token,
    authUser: {
      id: user.id,
      email: user.email,
      fullName: metaName,
    },
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: result.code,
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: JoinGroupResponse = {
    data: {
      groupId: result.groupId,
      slug: result.slug,
      status: result.groupStatus,
      joinedSharePercentage: result.sharePercentage,
    },
    meta: {
      alreadyMember: result.alreadyMember,
      groupName: result.groupName,
      defaultSplitMode: result.defaultSplitMode,
      activeMemberCount: result.activeMemberCount,
      memberShares: result.memberShares,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}
