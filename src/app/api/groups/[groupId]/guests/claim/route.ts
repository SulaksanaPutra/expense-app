import { NextResponse, type NextRequest } from "next/server";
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
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const { groupId } = await context.params;
  const trimmedGroupId = groupId?.trim() ?? "";
  if (!trimmedGroupId || !UUID_REGEX.test(trimmedGroupId)) {
    return NextResponse.json(
      { error: "Valid group ID UUID is required." },
      { status: 400 },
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

  const guestUserId =
    body && typeof body === "object" && "guest_user_id" in body
      ? String((body as { guest_user_id?: unknown }).guest_user_id ?? "").trim()
      : "";

  if (!guestUserId || !UUID_REGEX.test(guestUserId)) {
    return NextResponse.json(
      { error: "Valid guest_user_id UUID is required." },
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

  const result = await claimGroupGuestMember(supabase, {
    groupId: trimmedGroupId,
    guestUserId,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.message },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
