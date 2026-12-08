import { z } from "zod";
import type {
  GetShellContextResponse,
  ShellGroupResource,
  ShellUserResource,
} from "@/dto/shell";
import { ValidationError } from "@/lib/errors";
import { loadShellContext } from "@/services/shell.service";
import type { Group, GroupMember, User } from "@/types";
import { mapNotificationToResource } from "./notifications.controller";

const getShellContextSchema = z
  .object({
    includeNotifications: z.boolean().optional(),
  })
  .optional()
  .default({});

function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message || "Request validation failed.";
    throw new ValidationError(firstMessage, parsed.error.flatten());
  }
  return parsed.data;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "LS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function mapShellUser(user: User | null): ShellUserResource | null {
  if (!user) return null;
  const prefs = user.notification_prefs ?? {};
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    avatarUrl: null,
    displayCurrency: user.display_currency || user.base_currency || "USD",
    baseCurrency: user.base_currency || "USD",
    personalShareCapCents: user.personal_share_cap_cents,
    autoIncludeInExpenses: user.auto_include_in_expenses,
    defaultSplitMethod: prefs.default_split_method ?? "EQUAL",
    defaultPaymentRail: prefs.payment_methods?.[0]?.rail ?? "VENMO",
  };
}

function mapShellGroup(
  group: Group,
  memberships: GroupMember[],
  user: User | null,
): ShellGroupResource {
  const selfMembership = memberships.find((m) => m.group_id === group.id);
  const selfName = user?.full_name?.trim() || user?.email?.trim() || "You";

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
}

export async function getShellContextController(
  rawInput: unknown = {},
): Promise<GetShellContextResponse> {
  const request = parseInput(getShellContextSchema, rawInput);
  const { user, groups, memberships, notifications } =
    await loadShellContext(request);

  return {
    data: {
      user: mapShellUser(user),
      groups: groups.map((group) => mapShellGroup(group, memberships, user)),
      notifications: notifications.map(mapNotificationToResource),
    },
  };
}
