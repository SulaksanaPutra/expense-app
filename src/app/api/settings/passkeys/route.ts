import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import type { EnrolledPasskey } from "@/lib/settings/security";
import { createClient } from "@/lib/supabase/server";

async function listSupabasePasskeys(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<EnrolledPasskey[]> {
  if (typeof supabase.auth.passkey?.list !== "function") {
    return [];
  }

  try {
    const { data, error } = await supabase.auth.passkey.list();
    if (error || !Array.isArray(data)) {
      return [];
    }

    return data.map((item) => ({
      id: item.id,
      credentialId: item.id,
      name: item.friendly_name?.trim() || "Passkey",
      createdAt: item.created_at,
      lastUsedAt: item.last_used_at ?? null,
      provider: "supabase",
    }));
  } catch {
    return [];
  }
}

export async function GET() {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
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
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const passkeys = await listSupabasePasskeys(supabase);

  return NextResponse.json(
    {
      ok: true,
      passkeys,
      managedBy: "supabase_auth",
    },
    { status: 200 },
  );
}

export async function POST() {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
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
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  return NextResponse.json(
    {
      error:
        "Direct metadata passkey enrollment is disabled. Use cryptographic WebAuthn registration via Supabase Auth (registerPasskey).",
    },
    { status: 501 },
  );
}

export async function DELETE(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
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
    return NextResponse.json(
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
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  if (typeof supabase.auth.passkey?.delete !== "function") {
    return NextResponse.json(
      {
        error:
          "Passkey deletion is managed via Supabase Auth (supabase.auth.passkey.delete).",
      },
      { status: 501 },
    );
  }

  const { error: deleteError } = await supabase.auth.passkey.delete({
    passkeyId,
  });

  if (deleteError) {
    return NextResponse.json(
      { error: deleteError.message || "Failed to remove passkey." },
      { status: 400 },
    );
  }

  const passkeys = await listSupabasePasskeys(supabase);

  return NextResponse.json(
    {
      ok: true,
      removedPasskeyId: passkeyId,
      passkeys,
      managedBy: "supabase_auth",
    },
    { status: 200 },
  );
}
