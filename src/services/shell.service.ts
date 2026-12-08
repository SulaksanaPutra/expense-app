import type { ActionResult } from "@/dto/common";
import type {
  GetShellContextRequest,
  LoadShellContextOutput,
} from "@/dto/shell";
import type { Group, Notification } from "@/types";
import {
  getAuthenticatedMemberships,
  getAuthenticatedProfile,
  getRequestSupabaseClient,
} from "./session.service";

export async function loadShellContext(
  request: GetShellContextRequest = {},
): Promise<ActionResult<LoadShellContextOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: true,
      data: {
        user: null,
        groups: [],
        memberships: [],
        notifications: [],
      },
    };
  }

  const [user, memberships] = await Promise.all([
    getAuthenticatedProfile(),
    getAuthenticatedMemberships(),
  ]);

  if (!user) {
    return {
      ok: true,
      data: {
        user: null,
        groups: [],
        memberships: [],
        notifications: [],
      },
    };
  }

  const includeNotifications = request.includeNotifications !== false;

  const [groupsRes, notificationsRes] = await Promise.all([
    supabase
      .from("groups")
      .select("*")
      .neq("status", "ARCHIVED")
      .order("created_at", { ascending: true }),
    includeNotifications
      ? supabase
          .from("notifications")
          .select(
            "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
          )
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [] as Notification[], error: null }),
  ]);

  if (groupsRes.error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupsRes.error.message || "Unable to load shell groups.",
    };
  }

  if (notificationsRes.error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        notificationsRes.error.message ||
        "Unable to load shell notifications.",
    };
  }

  const groups: Group[] = groupsRes.data ?? [];
  const notifications: Notification[] = notificationsRes.data ?? [];

  return {
    ok: true,
    data: {
      user,
      groups,
      memberships,
      notifications,
    },
  };
}
