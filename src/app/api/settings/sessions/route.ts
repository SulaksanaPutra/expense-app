import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  GetSecuritySessionsResponse,
  RevokeSessionsResponse,
} from "@/dto/settings";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  buildSecuritySessionsData,
  extractSessionIdFromJwt,
  resolveCurrentSessionId,
  revokeUserSessionsByScope,
  type SessionRevocationScope,
} from "@/services/settings";

function getRequestDeviceMeta(
  request: NextRequest,
  currentSessionId: string | null,
) {
  return {
    userAgent: request.headers.get("user-agent"),
    ipAddress:
      request.headers.get("x-forwarded-for") ||
      request.headers.get("x-real-ip") ||
      null,
    location:
      request.headers.get("x-vercel-ip-city") ||
      request.headers.get("cf-ipcity") ||
      null,
    currentSessionId,
  };
}

export async function GET(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const sessionRes =
    (await supabase.auth.getSession?.()) ?? { data: { session: null } };

  const currentSessionId = extractSessionIdFromJwt(
    sessionRes?.data?.session?.access_token,
  );
  const data = buildSecuritySessionsData(
    user,
    getRequestDeviceMeta(request, currentSessionId),
  );

  return NextResponse.json<GetSecuritySessionsResponse>(
    { data },
    { status: 200 },
  );
}

export async function DELETE(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const authResult = await supabase.auth.getUser();
  const user = authResult?.data?.user ?? null;
  const authError = authResult?.error ?? null;

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const sessionRes =
    (await supabase.auth.getSession?.()) ?? { data: { session: null } };

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  const record = (body && typeof body === "object" ? body : {}) as Record<
    string,
    unknown
  >;
  const rawScope = record.scope;
  const rawSessionId =
    typeof record.sessionId === "string" ? record.sessionId.trim() : "";

  if (
    rawScope !== undefined &&
    rawScope !== "others" &&
    rawScope !== "local"
  ) {
    return NextResponse.json<ApiErrorResponse>(
      { error: 'scope must be "others" or "local".' },
      { status: 400 },
    );
  }

  const explicitScope: SessionRevocationScope | null =
    rawScope === "others" || rawScope === "local" ? rawScope : null;

  if (!explicitScope && !rawSessionId) {
    return NextResponse.json<ApiErrorResponse>(
      { error: 'scope ("others" or "local") is required.' },
      { status: 400 },
    );
  }

  const currentSessionId = extractSessionIdFromJwt(
    sessionRes?.data?.session?.access_token,
  );
  const resolvedScope: SessionRevocationScope =
    explicitScope ??
    (rawSessionId === resolveCurrentSessionId(user.id, currentSessionId)
      ? "local"
      : "others");

  const result = await revokeUserSessionsByScope({
    supabase,
    user,
    scope: resolvedScope,
    currentSessionId,
    requestMeta: getRequestDeviceMeta(request, currentSessionId),
  });

  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      { error: result.message },
      { status: result.status },
    );
  }

  return NextResponse.json<RevokeSessionsResponse>(
    {
      data: {
        scope: result.scope,
        signedOutLocal: result.revokedCurrentSession,
        sessions: result.sessions,
      },
      meta: { message: result.message },
    },
    { status: 200 },
  );
}
