import * as React from "react";
import { AppShell } from "@/components/shell";
import type {
  ShellGroupMember,
  ShellGroupSummary,
  ShellNotificationItem,
  ShellUserSummary,
} from "@/components/shell";
import { mapDbNotificationToShellItem } from "@/components/shell/notifications";
import { getAuthenticatedUser, hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

const loadShellContext = React.cache(async function loadShellContext(): Promise<{
  user: ShellUserSummary | null;
  groups: ShellGroupSummary[];
  notifications: ShellNotificationItem[];
}> {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return { user: null, groups: [], notifications: [] };
  }

  const metaName =
    typeof authUser.user_metadata?.full_name === "string"
      ? authUser.user_metadata.full_name
      : undefined;
  const metaAvatarUrl =
    typeof authUser.user_metadata?.avatar_url === "string"
      ? authUser.user_metadata.avatar_url
      : null;

  let shellUser: ShellUserSummary = {
    id: authUser.id,
    fullName: metaName || authUser.email || "LedgerSplit User",
    email: authUser.email ?? "",
    avatarUrl: metaAvatarUrl,
    displayCurrency: "USD",
    baseCurrency: "USD",
    autoIncludeInExpenses: true,
  };

  if (!hasSupabaseEnv()) {
    return { user: shellUser, groups: [], notifications: [] };
  }

  try {
    const supabase = await createClient();

    const [profileRes, groupsRes, notificationsResult] =
      await Promise.all([
        supabase
          .from("users")
          .select(
            "id, full_name, email, base_currency, display_currency, personal_share_cap_cents, auto_include_in_expenses, notification_prefs",
          )
          .eq("id", authUser.id)
          .maybeSingle(),
        supabase
          .from("groups")
          .select(
            "id, name, slug, group_type, category, status, base_currency, default_split_mode, allow_any_member_add_expense, require_receipt_over_100",
          )
          .neq("status", "ARCHIVED")
          .order("created_at", { ascending: true }),
        supabase
          .from("notifications")
          .select(
            "id, type, title, description, delta_cents, currency, href, is_read, created_at",
          )
          .eq("user_id", authUser.id)
          .order("created_at", { ascending: false })
          .limit(25),
      ]);

    let profile = profileRes.data;
    if (profileRes.error && (profileRes.error.code === "42703" || profileRes.error.code === "PGRST204")) {
      const fb = await supabase
        .from("users")
        .select("id, full_name, email, base_currency, personal_share_cap_cents, notification_prefs")
        .eq("id", authUser.id)
        .maybeSingle();
      profile = fb.data ? ({ ...fb.data, display_currency: fb.data.base_currency, auto_include_in_expenses: true } as typeof profile) : null;
    }

    let groupRows = groupsRes.data;
    if (groupsRes.error && (groupsRes.error.code === "42703" || groupsRes.error.code === "PGRST204")) {
      const fb = await supabase
        .from("groups")
        .select("id, name, slug, group_type, status, base_currency, default_split_mode")
        .neq("status", "ARCHIVED")
        .order("created_at", { ascending: true });
      groupRows = (fb.data ?? []).map((g) => ({
        ...g,
        category: g.group_type === "RESIDENTIAL" ? "HOME" : g.group_type === "TRIP" ? "TRIP" : "UTILITIES",
        allow_any_member_add_expense: true,
        require_receipt_over_100: false,
      })) as typeof groupRows;
    }

    const notifications: ShellNotificationItem[] = (
      notificationsResult?.data ?? []
    ).map(mapDbNotificationToShellItem);

    if (profile) {
      const rawPrefs = (
        profile.notification_prefs &&
        typeof profile.notification_prefs === "object"
          ? profile.notification_prefs
          : {}
      ) as Record<string, unknown>;
      const rawSplitMethod = rawPrefs.default_split_method;
      const defaultSplitMethod =
        rawSplitMethod === "EQUAL" ||
        rawSplitMethod === "PERCENTAGE" ||
        rawSplitMethod === "EXACT" ||
        rawSplitMethod === "SHARES"
          ? rawSplitMethod
          : undefined;
      const rawPaymentMethods = Array.isArray(rawPrefs.payment_methods)
        ? rawPrefs.payment_methods
        : [];
      const defaultPm = rawPaymentMethods.find(
        (pm): pm is { rail?: unknown; is_default?: unknown } =>
          Boolean(pm) &&
          typeof pm === "object" &&
          Boolean((pm as { is_default?: unknown }).is_default),
      );
      const rawRail =
        defaultPm && typeof defaultPm.rail === "string"
          ? defaultPm.rail
          : undefined;
      const defaultPaymentRail =
        rawRail === "VENMO" ||
        rawRail === "APPLE_CARD" ||
        rawRail === "CASH" ||
        rawRail === "OTHER"
          ? rawRail
          : undefined;

      const resolvedCurrency =
        profile.display_currency || profile.base_currency || "USD";

      shellUser = {
        id: profile.id,
        fullName: profile.full_name || shellUser.fullName,
        email: profile.email || shellUser.email,
        avatarUrl: metaAvatarUrl,
        displayCurrency: resolvedCurrency,
        baseCurrency: resolvedCurrency,
        instantSettlementTag: null,
        personalShareCapCents:
          profile.personal_share_cap_cents !== null &&
          profile.personal_share_cap_cents !== undefined
            ? Number(profile.personal_share_cap_cents)
            : null,
        autoIncludeInExpenses:
          typeof profile.auto_include_in_expenses === "boolean"
            ? profile.auto_include_in_expenses
            : true,
        defaultSplitMethod,
        defaultPaymentRail,
      };
    }

    if (!groupRows || groupRows.length === 0) {
      return { user: shellUser, groups: [], notifications };
    }

    const groupIds = groupRows.map((g) => g.id);

    const [membersRes, expenseCountResults] = await Promise.all([
      supabase
        .from("group_members")
        .select("group_id, user_id, role, status, share_percentage, share_units, joined_at")
        .in("group_id", groupIds)
        .order("joined_at", { ascending: true }),
      Promise.all(
        groupIds.map((id) =>
          supabase
            .from("expenses")
            .select("id", { count: "exact", head: true })
            .eq("group_id", id)
            .is("deleted_at", null),
        ),
      ),
    ]);

    let memberRows = membersRes.data;
    if (membersRes.error && (membersRes.error.code === "42703" || membersRes.error.code === "PGRST204")) {
      const fb = await supabase
        .from("group_members")
        .select("group_id, user_id, role, status, share_percentage, joined_at")
        .in("group_id", groupIds)
        .order("joined_at", { ascending: true });
      memberRows = (fb.data ?? []).map((m) => ({
        ...m,
        share_units: 1,
      })) as typeof memberRows;
    }

    const activeMemberRows = (memberRows ?? []).filter(
      (m) => m.status === "ACTIVE",
    );
    const currentUserStatusByGroup = new Map<string, "ACTIVE" | "FORMER_MEMBER">();
    const currentUserRoleByGroup = new Map<string, "ADMIN" | "MEMBER">();
    for (const row of memberRows ?? []) {
      if (row.user_id === authUser.id) {
        currentUserStatusByGroup.set(row.group_id, row.status);
        currentUserRoleByGroup.set(row.group_id, row.role);
      }
    }

    const userIds = Array.from(
      new Set(activeMemberRows.map((m) => m.user_id)),
    );

    const usersById = new Map<string, { id: string; full_name: string }>();
    if (userIds.length > 0) {
      const { data: userRows } = await supabase
        .from("users")
        .select("id, full_name")
        .in("id", userIds);
      for (const u of userRows ?? []) {
        usersById.set(u.id, u);
      }
    }

    const membersByGroup = new Map<string, ShellGroupMember[]>();
    for (const row of activeMemberRows) {
      const memberProfile = usersById.get(row.user_id);
      const list = membersByGroup.get(row.group_id) ?? [];
      list.push({
        id: row.user_id,
        name: memberProfile?.full_name || "Member",
        sharePercentage: Number(row.share_percentage ?? 0),
        shareUnits: Number(row.share_units ?? 1),
      });
      membersByGroup.set(row.group_id, list);
    }

    const splitCountByGroup = new Map<string, number>();
    groupIds.forEach((id, idx) => {
      splitCountByGroup.set(id, expenseCountResults[idx]?.count ?? 0);
    });

    const groups: ShellGroupSummary[] = groupRows.map((g) => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      groupType: g.group_type,
      category: g.category,
      status: g.status,
      baseCurrency: g.base_currency,
      defaultSplitMode: g.default_split_mode,
      simplifyDebts: true,
      allowAnyMemberAddExpense: g.allow_any_member_add_expense !== false,
      requireReceiptOver100: g.require_receipt_over_100 === true,
      currentUserRole: currentUserRoleByGroup.get(g.id) ?? null,
      currentUserStatus: currentUserStatusByGroup.get(g.id) ?? null,
      activeSplitCount: splitCountByGroup.get(g.id) ?? 0,
      members: membersByGroup.get(g.id) ?? [],
    }));

    return { user: shellUser, groups, notifications };
  } catch {
    return { user: shellUser, groups: [], notifications: [] };
  }
});

export default async function AuthenticatedAppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { user, groups, notifications } = await loadShellContext();

  return (
    <React.Suspense
      fallback={<div className="min-h-screen w-full bg-surface" />}
    >
      <AppShell groups={groups} user={user} initialNotifications={notifications}>
        {children}
      </AppShell>
    </React.Suspense>
  );
}
