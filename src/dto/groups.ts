import { createTransformer } from "@/lib/transform";
import type {
  Group,
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  SplitMode,
} from "@/types";
import type { ApiResponse } from "./common";

export interface ListGroupsRequest {
  status?: GroupStatus;
  cycleSlug?: string;
  q?: string;
}

export interface CreateGroupRequest {
  name: string;
  category: GroupCategory;
  groupType?: GroupType;
  baseCurrency: string;
  splitMode: SplitMode;
  operationalBudgetCents?: number | null;
  billingCycleAnchorDay: number;
  memberEmails?: string[];
  guestNames?: string[];
}

export interface GroupMemberShareInput {
  userId: string;
  sharePercentage?: number;
  shareUnits?: number;
}

export interface GroupMemberShareResource {
  userId: string;
  sharePercentage: number;
  shareUnits: number;
}

export interface UpdateGroupRequest {
  groupId: string;
  name?: string;
  category?: GroupCategory;
  baseCurrency?: string;
  splitMode?: SplitMode;
  cycleResetDay?: number;
  memberShares?: GroupMemberShareInput[];
}

export interface ListGroupsOutput {
  groups: Group[];
}

interface ArchiveGroupOutput {
  groupId: string;
  status: GroupStatus;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  leasePromptSnoozedUntil: string | null;
  archivedAt: string | null;
}

export interface GroupResource {
  id: string;
  name: string;
  slug: string;
  groupType: GroupType;
  category: GroupCategory;
  status: GroupStatus;
  baseCurrency: string;
  splitMode: SplitMode;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay: number;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  zeroBalanceSince: string | null;
  leasePromptSnoozedUntil: string | null;
  archivedAt: string | null;
  archivedBy: string | null;
  inviteToken: string;
  inviteTokenVersion: number;
  createdBy: string | null;
  currentUserRole: MemberRole | null;
  createdAt: string;
  updatedAt: string;
}

export const GroupResource = createTransformer<
  Group & { currentUserRole: MemberRole | null },
  GroupResource
>("GroupResource", {
  id: "id",
  name: "name",
  slug: "slug",
  groupType: "group_type",
  category: "category",
  status: "status",
  baseCurrency: "base_currency",
  splitMode: "split_mode",
  operationalBudgetCents: "operational_budget_cents",
  billingCycleAnchorDay: "billing_cycle_anchor_day",
  cycleResetDay: "cycle_reset_day",
  tripAutoArchiveEnabled: "trip_auto_archive_enabled",
  tripAutoArchiveDays: "trip_auto_archive_days",
  residentialLeasePromptEnabled: "residential_lease_prompt_enabled",
  zeroBalanceSince: "zero_balance_since",
  leasePromptSnoozedUntil: "lease_prompt_snoozed_until",
  archivedAt: "archived_at",
  archivedBy: "archived_by",
  inviteToken: "invite_token",
  inviteTokenVersion: "invite_token_version",
  createdBy: "created_by",
  currentUserRole: "currentUserRole",
  createdAt: "created_at",
  updatedAt: "updated_at",
});

export interface ArchiveGroupResource {
  groupId: string;
  status: GroupStatus;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  leasePromptSnoozedUntil: string | null;
  archivedAt: string | null;
}

export const ArchiveGroupResource = createTransformer<
  ArchiveGroupOutput,
  ArchiveGroupResource
>("ArchiveGroupResource", {
  groupId: "groupId",
  status: "status",
  tripAutoArchiveEnabled: "tripAutoArchiveEnabled",
  tripAutoArchiveDays: "tripAutoArchiveDays",
  residentialLeasePromptEnabled: "residentialLeasePromptEnabled",
  leasePromptSnoozedUntil: "leasePromptSnoozedUntil",
  archivedAt: "archivedAt",
});

export type ListGroupsResponse = ApiResponse<
  GroupResource[],
  { cycleSlug?: string; totalCount?: number }
>;

export type CreateGroupResponse = ApiResponse<GroupResource>;

export type UpdateGroupResponse = ApiResponse<
  GroupResource,
  { memberShares?: GroupMemberShareResource[] }
>;

export type ArchiveGroupResponse = ApiResponse<ArchiveGroupResource>;

export type RestoreGroupResponse = ApiResponse<ArchiveGroupResource>;
