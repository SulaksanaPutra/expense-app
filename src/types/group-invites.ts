export const GROUP_INVITE_STATUS = {
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  EXPIRED: "EXPIRED",
  REVOKED: "REVOKED",
} as const;

export type GroupInviteStatus =
  (typeof GROUP_INVITE_STATUS)[keyof typeof GROUP_INVITE_STATUS];

export interface GroupInvite {
  id: string;
  group_id: string;
  invited_email: string;
  invited_by: string;
  token: string;
  status: GroupInviteStatus;
  expires_at: string;
  created_at: string;
}

export type GroupInviteInsert = Omit<
  GroupInvite,
  "id" | "status" | "expires_at" | "created_at"
> &
  Partial<Pick<GroupInvite, "id" | "status" | "expires_at" | "created_at">>;

export type GroupInviteUpdate = Partial<GroupInvite>;
