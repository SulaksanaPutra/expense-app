export const MEMBER_ROLE = {
  ADMIN: "ADMIN",
  MEMBER: "MEMBER",
} as const;

export type MemberRole = (typeof MEMBER_ROLE)[keyof typeof MEMBER_ROLE];

export const MEMBER_STATUS = {
  ACTIVE: "ACTIVE",
  FORMER_MEMBER: "FORMER_MEMBER",
} as const;

export type MemberStatus = (typeof MEMBER_STATUS)[keyof typeof MEMBER_STATUS];

export const GROUP_MEMBER_ERROR_CODES = {
  GROUP_ADMIN_REQUIRED: "GROUP_ADMIN_REQUIRED",
  GROUP_MEMBER_REQUIRED: "GROUP_MEMBER_REQUIRED",
} as const;

export type GroupMemberErrorCode =
  (typeof GROUP_MEMBER_ERROR_CODES)[keyof typeof GROUP_MEMBER_ERROR_CODES];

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
