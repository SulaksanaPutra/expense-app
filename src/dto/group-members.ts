import { createTransformer } from "@/lib/transform";
import type {
  GroupMember,
  GroupStatus,
  MemberRole,
  MemberStatus,
} from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";
import type { UserResource } from "./users";

export interface ListGroupMembersRequest {
  groupId: Uuid;
}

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

export interface ListGroupMembersOutput {
  members: GroupMember[];
}

export interface CreateGroupGuestOutput {
  member: GroupMember;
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
  balanceCents: number;
  groupStatus: GroupStatus;
  memberShares: Array<{
    userId: Uuid;
    status: MemberStatus;
    sharePercentage: number;
  }>;
}

export interface GroupMemberResource {
  groupId: Uuid;
  userId: Uuid;
  user: UserResource;
  role: MemberRole;
  status: MemberStatus;
  sharePercentage: number;
  shareUnits: number;
  joinedAt: IsoDateString;
  isCurrentUser: boolean;
  isGuest: boolean;
}

export type GroupMemberSource = GroupMember & {
  user: UserResource;
  isCurrentUser: boolean;
  isGuest: boolean;
};

export const GroupMemberResource = createTransformer<
  GroupMemberSource,
  GroupMemberResource
>("GroupMemberResource", {
  groupId: "group_id",
  userId: "user_id",
  user: "user",
  role: "role",
  status: "status",
  sharePercentage: "share_percentage",
  shareUnits: "share_units",
  joinedAt: "joined_at",
  isCurrentUser: "isCurrentUser",
  isGuest: "isGuest",
});

export interface LeaveGroupResource {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  remainingActiveCount: number;
}

export const LeaveGroupResource = createTransformer<
  LeaveGroupOutput,
  LeaveGroupResource
>("LeaveGroupResource", {
  groupId: "groupId",
  groupName: "groupName",
  groupStatus: "groupStatus",
  remainingActiveCount: "remainingActiveCount",
});

export interface RemoveGroupMemberResource {
  groupId: Uuid;
  targetUserId: Uuid;
  transition: "FORMER_MEMBER" | "REMOVED";
  balanceCents: number;
  groupStatus: GroupStatus;
  memberShares: Array<{
    userId: Uuid;
    status: MemberStatus;
    sharePercentage: number;
  }>;
}

export const RemoveGroupMemberResource = createTransformer<
  RemoveGroupMemberOutput,
  RemoveGroupMemberResource
>("RemoveGroupMemberResource", {
  groupId: "groupId",
  targetUserId: "targetUserId",
  transition: "transition",
  balanceCents: "balanceCents",
  groupStatus: "groupStatus",
  memberShares: "memberShares",
});

export type ListGroupMembersResponse = ApiResponse<
  GroupMemberResource[],
  { groupId?: Uuid; totalCount?: number }
>;

export type CreateGroupGuestResponse = ApiResponse<GroupMemberResource>;

export type ClaimGroupGuestResponse = ApiResponse<{
  groupId: Uuid;
  guestUserId: Uuid;
}>;

export type LeaveGroupResponse = ApiResponse<LeaveGroupResource>;

export type RemoveGroupMemberResponse = ApiResponse<RemoveGroupMemberResource>;
