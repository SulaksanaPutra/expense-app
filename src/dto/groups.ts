import { createTransformer } from "@/lib/transform";
import type {
  Group,
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  SplitMode,
} from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";

export interface ListGroupsRequest {
  status?: GroupStatus;
  cycleSlug?: string;
}

export interface GroupRatioAllocationRequest {
  userId: Uuid;
  sharePercentage?: number;
  shareUnits?: number;
}

export interface CreateGroupRequest {
  name: string;
  category: GroupCategory;
  groupType?: GroupType;
  baseCurrency: CurrencyCode;
  splitMode: SplitMode;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  memberEmails: string[];
  guestNames?: string[];
}

export interface UpdateGroupRequest {
  groupId: Uuid;
  name?: string;
  category?: GroupCategory;
  baseCurrency?: CurrencyCode;
  splitMode?: SplitMode;
  cycleResetDay?: number;
  allocations?: GroupRatioAllocationRequest[];
  addMemberEmails?: string[];
  removeMemberIds?: Uuid[];
}

export interface UpdateGroupRatiosRequest {
  groupId: Uuid;
  splitMode: SplitMode;
  allocations: GroupRatioAllocationRequest[];
}

export interface ArchiveGroupRequest {
  groupId: Uuid;
  tripAutoArchiveEnabled?: boolean;
  tripAutoArchiveDays?: number;
  residentialLeasePromptEnabled?: boolean;
  snoozeLeasePromptDays?: number;
}

export interface RestoreGroupRequest {
  groupId: Uuid;
}

export interface DeleteGroupRequest {
  groupId: Uuid;
}

export interface ListGroupsOutput {
  groups: Group[];
}

export interface CreateGroupOutput {
  group: Group;
}

export interface UpdateGroupOutput {
  group: Group;
}

export interface UpdateGroupRatiosOutput {
  group: Group;
}

export interface ArchiveGroupOutput {
  groupId: Uuid;
  status: GroupStatus;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  leasePromptSnoozedUntil: IsoDateString | null;
  archivedAt: IsoDateString | null;
}

export type RestoreGroupOutput = ArchiveGroupOutput;

export interface GroupResource {
  id: Uuid;
  name: string;
  slug: string;
  groupType: GroupType;
  category: GroupCategory;
  status: GroupStatus;
  baseCurrency: CurrencyCode;
  splitMode: SplitMode;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay: number;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  zeroBalanceSince: IsoDateString | null;
  leasePromptSnoozedUntil: IsoDateString | null;
  archivedAt: IsoDateString | null;
  archivedBy: Uuid | null;
  inviteToken: string;
  inviteTokenVersion: number;
  createdBy: Uuid | null;
  currentUserRole: MemberRole | null;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export type GroupResourceSource = Group & {
  currentUserRole: MemberRole | null;
};

export const GroupResource = createTransformer<
  GroupResourceSource,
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
  groupId: Uuid;
  status: GroupStatus;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  leasePromptSnoozedUntil: IsoDateString | null;
  archivedAt: IsoDateString | null;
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

export type UpdateGroupResponse = ApiResponse<GroupResource>;

export type UpdateGroupRatiosResponse = ApiResponse<GroupResource>;

export type ArchiveGroupResponse = ApiResponse<ArchiveGroupResource>;

export type RestoreGroupResponse = ApiResponse<ArchiveGroupResource>;
