export type MemberRole = "ADMIN" | "MEMBER";
export type MemberStatus = "ACTIVE" | "FORMER_MEMBER";

export interface GroupMember {
  group_id: string;
  user_id: string;
  role: MemberRole;
  status: MemberStatus;
  share_percentage: number;
  share_units: number;
  joined_at: string;
}

export type GroupMemberInsert = Pick<GroupMember, "group_id" | "user_id"> &
  Partial<
    Pick<
      GroupMember,
      "role" | "status" | "share_percentage" | "share_units" | "joined_at"
    >
  >;

export type GroupMemberUpdate = Partial<GroupMember>;
