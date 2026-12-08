import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  DeletePasskeyResponse,
  ListPasskeysResponse,
} from "@/dto/settings";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  deleteSupabasePasskey,
  listSupabasePasskeys,
} from "@/services/settings";

export async function GET() {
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

  const passkeys = await listSupabasePasskeys(supabase);

  return NextResponse.json<ListPasskeysResponse>(
    {
      data: passkeys,
      meta: { managedBy: "supabase_auth" },
    },
    { status: 200 },
  );
}

export async function POST() {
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

  return NextResponse.json<ApiErrorResponse>(
    {
      error:
        "Direct metadata passkey enrollment is disabled. Use cryptographic WebAuthn registration via Supabase Auth (registerPasskey).",
      code: "PASSKEY_UNSUPPORTED",
    },
    { status: 501 },
  );
}

export async function DELETE(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  const passkeyId =
    body &&
    typeof body === "object" &&
    typeof (body as Record<string, unknown>).passkeyId === "string"
      ? ((body as Record<string, unknown>).passkeyId as string).trim()
      : "";

  if (!passkeyId) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Passkey ID is required." },
      { status: 400 },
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

  const result = await deleteSupabasePasskey(supabase, passkeyId);
  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      { error: result.message },
      { status: result.status },
    );
  }

  return NextResponse.json<DeletePasskeyResponse>(
    {
      data: {
        removedPasskeyId: result.removedPasskeyId,
        passkeys: result.passkeys,
        managedBy: "supabase_auth",
      },
    },
    { status: 200 },
  );
}
