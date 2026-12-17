import { createTransformer } from "@/lib/transform";
import type {
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  MemberStatus,
  Notification,
  PaymentRail,
  SplitMethod,
  SplitMode,
  User,
} from "@/types";
import type { ApiResponse } from "./common";
import { NotificationResource } from "./notifications";

export interface ShellGroupOutput {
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
}

export interface ShellContextOutput {
  user:
    | (User & {
        avatarUrl?: string | null;
        defaultSplitMethod: SplitMethod;
        defaultPaymentRail: PaymentRail;
      })
    | null;
  groups: ShellGroupOutput[];
  notifications: Notification[];
}

export interface ShellGroupResource {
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
}

const ShellGroupResource = createTransformer<
  ShellGroupOutput,
  ShellGroupResource
>("ShellGroupResource", {
  id: "id",
  name: "name",
  slug: (src) => src.slug,
  status: "status",
  groupType: "groupType",
  category: (src) => src.category,
  baseCurrency: "baseCurrency",
  splitMode: (src) => src.splitMode,
  currentUserRole: (src) => src.currentUserRole ?? null,
  currentUserStatus: (src) => src.currentUserStatus ?? null,
  activeSplitCount: "activeSplitCount",
});

export interface ShellUserResource {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  displayCurrency?: string;
  baseCurrency?: string;
  personalShareCapCents?: number | null;
  defaultSplitMethod?: SplitMethod;
  defaultPaymentRail?: PaymentRail;
}

const ShellUserResource = createTransformer<
  User & {
    avatarUrl?: string | null;
    defaultSplitMethod: SplitMethod;
    defaultPaymentRail: PaymentRail;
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
  defaultSplitMethod: "defaultSplitMethod",
  defaultPaymentRail: "defaultPaymentRail",
});

type ShellNotificationResource = NotificationResource;

export interface ShellContextResource {
  user: ShellUserResource | null;
  groups: ShellGroupResource[];
  notifications: ShellNotificationResource[];
}

export const ShellContextResource = createTransformer<
  ShellContextOutput,
  ShellContextResource
>("ShellContextResource", {
  user: (src) => (src.user ? ShellUserResource.from(src.user) : null),
  groups: (src) => ShellGroupResource.fromMany(src.groups),
  notifications: (src) => NotificationResource.fromMany(src.notifications),
});

export type GetShellContextResponse = ApiResponse<ShellContextResource>;
