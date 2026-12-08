import { z } from "zod";
import {
  type GetShellContextResponse,
  ShellContextResource,
} from "@/dto/shell";
import { parseInput } from "@/lib/validation";
import { loadShellContext } from "@/services/shell.service";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "LS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export async function getShellContextController(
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
  const { user, groups, memberships, notifications } =
    await loadShellContext(request);

  const enrichedUser = user
    ? {
        ...user,
        avatarUrl: null,
        defaultSplitMethod:
          user.notification_prefs?.default_split_method ?? "EQUAL",
        defaultPaymentRail:
          user.notification_prefs?.payment_methods?.[0]?.rail ?? "VENMO",
      }
    : null;

  const selfName = user?.full_name?.trim() || user?.email?.trim() || "You";

  return {
    data: ShellContextResource.from({
      user: enrichedUser,
      groups: groups.map((group) => {
        const selfMembership = memberships.find((m) => m.group_id === group.id);
        return {
          id: group.id,
          name: group.name,
          slug: group.slug,
          status: group.status,
          groupType: group.group_type,
          category: group.category,
          baseCurrency: group.base_currency,
          defaultSplitMode: group.default_split_mode,
          allowAnyMemberAddExpense: group.allow_any_member_add_expense,
          requireReceiptOver100: group.require_receipt_over_100,
          currentUserRole: selfMembership?.role ?? null,
          currentUserStatus: selfMembership?.status ?? null,
          activeSplitCount: 0,
          members: selfMembership
            ? [
                {
                  id: selfMembership.user_id,
                  name: selfName,
                  initials: getInitials(selfName),
                  sharePercentage: selfMembership.share_percentage,
                  shareUnits: selfMembership.share_units,
                },
              ]
            : [],
        };
      }),
      notifications,
    }),
  };
}
