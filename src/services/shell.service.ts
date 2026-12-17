import type { ShellGroupResource } from "@/dto/shell";
import { UserResource } from "@/dto/users";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { notificationsService } from "@/services/notifications.service";
import { userSettingsService } from "@/services/user-settings.service";
import { usersService } from "@/services/users.service";
import {
  GROUP_STATUS,
  PAYMENT_RAIL,
  SPLIT_METHOD,
  type Notification,
  type PaymentRail,
  type SplitMethod,
  type User,
} from "@/types";

interface ShellContextData {
  user:
    | (User & {
        avatarUrl?: string | null;
        defaultSplitMethod: SplitMethod;
        defaultPaymentRail: PaymentRail;
      })
    | null;
  groups: ShellGroupResource[];
  notifications: Notification[];
}

async function getContext(
  userId: string,
  options: { includeNotifications?: boolean } = {},
): Promise<ShellContextData> {
  const includeNotifications = options.includeNotifications !== false;

  const [user, userSettings, membershipsResult, notificationsResult] =
    await Promise.all([
      loadOptionalRecord(() => usersService.getById(userId)),
      loadOptionalRecord(() => userSettingsService.getByUserId(userId)),
      loadOptionalRecord(() => groupMembersService.listByUser(userId)),
      includeNotifications
        ? loadOptionalRecord(() =>
            notificationsService.list(userId, { pageSize: 25 }),
          )
        : Promise.resolve(null),
    ]);

  if (!user) {
    return {
      user: null,
      groups: [],
      notifications: [],
    };
  }

  const memberships = membershipsResult ?? [];
  const notifications = notificationsResult?.notifications ?? [];

  const groupIds = memberships.map((membership) => membership.group_id);
  const groups =
    groupIds.length > 0
      ? ((await loadOptionalRecord(() => groupsService.listByIds(groupIds))) ??
        [])
      : [];

  const activeGroups = groups.filter(
    (group) => group.status !== GROUP_STATUS.ARCHIVED,
  );

  const baseUser = UserResource.from(user);
  const enrichedUser = {
    ...user,
    avatarUrl: baseUser.avatarUrl,
    defaultSplitMethod:
      userSettings?.notification_prefs?.default_split_method ??
      SPLIT_METHOD.EQUAL,
    defaultPaymentRail:
      userSettings?.notification_prefs?.payment_methods?.[0]?.rail ??
      PAYMENT_RAIL.VENMO,
  };

  const membershipByGroupId = new Map(
    memberships.map((membership) => [membership.group_id, membership]),
  );
  const shellGroups: ShellGroupResource[] = activeGroups.map((group) => {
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
