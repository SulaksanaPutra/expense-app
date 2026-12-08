import { createTransformer } from "@/lib/transform";
import type {
  GroupMember,
  GroupStatus,
  MemberRole,
  MemberStatus,
} from "@/types";
import type { GroupAuditLogResource } from "./audit-logs";
import type { ApiResponse, Uuid } from "./common";

export interface CreateGroupGuestRequest {
  groupId: Uuid;
  name: string;
}

export interface ClaimGroupGuestRequest {
  groupId: Uuid;
  guestUserId: Uuid;
}

export interface LeaveGroupRequest {
  groupId: Uuid;
}

export interface RemoveGroupMemberRequest {
  groupId: Uuid;
  targetUserId: Uuid;
}

export interface CreateGroupGuestOutput {
  member: GroupMember;
  fullName: string;
  isGuest: boolean;
}

export interface ClaimGroupGuestOutput {
  groupId: Uuid;
  guestUserId: Uuid;
}

export interface LeaveGroupOutput {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  remainingActiveCount: number;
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
}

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

export type GroupMemberSource = GroupMember & {
  name: string;
  email: string;
  paidThisPeriodCents: number;
  netBalanceCents: number;
  isCurrentUser: boolean;
};

export const GroupMemberResource = createTransformer<
  GroupMemberSource,
  GroupMemberResource
>("GroupMemberResource", {
  userId: "user_id",
  name: "name",
  email: "email",
  role: "role",
  status: "status",
  sharePercentage: "share_percentage",
  shareUnits: "share_units",
  paidThisPeriodCents: "paidThisPeriodCents",
  netBalanceCents: "netBalanceCents",
  isCurrentUser: "isCurrentUser",
});

export interface UserGroupBalanceResource {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  baseCurrency: string;
  memberStatus: MemberStatus;
  role: MemberRole;
  netBalanceCents: number;
  formattedBalance: string;
}

export const UserGroupBalanceResource = createTransformer<
  UserGroupBalanceResource,
  UserGroupBalanceResource
>("UserGroupBalanceResource", {
  groupId: "groupId",
  groupName: "groupName",
  groupStatus: "groupStatus",
  baseCurrency: "baseCurrency",
  memberStatus: "memberStatus",
  role: "role",
  netBalanceCents: "netBalanceCents",
  formattedBalance: "formattedBalance",
});

export interface LeaveGroupResource {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  remainingActiveCount: number;
  auditEntry: GroupAuditLogResource;
}

export const LeaveGroupResource = createTransformer<
  LeaveGroupOutput & { auditEntry: GroupAuditLogResource },
  LeaveGroupResource
>("LeaveGroupResource", {
  groupId: "groupId",
  groupName: "groupName",
  groupStatus: "groupStatus",
  remainingActiveCount: "remainingActiveCount",
  auditEntry: "auditEntry",
});

export interface RemoveGroupMemberResource {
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

export const RemoveGroupMemberResource = createTransformer<
  RemoveGroupMemberOutput & { auditEntry: GroupAuditLogResource },
  RemoveGroupMemberResource
>("RemoveGroupMemberResource", {
  groupId: "groupId",
  targetUserId: "targetUserId",
  transition: "transition",
  netBalanceCents: "netBalanceCents",
  groupStatus: "groupStatus",
  memberShares: "memberShares",
  auditEntry: "auditEntry",
});

export type CreateGroupGuestResponse = ApiResponse<GroupMemberResource>;

export type ClaimGroupGuestResponse = ApiResponse<{
  groupId: Uuid;
  guestUserId: Uuid;
}>;

export type LeaveGroupResponse = ApiResponse<LeaveGroupResource>;

export type RemoveGroupMemberResponse = ApiResponse<RemoveGroupMemberResource>;
