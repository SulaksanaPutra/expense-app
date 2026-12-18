import type { GroupResource, ListGroupsResponse } from "@/dto/groups";
import type {
  ListNotificationsResponse,
  NotificationResource,
} from "@/dto/notifications";
import type { SettlementResource } from "@/dto/settlements";
import type {
  GetShellContextResponse,
  ShellContextResource,
  ShellMembershipResource,
  ShellUserResource,
} from "@/dto/shell";
import type {
  GetUserSettingsResponse,
  UserSettingResource,
} from "@/dto/user-settings";
import {
  fetchJsonOrEmptyList,
  fetchJsonOrNull,
  HttpRequestError,
} from "@/utils/http";

export function composeShellState(params: {
  shell: ShellContextResource | null;
  groups: GroupResource[];
  userSettings: UserSettingResource | null;
  notifications: NotificationResource[];
}): {
  user:
    | (ShellUserResource & {
        autoIncludeInExpenses?: boolean;
        defaultSplitMethod?: UserSettingResource["notificationPrefs"]["defaultSplitMethod"];
        defaultPaymentRail?: NonNullable<SettlementResource["paymentRail"]>;
      })
    | null;
  groups: Array<
    Pick<
      GroupResource,
      "id" | "name" | "status" | "groupType" | "baseCurrency"
    > &
      Partial<
        Pick<
          GroupResource,
          "slug" | "category" | "splitMode" | "currentUserRole"
        >
      > & {
        currentUserStatus?: ShellMembershipResource["status"] | null;
        activeSplitCount: number;
      }
  >;
  notifications: NotificationResource[];
} {
  const { shell, groups, userSettings, notifications } = params;
  if (!shell?.user) {
    return {
      user: null,
      groups: [],
      notifications: [],
    };
  }

  const membershipByGroupId = new Map(
    shell.memberships.map((membership) => [membership.groupId, membership]),
  );

  const activeGroups: Array<
    Pick<
      GroupResource,
      "id" | "name" | "status" | "groupType" | "baseCurrency"
    > &
      Partial<
        Pick<
          GroupResource,
          "slug" | "category" | "splitMode" | "currentUserRole"
        >
      > & {
        currentUserStatus?: ShellMembershipResource["status"] | null;
        activeSplitCount: number;
      }
  > = groups
    .filter((group) => group.status !== "ARCHIVED")
    .map((group) => {
      const selfMembership = membershipByGroupId.get(group.id);
      return {
        id: group.id,
        name: group.name,
        slug: group.slug,
        status: group.status,
        groupType: group.groupType,
        category: group.category,
        baseCurrency: group.baseCurrency,
        splitMode: group.splitMode,
        currentUserRole: selfMembership?.role ?? group.currentUserRole ?? null,
        currentUserStatus: selfMembership?.status ?? null,
        activeSplitCount: 0,
      };
    });

  const user: ShellUserResource & {
    autoIncludeInExpenses?: boolean;
    defaultSplitMethod?: UserSettingResource["notificationPrefs"]["defaultSplitMethod"];
    defaultPaymentRail?: NonNullable<SettlementResource["paymentRail"]>;
  } = {
    ...shell.user,
    autoIncludeInExpenses: userSettings?.autoIncludeInExpenses ?? true,
    defaultSplitMethod:
      userSettings?.notificationPrefs.defaultSplitMethod ?? "EQUAL",
    defaultPaymentRail: "VENMO",
  };

  return {
    user,
    groups: activeGroups,
    notifications,
  };
}

async function resolveOptionalListResponse<T extends { data: unknown[] }>(
  url: string,
  init: RequestInit,
): Promise<T> {
  try {
    return await fetchJsonOrEmptyList<T>(url, init);
  } catch (err) {
    if (err instanceof HttpRequestError && err.status === 401) {
      return { data: [] } as unknown as T;
    }
    throw err;
  }
}

export async function requestShellBootstrap(
  signal?: AbortSignal,
): Promise<ReturnType<typeof composeShellState>> {
  const init: RequestInit = signal
    ? { cache: "no-store", signal }
    : { cache: "no-store" };

  const [shellRes, groupsRes, userSettingsRes, notificationsRes] =
    await Promise.all([
      fetchJsonOrNull<GetShellContextResponse>("/api/shell", init),
      resolveOptionalListResponse<ListGroupsResponse>("/api/groups", init),
      (async (): Promise<GetUserSettingsResponse | null> => {
        try {
          return await fetchJsonOrNull<GetUserSettingsResponse>(
            "/api/settings/user",
            init,
          );
        } catch (err) {
          if (err instanceof HttpRequestError && err.status === 401) {
            return null;
          }
          throw err;
        }
      })(),
      resolveOptionalListResponse<ListNotificationsResponse>(
        "/api/notifications?limit=25",
        init,
      ),
    ]);

  return composeShellState({
    shell: shellRes?.data ?? null,
    groups: groupsRes.data,
    userSettings: userSettingsRes?.data ?? null,
    notifications: notificationsRes.data,
  });
}
