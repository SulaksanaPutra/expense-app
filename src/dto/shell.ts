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
import type { NotificationResource } from "./notifications";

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

export interface ShellContextResource {
  user: ShellUserResource | null;
  groups: ShellGroupResource[];
  notifications: NotificationResource[];
}

export type GetShellContextResponse = ApiResponse<ShellContextResource>;
