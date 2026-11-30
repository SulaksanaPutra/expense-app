import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const { groupId } = await context.params;
  const trimmedGroupId = groupId?.trim() ?? "";
  if (!trimmedGroupId) {
    return NextResponse.json(
      { error: "Group ID is required." },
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

  if (!guestUserId) {
    return NextResponse.json(
      { error: "guest_user_id is required." },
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

  const { error } = await supabase.rpc("claim_group_guest_member", {
    p_group_id: trimmedGroupId,
    p_guest_user_id: guestUserId,
  });

  if (error) {
    return NextResponse.json(
      { error: error.message || "Unable to claim guest profile." },
      { status: 400 },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
