import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  ListNotificationsResponse,
  MarkNotificationsReadResponse,
  NotificationResource,
} from "@/dto/notifications";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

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

  const { data, error } = await supabase
    .from("notifications")
    .select(
      "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    return NextResponse.json<ApiErrorResponse>(
      { error: error.message || "Failed to load notifications." },
      { status: 500 },
    );
  }

  const notifications: NotificationResource[] = (data ?? []).map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    description: row.description,
    deltaCents: row.delta_cents,
    currency: row.currency,
    href: row.href,
    isRead: Boolean(row.is_read),
    unread: !row.is_read,
    timestamp: row.created_at,
    createdAt: row.created_at,
    groupId: row.group_id,
    actorId: row.actor_id,
    expenseId: row.expense_id,
    revisionId: row.revision_id,
  }));

  const unreadCount = notifications.filter((item) => !item.isRead).length;

  return NextResponse.json<ListNotificationsResponse>(
    {
      data: notifications,
      meta: { unreadCount },
    },
    { status: 200 },
  );
}

export async function PATCH(request: NextRequest) {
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

  let ids: string[] | null = null;
  let hasIdsField = false;
  try {
    const body = (await request.json().catch(() => null)) as
      | { ids?: unknown }
      | null;
    if (
      body &&
      typeof body === "object" &&
      "ids" in body &&
      body.ids !== undefined
    ) {
      hasIdsField = true;
      if (Array.isArray(body.ids)) {
        ids = body.ids.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0,
        );
      }
    }
  } catch {
    ids = null;
  }

  if (hasIdsField && (!ids || ids.length === 0)) {
    return NextResponse.json<MarkNotificationsReadResponse>(
      { data: { updatedCount: 0 } },
      { status: 200 },
    );
  }

  let query = supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", user.id)
    .eq("is_read", false);

  if (ids && ids.length > 0) {
    query = query.in("id", ids);
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json<ApiErrorResponse>(
      { error: error.message || "Failed to update notifications." },
      { status: 500 },
    );
  }

  return NextResponse.json<MarkNotificationsReadResponse>(
    { data: { updatedCount: ids?.length ?? 0 } },
    { status: 200 },
  );
}
