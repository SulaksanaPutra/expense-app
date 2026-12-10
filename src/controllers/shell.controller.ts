import { z } from "zod";
import {
  type GetShellContextResponse,
  type ShellGroupResource,
  type ShellUserResource,
  ShellContextResource,
} from "@/dto/shell";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { notificationsService } from "@/services/notifications.service";
import { sessionService } from "@/services/session.service";
import { userSettingsService } from "@/services/user-settings.service";
import { usersService } from "@/services/users.service";
import {
  GROUP_STATUS,
  PAYMENT_RAIL,
  SPLIT_METHOD,
} from "@/types";

async function loadOptionalRecord<T, F = T>(
  loader: () => Promise<T>,
  fallback: F,
): Promise<T | F> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return fallback;
    }
    throw err;
  }
}

async function getContext(
  rawInput: unknown = {},
): Promise<GetShellContextResponse> {
  const request = parseInput(
    z
      .object({
        includeNotifications: z.boolean().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getOptionalUserId();
  if (!userId) {
    return {
      data: ShellContextResource.from({
        user: null,
        groups: [],
        notifications: [],
      }),
    };
  }

  const includeNotifications = request.includeNotifications !== false;

  const [user, userSettings, memberships, notificationsResult] =
    await Promise.all([
      loadOptionalRecord(() => usersService.getById(userId), null),
      loadOptionalRecord(() => userSettingsService.getByUserId(userId), null),
      loadOptionalRecord(() => groupMembersService.listByUser(userId), []),
      includeNotifications
        ? loadOptionalRecord(
            () => notificationsService.list(userId, { pageSize: 25 }),
            {
              notifications: [] as Awaited<
                ReturnType<typeof notificationsService.list>
              >["notifications"],
            },
          )
        : Promise.resolve({
            notifications: [] as Awaited<
              ReturnType<typeof notificationsService.list>
            >["notifications"],
          }),
    ]);

  if (!user) {
    return {
      data: ShellContextResource.from({
        user: null,
        groups: [],
        notifications: [],
      }),
    };
  }

  const groupIds = memberships.map((membership) => membership.group_id);
  const groups =
    groupIds.length > 0
      ? await loadOptionalRecord(() => groupsService.listByIds(groupIds), [])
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
  const shellGroups = activeGroups.map((group) => {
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

  const data: GetShellContextResponse["data"] & {
    user: ShellUserResource | null;
    groups: ShellGroupResource[];
  } = ShellContextResource.from({
      user: enrichedUser,
      groups: shellGroups,
      notifications: notificationsResult.notifications,
    });
  return { data };
}

export const shellController = {
  getContext,
};
