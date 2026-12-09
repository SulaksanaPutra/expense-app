import { createTransformer } from "@/lib/transform";
import type {
  GroupMember,
  MemberRole,
  MemberStatus,
} from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";
import type { UserResource } from "./users";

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

type GroupMemberSource = GroupMember & {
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

export type ListGroupMembersResponse = ApiResponse<
  GroupMemberResource[],
  { groupId?: Uuid; totalCount?: number }
>;
