import { createTransformer } from "@/lib/transform";
import type {
  ExpenseSplitMethod,
  Group,
  GroupCategory,
  GroupMember,
  GroupStatus,
  GroupType,
  MemberRole,
  MemberStatus,
  Notification,
  PaymentRail,
  SplitMode,
  User,
} from "@/types";
import type { ApiResponse, CurrencyCode, Uuid } from "./common";
import { NotificationResource } from "./notifications";

export interface GetShellContextRequest {
  includeNotifications?: boolean;
}

export interface LoadShellContextOutput {
  user: User | null;
  groups: Group[];
  memberships: GroupMember[];
  notifications: Notification[];
}

export interface ShellGroupMemberResource {
  id: Uuid;
  name: string;
  src?: string | null;
  initials?: string;
  sharePercentage?: number;
  shareUnits?: number;
}

export const ShellGroupMemberResource = createTransformer<
  ShellGroupMemberResource,
  ShellGroupMemberResource
>("ShellGroupMemberResource", {
  id: "id",
  name: "name",
  initials: (src) => src.initials,
  sharePercentage: (src) => src.sharePercentage,
  shareUnits: (src) => src.shareUnits,
});

export interface ShellGroupResource {
  id: Uuid;
  name: string;
  slug?: string;
  status: GroupStatus;
  groupType: GroupType;
  category?: GroupCategory;
  baseCurrency: CurrencyCode;
  defaultSplitMode?: SplitMode;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  currentUserRole?: MemberRole | null;
  currentUserStatus?: MemberStatus | null;
  activeSplitCount: number;
  members: ShellGroupMemberResource[];
}

export const ShellGroupResource = createTransformer<
  ShellGroupResource,
  ShellGroupResource
>("ShellGroupResource", {
  id: "id",
  name: "name",
  slug: (src) => src.slug,
  status: "status",
  groupType: "groupType",
  category: (src) => src.category,
  baseCurrency: "baseCurrency",
  defaultSplitMode: (src) => src.defaultSplitMode,
  allowAnyMemberAddExpense: (src) => src.allowAnyMemberAddExpense,
  requireReceiptOver100: (src) => src.requireReceiptOver100,
  currentUserRole: (src) => src.currentUserRole ?? null,
  currentUserStatus: (src) => src.currentUserStatus ?? null,
  activeSplitCount: "activeSplitCount",
  members: (src) => ShellGroupMemberResource.fromMany(src.members),
});

export interface ShellUserResource {
  id: Uuid;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  displayCurrency?: CurrencyCode;
  baseCurrency?: CurrencyCode;
  personalShareCapCents?: number | null;
  autoIncludeInExpenses?: boolean;
  defaultSplitMethod?: ExpenseSplitMethod;
  defaultPaymentRail?: PaymentRail;
}

export const ShellUserResource = createTransformer<
  User & {
    avatarUrl?: string | null;
    defaultSplitMethod?: ExpenseSplitMethod;
    defaultPaymentRail?: PaymentRail;
  },
  ShellUserResource
>("ShellUserResource", {
  id: "id",
  fullName: "full_name",
  email: "email",
  avatarUrl: (src) => src.avatarUrl ?? null,
  displayCurrency: "display_currency",
  baseCurrency: "base_currency",
  personalShareCapCents: "personal_share_cap_cents",
  autoIncludeInExpenses: "auto_include_in_expenses",
  defaultSplitMethod: (src) => src.defaultSplitMethod ?? "EQUAL",
  defaultPaymentRail: (src) => src.defaultPaymentRail ?? "VENMO",
});

export interface ShellContextResource {
  user: ShellUserResource | null;
  groups: ShellGroupResource[];
  notifications: NotificationResource[];
}

export const ShellContextResource = createTransformer<
  {
    user: (User & {
      avatarUrl?: string | null;
      defaultSplitMethod?: ExpenseSplitMethod;
      defaultPaymentRail?: PaymentRail;
    }) | null;
    groups: ShellGroupResource[];
    notifications: Notification[];
  },
  ShellContextResource
>("ShellContextResource", {
  user: (src) => (src.user ? ShellUserResource.from(src.user) : null),
  groups: (src) => ShellGroupResource.fromMany(src.groups),
  notifications: (src) => NotificationResource.fromMany(src.notifications),
});

export type GetShellContextResponse = ApiResponse<ShellContextResource>;
