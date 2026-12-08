import { createTransformer } from "@/lib/transform";
import type {
  Group,
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  SplitMode,
} from "@/types";
import type { GroupAuditLogResource } from "./audit-logs";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
import type { GroupMemberResource } from "./group-members";
import type { ReminderCooldownResource } from "./reminders";

export interface ListGroupsRequest {
  cycleSlug?: string;
  includeArchived?: boolean;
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
  defaultSplitMode: SplitMode;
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
  defaultSplitMode?: SplitMode;
  cycleResetDay?: number;
  autoSettleOnReset?: boolean;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  sendCycleCloseReminders?: boolean;
  allocations?: GroupRatioAllocationRequest[];
  addMemberEmails?: string[];
  removeMemberIds?: Uuid[];
}

export interface UpdateGroupRatiosRequest {
  groupId: Uuid;
  defaultSplitMode: SplitMode;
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
  cycleSlug: string;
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

export interface GroupPeerBalanceResource {
  userId: Uuid;
  name: string;
  netBalanceCents: number;
  paidThisPeriodCents: number;
  shareThisPeriodCents: number;
}

export const GroupPeerBalanceResource = createTransformer<
  GroupPeerBalanceResource,
  GroupPeerBalanceResource
>("GroupPeerBalanceResource", {
  userId: "userId",
  name: "name",
  netBalanceCents: "netBalanceCents",
  paidThisPeriodCents: "paidThisPeriodCents",
  shareThisPeriodCents: "shareThisPeriodCents",
});

export interface GroupSimplifiedDebtResource {
  payerId: Uuid;
  payerName: string;
  recipientId: Uuid;
  recipientName: string;
  amountCents: number;
  currency: CurrencyCode;
}

export const GroupSimplifiedDebtResource = createTransformer<
  GroupSimplifiedDebtResource,
  GroupSimplifiedDebtResource
>("GroupSimplifiedDebtResource", {
  payerId: "payerId",
  payerName: "payerName",
  recipientId: "recipientId",
  recipientName: "recipientName",
  amountCents: "amountCents",
  currency: "currency",
});

export interface GroupCycleLockStatusResource {
  cycleSlug: string;
  isCurrentCycleClosed: boolean;
  autoSettleOnReset: boolean;
  cycleResetDay: number;
}

export const GroupCycleLockStatusResource = createTransformer<
  GroupCycleLockStatusResource,
  GroupCycleLockStatusResource
>("GroupCycleLockStatusResource", {
  cycleSlug: "cycleSlug",
  isCurrentCycleClosed: "isCurrentCycleClosed",
  autoSettleOnReset: "autoSettleOnReset",
  cycleResetDay: "cycleResetDay",
});

export interface GroupResource {
  id: Uuid;
  name: string;
  slug: string;
  groupType: GroupType;
  category?: GroupCategory;
  status: GroupStatus;
  baseCurrency: CurrencyCode;
  defaultSplitMode: SplitMode;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay?: number;
  autoSettleOnReset?: boolean;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  sendCycleCloseReminders?: boolean;
  tripAutoArchiveEnabled?: boolean;
  tripAutoArchiveDays?: number;
  residentialLeasePromptEnabled?: boolean;
  zeroBalanceSince?: IsoDateString | null;
  leasePromptSnoozedUntil?: IsoDateString | null;
  shouldPromptLeaseArchive?: boolean;
  archivedAt?: IsoDateString | null;
  inviteToken: string | null;
  inviteTokenVersion?: number;
  cycleTurnoverCents: number;
  totalSettledCents?: number;
  cycleTransactionCount: number;
  userNetLedgerCents: number;
  isFullySettled: boolean;
  isCurrentCycleClosed?: boolean;
  lockStatus?: GroupCycleLockStatusResource;
  peerBalances?: GroupPeerBalanceResource[];
  simplifiedDebts?: GroupSimplifiedDebtResource[];
  members: GroupMemberResource[];
  currentUserRole: MemberRole | null;
  auditLogs?: GroupAuditLogResource[];
}

export type GroupResourceSource = Group & {
  cycleTurnoverCents: number;
  cycleTransactionCount: number;
  userNetLedgerCents: number;
  isFullySettled: boolean;
  members: GroupMemberResource[];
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
  defaultSplitMode: "default_split_mode",
  operationalBudgetCents: "operational_budget_cents",
  billingCycleAnchorDay: "billing_cycle_anchor_day",
  cycleResetDay: "cycle_reset_day",
  autoSettleOnReset: "auto_settle_on_reset",
  allowAnyMemberAddExpense: "allow_any_member_add_expense",
  requireReceiptOver100: "require_receipt_over_100",
  sendCycleCloseReminders: "send_cycle_close_reminders",
  tripAutoArchiveEnabled: "trip_auto_archive_enabled",
  tripAutoArchiveDays: "trip_auto_archive_days",
  residentialLeasePromptEnabled: "residential_lease_prompt_enabled",
  zeroBalanceSince: "zero_balance_since",
  leasePromptSnoozedUntil: "lease_prompt_snoozed_until",
  archivedAt: "archived_at",
  inviteToken: "invite_token",
  inviteTokenVersion: "invite_token_version",
  cycleTurnoverCents: "cycleTurnoverCents",
  cycleTransactionCount: "cycleTransactionCount",
  userNetLedgerCents: "userNetLedgerCents",
  isFullySettled: "isFullySettled",
  members: "members",
  currentUserRole: "currentUserRole",
});

export interface ArchiveGroupResource {
  groupId: Uuid;
  status: GroupStatus;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  leasePromptSnoozedUntil: IsoDateString | null;
  archivedAt: IsoDateString | null;
  auditEntry?: GroupAuditLogResource;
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

export interface UpdateGroupRatiosResource {
  group: GroupResource;
  auditEntry?: GroupAuditLogResource;
}

export const UpdateGroupRatiosResource = createTransformer<
  UpdateGroupRatiosResource,
  UpdateGroupRatiosResource
>("UpdateGroupRatiosResource", {
  group: "group",
});

export type ListGroupsResponse = ApiResponse<
  GroupResource[],
  {
    archivedGroups: GroupResource[];
    cycleSlug: string;
    reminderCooldowns: ReminderCooldownResource[];
  }
>;

export type CreateGroupResponse = ApiResponse<GroupResource>;

export type UpdateGroupResponse = ApiResponse<GroupResource>;

export type UpdateGroupRatiosResponse = ApiResponse<UpdateGroupRatiosResource>;

export type ArchiveGroupResponse = ApiResponse<ArchiveGroupResource>;

export type RestoreGroupResponse = ApiResponse<ArchiveGroupResource>;
