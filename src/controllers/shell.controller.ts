import { z } from "zod";
import {
  type GetShellContextResponse,
  ShellContextResource,
} from "@/dto/shell";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { notificationsService } from "@/services/notifications.service";
import { sessionService } from "@/services/session.service";
import { shellService } from "@/services/shell.service";
import { userSettingsService } from "@/services/user-settings.service";
import { usersService } from "@/services/users.service";
import {
  GROUP_STATUS,
  type Group,
  type GroupMember,
  type Notification,
  type User,
  type UserSetting,
} from "@/types";

async function loadOptionalRecord<T>(
  loader: () => Promise<T>,
  fallback: T,
): Promise<T> {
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
      loadOptionalRecord<User | null>(
        () => usersService.getById(userId),
        null,
      ),
      loadOptionalRecord<UserSetting | null>(
        () => userSettingsService.getByUserId(userId),
        null,
      ),
      loadOptionalRecord<GroupMember[]>(
        () => groupMembersService.listByUser(userId),
        [],
      ),
      includeNotifications
        ? loadOptionalRecord<{ notifications: Notification[] }>(
            () => notificationsService.list(userId, { pageSize: 25 }),
            { notifications: [] },
          )
        : Promise.resolve({ notifications: [] as Notification[] }),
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
      ? await loadOptionalRecord<Group[]>(
          () => groupsService.listByIds(groupIds),
          [],
        )
      : [];

  const activeGroups = groups.filter(
    (group) => group.status !== GROUP_STATUS.ARCHIVED,
  );

  const baseUser = UserResource.from(user);
  const enrichedUser = {
    ...user,
    avatarUrl: baseUser.avatarUrl,
    defaultSplitMethod: shellService.resolveDefaultSplitMethod(
      user,
      userSettings,
    ),
    defaultPaymentRail: shellService.resolveDefaultPaymentRail(
      user,
      userSettings,
    ),
  };

  return {
    data: ShellContextResource.from({
      user: enrichedUser,
      groups: shellService.buildShellGroups(activeGroups, memberships),
      notifications: notificationsResult.notifications,
    }),
  };
}

export const shellController = {
  getContext,
};
