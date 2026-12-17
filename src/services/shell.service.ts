import type { ShellContextOutput, ShellGroupOutput } from "@/dto/shell";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import { sessionService } from "@/services/session.service";
import {
  COMMON_DB_SELECT,
  GROUP_STATUS,
  NOTIFICATIONS_COLUMN,
  NOTIFICATIONS_SELECT,
  NOTIFICATIONS_TABLE,
  PAYMENT_RAIL,
  SPLIT_METHOD,
  USER_SETTINGS_COLUMN,
  USER_SETTINGS_TABLE,
  USERS_COLUMN,
  USERS_TABLE,
  type Notification,
} from "@/types";

async function getContext(
  userId: string,
  options: { includeNotifications?: boolean } = {},
): Promise<ShellContextOutput> {
  const supabase = await sessionService.getClient();
  const includeNotifications = options.includeNotifications !== false;

  const [user, userSettings, membershipsResult, notificationsResult] =
    await Promise.all([
      loadOptionalRecord(async () =>
        supabase
          .from(USERS_TABLE.USERS)
          .select(COMMON_DB_SELECT.ALL)
          .eq(USERS_COLUMN.ID, userId)
          .single(),
      ),
      loadOptionalRecord(async () =>
        supabase
          .from(USER_SETTINGS_TABLE.USER_SETTINGS)
          .select(COMMON_DB_SELECT.ALL)
          .eq(USER_SETTINGS_COLUMN.USER_ID, userId)
          .single(),
      ),
      loadOptionalRecord(async () =>
        supabase
          .from("group_members")
          .select("*")
          .eq("user_id", userId)
          .order("joined_at", { ascending: true }),
      ),
      includeNotifications
        ? loadOptionalRecord(async () => {
            const rows = await supabase
              .from(NOTIFICATIONS_TABLE.NOTIFICATIONS)
              .select(NOTIFICATIONS_SELECT.LIST)
              .eq(NOTIFICATIONS_COLUMN.USER_ID, userId)
              .order(NOTIFICATIONS_COLUMN.CREATED_AT, { ascending: false })
              .range(0, 24);
            return rows as Notification[];
          })
        : Promise.resolve(null),
    ]);

  const memberships = user ? (membershipsResult ?? []) : [];
  const notifications = user ? (notificationsResult ?? []) : [];

  const uniqueGroupIds = Array.from(
    new Set(memberships.map((membership) => membership.group_id).filter(Boolean)),
  );
  const groups =
    uniqueGroupIds.length > 0
      ? ((await loadOptionalRecord(async () =>
          supabase
            .from("groups")
            .select("*")
            .in("id", uniqueGroupIds)
            .order("created_at", { ascending: true }),
        )) ?? [])
      : [];

  const activeGroups = groups.filter(
    (group) => group.status !== GROUP_STATUS.ARCHIVED,
  );

  const enrichedUser = user
    ? {
        ...user,
        defaultSplitMethod:
          userSettings?.notification_prefs?.default_split_method ??
          SPLIT_METHOD.EQUAL,
        defaultPaymentRail:
          userSettings?.notification_prefs?.payment_methods?.[0]?.rail ??
          PAYMENT_RAIL.VENMO,
      }
    : null;

  const membershipByGroupId = new Map(
    memberships.map((membership) => [membership.group_id, membership]),
  );
  const shellGroups: ShellGroupOutput[] = activeGroups.map((group) => {
    const selfMembership = membershipByGroupId.get(group.id);
    return {
      id: group.id,
      name: group.name,
      slug: group.slug,
      status: group.status,
      groupType: group.group_type,
      category: group.category,
      baseCurrency: group.base_currency,
      splitMode: group.split_mode,
      currentUserRole: selfMembership?.role ?? null,
      currentUserStatus: selfMembership?.status ?? null,
      activeSplitCount: 0,
    };
  });

  return {
    user: enrichedUser,
    groups: shellGroups,
    notifications,
  };
}

export const shellService = {
  getContext,
};
