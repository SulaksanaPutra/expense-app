import type { ShellContextOutput, ShellGroupOutput } from "@/dto/shell";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import { queryGroupMembersByUser } from "@/services/readers/group-members";
import { queryGroupsByIds } from "@/services/readers/groups";
import { queryNotificationsByUser } from "@/services/readers/notifications";
import { queryUserSettingsByUserId } from "@/services/readers/user-settings";
import { queryUserById } from "@/services/readers/users";
import { sessionService } from "@/services/session.service";
import { GROUP_STATUS, PAYMENT_RAIL, SPLIT_METHOD } from "@/types";

async function getContext(
  userId: string,
  options: { includeNotifications?: boolean } = {},
): Promise<ShellContextOutput> {
  const supabase = await sessionService.getClient();
  const includeNotifications = options.includeNotifications !== false;

  const [user, userSettings, membershipsResult, notificationsResult] =
    await Promise.all([
      loadOptionalRecord(async () => queryUserById(supabase, userId)),
      loadOptionalRecord(async () =>
        queryUserSettingsByUserId(supabase, userId),
      ),
      loadOptionalRecord(async () => queryGroupMembersByUser(supabase, userId)),
      includeNotifications
        ? loadOptionalRecord(async () =>
            queryNotificationsByUser(supabase, userId, { rangeEnd: 24 }),
          )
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
          queryGroupsByIds(supabase, uniqueGroupIds),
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
