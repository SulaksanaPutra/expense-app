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

export interface LeaveGroupResource {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  remainingActiveCount: number;
  auditEntry: GroupAuditLogResource;
}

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

export type CreateGroupGuestResponse = ApiResponse<GroupMemberResource>;

export type ClaimGroupGuestResponse = ApiResponse<{
  groupId: Uuid;
  guestUserId: Uuid;
}>;

export type LeaveGroupResponse = ApiResponse<LeaveGroupResource>;

export type RemoveGroupMemberResponse = ApiResponse<RemoveGroupMemberResource>;
