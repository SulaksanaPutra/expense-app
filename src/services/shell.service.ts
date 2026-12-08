import {
  PAYMENT_RAIL,
  SPLIT_METHOD,
  type ExpenseSplitMethod,
  type Group,
  type GroupCategory,
  type GroupMember,
  type GroupStatus,
  type GroupType,
  type MemberRole,
  type MemberStatus,
  type PaymentRail,
  type SplitMode,
  type User,
  type UserSetting,
} from "@/types";

function buildShellGroups(
  groups: Group[],
  memberships: GroupMember[],
): Array<{
  id: string;
  name: string;
  slug?: string;
  status: GroupStatus;
  groupType: GroupType;
  category?: GroupCategory;
  baseCurrency: string;
  splitMode?: SplitMode;
  currentUserRole?: MemberRole | null;
  currentUserStatus?: MemberStatus | null;
  activeSplitCount: number;
}> {
  const membershipByGroupId = new Map(
    memberships.map((membership) => [membership.group_id, membership]),
  );

  return groups.map((group) => {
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
}

function resolveDefaultSplitMethod(
  user: User,
  userSettings: UserSetting | null,
): ExpenseSplitMethod {
  return (
    userSettings?.notification_prefs?.default_split_method ??
    user.notification_prefs?.default_split_method ??
    SPLIT_METHOD.EQUAL
  );
}

function resolveDefaultPaymentRail(
  user: User,
  userSettings: UserSetting | null,
): PaymentRail {
  return (
    userSettings?.notification_prefs?.payment_methods?.[0]?.rail ??
    user.notification_prefs?.payment_methods?.[0]?.rail ??
    PAYMENT_RAIL.VENMO
  );
}

export const shellService = {
  buildShellGroups,
  resolveDefaultSplitMethod,
  resolveDefaultPaymentRail,
};
