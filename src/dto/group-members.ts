import { createTransformer } from "@/lib/transform";
import type {
  GroupMember,
  MemberRole,
  MemberStatus,
} from "@/types";
import type { ApiResponse } from "./common";
import type { UserResource } from "./users";

export interface GroupMemberResource {
  groupId: string;
  userId: string;
  user: UserResource;
  role: MemberRole;
  status: MemberStatus;
  sharePercentage: number;
  shareUnits: number;
  joinedAt: string;
  isCurrentUser: boolean;
  isGuest: boolean;
}

export const GroupMemberResource = createTransformer<
  GroupMember & {
    user: UserResource;
    isCurrentUser: boolean;
    isGuest: boolean;
  },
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

export type ListGroupMembersResponse = ApiResponse<
  GroupMemberResource[],
  { groupId?: string; totalCount?: number }
>;
