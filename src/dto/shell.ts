import type {
  Database,
  ExpenseSplitMethod,
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  MemberStatus,
  PaymentRail,
  SplitMode,
} from "@/types/database";
import type { ApiResponse } from "./common";
import type { NotificationResource } from "./notifications";

/**
 * Authenticated Shell Context 6-Tier Domain DTOs
 * Pure type-only module — zero runtime code.
 */

// ---------------------------------------------------------------------------
// Tier 1: API Request (Client -> BFF)
// ---------------------------------------------------------------------------

export interface GetShellContextRequest {
  includeNotifications?: boolean;
}

// ---------------------------------------------------------------------------
// Tier 2: Service Input (BFF -> Services)
// ---------------------------------------------------------------------------

export interface LoadShellContextInput {
  actorUserId: string;
  email?: string;
  fullName?: string;
  avatarUrl?: string | null;
}

// ---------------------------------------------------------------------------
// Tier 3: DB Entities (Services only — 1:1 Supabase rows)
// ---------------------------------------------------------------------------

export type ShellUserEntity = Database["public"]["Tables"]["users"]["Row"];
export type ShellGroupEntity = Database["public"]["Tables"]["groups"]["Row"];
export type ShellGroupMemberEntity =
  Database["public"]["Tables"]["group_members"]["Row"];

// ---------------------------------------------------------------------------
// Tier 5: API Resources (BFF -> Client UI)
// ---------------------------------------------------------------------------

export interface ShellGroupMemberResource {
  id: string;
  name: string;
  src?: string | null;
  initials?: string;
  sharePercentage?: number;
  shareUnits?: number;
}

export interface ShellGroupResource {
  id: string;
  name: string;
  slug?: string;
  status: GroupStatus;
  groupType: GroupType;
  category?: GroupCategory;
  baseCurrency: string;
  defaultSplitMode?: SplitMode;
  simplifyDebts?: boolean;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  currentUserRole?: MemberRole | null;
  currentUserStatus?: MemberStatus | null;
  activeSplitCount: number;
  members: ShellGroupMemberResource[];
}

export interface ShellUserResource {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  displayCurrency?: string;
  baseCurrency?: string;
  instantSettlementTag?: string | null;
  personalShareCapCents?: number | null;
  autoIncludeInExpenses?: boolean;
  defaultSplitMethod?: ExpenseSplitMethod;
  defaultPaymentRail?: PaymentRail;
  receiptStorageUsedBytes?: number;
}

export interface ShellContextResource {
  user: ShellUserResource | null;
  groups: ShellGroupResource[];
  notifications: NotificationResource[];
}

// ---------------------------------------------------------------------------
// Tier 4: Service Output (Services -> SSR / BFF)
// ---------------------------------------------------------------------------

export type LoadShellContextOutput = ShellContextResource;

// ---------------------------------------------------------------------------
// Tier 6: API Response (BFF -> Client UI)
// ---------------------------------------------------------------------------

export type GetShellContextResponse = ApiResponse<ShellContextResource>;
