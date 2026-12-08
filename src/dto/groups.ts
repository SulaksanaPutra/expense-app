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

export interface GroupSimplifiedDebtResource {
  payerId: Uuid;
  payerName: string;
  recipientId: Uuid;
  recipientName: string;
  amountCents: number;
  currency: CurrencyCode;
}

export interface GroupCycleLockStatusResource {
  cycleSlug: string;
  isCurrentCycleClosed: boolean;
  autoSettleOnReset: boolean;
  cycleResetDay: number;
}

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

export interface UpdateGroupRatiosResource {
  group: GroupResource;
  auditEntry?: GroupAuditLogResource;
}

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
