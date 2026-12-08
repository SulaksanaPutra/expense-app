import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
import type {
  Database,
  GroupAuditEventType,
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  MemberStatus,
  ReminderChannel,
  SplitMode,
} from "@/types/database";

export type {
  GroupAuditEventType,
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  MemberStatus,
  ReminderChannel,
  SplitMode,
};

export interface UserGroupBalanceSummary {
  groupId: string;
  groupName: string;
  groupStatus: GroupStatus;
  baseCurrency: string;
  memberStatus: MemberStatus;
  role: MemberRole;
  netBalanceCents: number;
  formattedBalance: string;
}

/**
 * Groups 6-Tier Domain DTOs
 * Pure type-only module — zero runtime code.
 */

export type GroupAuditCategory = "RATIOS" | "GOVERNANCE" | "LEDGER";

export type AuditLogDisplayEventType =
  | GroupAuditEventType
  | "EXPENSE_ADDED"
  | "EXPENSE_REVISION"
  | "SETTLEMENT_RECORDED";

export type AuditLogUiFilter = "ALL" | "EXPENSES" | "RULES" | "SETTLEMENTS";

export type ReminderDeliveryMode = "sms" | "sandbox_sms" | "push";

// ---------------------------------------------------------------------------
// Tier 1: API Request (Client -> BFF)
// ---------------------------------------------------------------------------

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
  leaseEndDate: IsoDateString | null;
  memberEmails: string[];
  guestNames?: string[];
}

export interface UpdateGroupRequest {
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
  defaultSplitMode: SplitMode;
  allocations: GroupRatioAllocationRequest[];
}

export interface JoinGroupRequest {
  slug: string;
  token: string;
}

export interface RegenerateGroupInviteRequest {
  groupId: Uuid;
}

export interface CreateGroupGuestRequest {
  name: string;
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

export interface LeaveGroupRequest {
  groupId: Uuid;
}

export interface RemoveGroupMemberRequest {
  groupId: Uuid;
  targetUserId: Uuid;
}

export interface ListGroupAuditLogsRequest {
  groupId: Uuid;
  filter?: AuditLogUiFilter;
  searchQuery?: string;
}

export interface SendReminderRequest {
  groupId: Uuid;
  debtorId: Uuid;
  amountCents?: number | null;
}

export interface SendBatchRemindersRequest {
  targets: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    amountCents?: number | null;
  }>;
}

export interface CreateRecurringRuleRequest {
  paidBy: Uuid;
  description: string;
  category: string;
  amountCents: number;
  dayOfMonth: number;
  splitRule: "EQUAL" | "CUSTOM_RATIOS";
}

// ---------------------------------------------------------------------------
// Tier 2: Service Input (BFF -> Services)
// ---------------------------------------------------------------------------

export interface ListGroupsInput extends ListGroupsRequest {
  actorUserId: Uuid;
}

export interface CreateGroupInput extends CreateGroupRequest {
  actorUserId: Uuid;
}

export interface UpdateGroupInput extends UpdateGroupRequest {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface UpdateGroupRatiosInput extends UpdateGroupRatiosRequest {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface JoinGroupInput extends JoinGroupRequest {
  actorUserId: Uuid;
  email?: string | null;
  fullName?: string | null;
}

export interface RegenerateGroupInviteInput {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface CreateGroupGuestInput extends CreateGroupGuestRequest {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface ArchiveGroupInput extends ArchiveGroupRequest {
  actorUserId: Uuid;
}

export interface RestoreGroupInput {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface LeaveGroupInput {
  actorUserId: Uuid;
  groupId: Uuid;
}

export interface RemoveGroupMemberInput {
  actorUserId: Uuid;
  groupId: Uuid;
  targetUserId: Uuid;
}

export interface ListGroupAuditLogsInput extends ListGroupAuditLogsRequest {
  actorUserId: Uuid;
}

export interface SendReminderInput extends SendReminderRequest {
  actorUserId: Uuid;
  nowMs?: number;
}

export interface SendBatchRemindersInput extends SendBatchRemindersRequest {
  actorUserId: Uuid;
  nowMs?: number;
}

export interface CreateRecurringRuleInput extends CreateRecurringRuleRequest {
  actorUserId: Uuid;
  groupId: Uuid;
}

// ---------------------------------------------------------------------------
// Tier 3: DB Entities (Services only — 1:1 Supabase rows)
// ---------------------------------------------------------------------------

export type GroupEntity = Database["public"]["Tables"]["groups"]["Row"];
export type Group = GroupEntity;
export type GroupInsert = Database["public"]["Tables"]["groups"]["Insert"];
export type GroupUpdate = Database["public"]["Tables"]["groups"]["Update"];

export type GroupMemberEntity =
  Database["public"]["Tables"]["group_members"]["Row"];
export type GroupMember = GroupMemberEntity;

export type GroupInviteEntity =
  Database["public"]["Tables"]["group_invites"]["Row"];
export type GroupInvite = GroupInviteEntity;

export type GroupAuditLogEntity =
  Database["public"]["Tables"]["group_audit_logs"]["Row"];
export type GroupAuditLog = GroupAuditLogEntity;

export type ReminderLogEntity =
  Database["public"]["Tables"]["reminder_logs"]["Row"];
export type ReminderLog = ReminderLogEntity;

export type RecurringRuleEntity =
  Database["public"]["Tables"]["recurring_rules"]["Row"];
export type RecurringRule = RecurringRuleEntity;

// ---------------------------------------------------------------------------
// Tier 5: API Resources (BFF -> Client UI)
// ---------------------------------------------------------------------------

export interface GroupMemberResource {
  userId: Uuid;
  name: string;
  email: string;
  role: MemberRole;
  status: MemberStatus;
  sharePercentage: number;
  shareUnits?: number;
  paidThisPeriodCents: number;
  shareThisPeriodCents?: number;
  netBalanceCents: number;
  isCurrentUser: boolean;
  isGuest?: boolean;
}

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
  recipientInstantTag: string | null;
  amountCents: number;
  currency: CurrencyCode;
}

export interface GroupCycleLockStatusResource {
  cycleSlug: string;
  isCurrentCycleClosed: boolean;
  autoSettleOnReset: boolean;
  cycleResetDay: number;
}

export interface GroupAuditLogResource {
  id: Uuid;
  groupId: Uuid;
  category: GroupAuditCategory;
  eventType: AuditLogDisplayEventType;
  actorId: Uuid | null;
  actorName: string;
  summary: string;
  details: string[];
  createdAt: IsoDateString;
  metadata?: Record<string, unknown>;
}

export interface ReminderCooldownResource {
  groupId: Uuid;
  debtorId: Uuid;
  creditorId: Uuid;
  channel: ReminderChannel;
  sentAt: IsoDateString;
  nextAllowedAt: IsoDateString;
  remainingMs: number;
  remainingHours: number;
}

export interface GroupInviteResource {
  groupId: Uuid;
  slug: string;
  inviteToken: string;
  inviteTokenVersion: number;
  invitePath: string;
}

export interface RecurringRuleResource {
  id: Uuid;
  groupId: Uuid;
  paidBy: Uuid;
  createdBy: Uuid | null;
  description: string;
  category: string;
  amountCents: number;
  currency: CurrencyCode;
  frequency: "MONTHLY";
  dayOfMonth: number;
  splitRule: "EQUAL" | "CUSTOM_RATIOS";
  isActive: boolean;
  nextRunDate: IsoDateString;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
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
  simplifyDebts: boolean;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay?: number;
  autoSettleOnReset?: boolean;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  sendCycleCloseReminders?: boolean;
  leaseEndDate: IsoDateString | null;
  tripAutoArchiveEnabled?: boolean;
  tripAutoArchiveDays?: number;
  residentialLeasePromptEnabled?: boolean;
  zeroBalanceSince?: IsoDateString | null;
  leasePromptSnoozedUntil?: IsoDateString | null;
  shouldPromptLeaseArchive?: boolean;
  daysSinceLeaseEnd?: number | null;
  archivedAt?: IsoDateString | null;
  inviteToken: string | null;
  inviteTokenVersion?: number;
  cycleTurnoverCents: number;
  totalSettledCents?: number;
  cycleTransactionCount: number;
  userNetLedgerCents: number;
  recurringRuleCount: number;
  isFullySettled: boolean;
  isCurrentCycleClosed?: boolean;
  lockStatus?: GroupCycleLockStatusResource;
  peerBalances?: GroupPeerBalanceResource[];
  simplifiedDebts?: GroupSimplifiedDebtResource[];
  members: GroupMemberResource[];
  currentUserRole: MemberRole | null;
  auditLogs?: GroupAuditLogResource[];
}

// ---------------------------------------------------------------------------
// Tier 4: Service Output (Services -> SSR / BFF)
// ---------------------------------------------------------------------------

export interface ListGroupsOutput {
  activeGroups: GroupResource[];
  archivedGroups: GroupResource[];
  cycleSlug: string;
  reminderCooldowns: ReminderCooldownResource[];
}

export interface CreateGroupOutput {
  group: GroupResource;
}

export interface UpdateGroupOutput {
  group: GroupResource;
}

export interface UpdateGroupRatiosOutput {
  group: GroupResource;
  auditEntry?: GroupAuditLogResource;
}

export interface JoinGroupOutput {
  groupId: Uuid;
  slug: string;
  status: GroupStatus;
  joinedSharePercentage: number;
}

export type RegenerateGroupInviteOutput = GroupInviteResource;

export interface CreateGroupGuestOutput {
  member: GroupMemberResource;
}

export interface ArchiveGroupOutput {
  groupId: Uuid;
  status: GroupStatus;
  tripAutoArchiveEnabled: boolean;
  tripAutoArchiveDays: number;
  residentialLeasePromptEnabled: boolean;
  leaseEndDate: IsoDateString | null;
  leasePromptSnoozedUntil: IsoDateString | null;
  archivedAt: IsoDateString | null;
  auditEntry?: GroupAuditLogResource;
}

export type RestoreGroupOutput = ArchiveGroupOutput;

export interface LeaveGroupOutput {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  remainingActiveCount: number;
  auditEntry: GroupAuditLogResource;
}

export interface RemoveGroupMemberOutput {
  groupId: Uuid;
  targetUserId: Uuid;
  transition: "FORMER_MEMBER" | "REMOVED";
  netBalanceCents: number;
  groupStatus: GroupStatus;
  memberShares: Array<{
    userId: Uuid;
    status: MemberStatus;
    sharePercentage: number;
  }>;
  auditEntry: GroupAuditLogResource;
}

export interface ListGroupAuditLogsOutput {
  groupId: Uuid;
  entries: GroupAuditLogResource[];
}

export interface SendReminderOutput {
  reminderId: Uuid;
  channel: ReminderChannel;
  deliveryMode: ReminderDeliveryMode;
  cooldown: ReminderCooldownResource;
}

export interface SendBatchRemindersOutput {
  sent: SendReminderOutput[];
  rateLimited: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    message: string;
    cooldown: ReminderCooldownResource;
  }>;
  failed: Array<{
    groupId: Uuid;
    debtorId: Uuid;
    status: number;
    code: string;
    message: string;
  }>;
}

export interface CreateRecurringRuleOutput {
  rule: RecurringRuleResource;
}

// ---------------------------------------------------------------------------
// Tier 6: API Response (BFF -> Client UI)
// ---------------------------------------------------------------------------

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

export type UpdateGroupRatiosResponse = ApiResponse<UpdateGroupRatiosOutput>;

export type JoinGroupResponse = ApiResponse<JoinGroupOutput>;

export type RegenerateGroupInviteResponse = ApiResponse<GroupInviteResource>;

export type CreateGroupGuestResponse = ApiResponse<GroupMemberResource>;

export type ArchiveGroupResponse = ApiResponse<ArchiveGroupOutput>;

export type RestoreGroupResponse = ApiResponse<RestoreGroupOutput>;

export type LeaveGroupResponse = ApiResponse<LeaveGroupOutput>;

export type RemoveGroupMemberResponse = ApiResponse<RemoveGroupMemberOutput>;

export type ListGroupAuditLogsResponse = ApiResponse<
  GroupAuditLogResource[],
  { groupId: Uuid }
>;

export type SendReminderResponse = ApiResponse<SendReminderOutput>;

export type SendBatchRemindersResponse = ApiResponse<SendBatchRemindersOutput>;

export type CreateRecurringRuleResponse = ApiResponse<RecurringRuleResource>;
