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

  const rawName =
    body && typeof body === "object" && "name" in body
      ? String((body as { name?: unknown }).name ?? "").trim()
      : "";

  if (!rawName || rawName.length > 80) {
    return NextResponse.json(
      { error: "Guest name must be between 1 and 80 characters." },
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

  const { data, error } = await supabase.rpc("create_group_guest_member", {
    p_group_id: trimmedGroupId,
    p_name: rawName,
  });

  if (error) {
    const message = error.message || "Unable to add guest member.";
    const status = message.toLowerCase().includes("only active")
      ? 403
      : message.toLowerCase().includes("archived")
        ? 409
        : 400;
    return NextResponse.json({ error: message }, { status });
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.user_id) {
    return NextResponse.json(
      { error: "Unable to create guest member." },
      { status: 500 },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      guest: {
        userId: row.user_id,
        fullName: row.full_name,
        isGuest: Boolean(row.is_guest ?? true),
      },
    },
    { status: 201 },
  );
}
