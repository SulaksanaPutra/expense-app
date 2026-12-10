export const GROUP_INVITE_STATUS = {
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  EXPIRED: "EXPIRED",
  REVOKED: "REVOKED",
} as const;

export type GroupInviteStatus =
  (typeof GROUP_INVITE_STATUS)[keyof typeof GROUP_INVITE_STATUS];

export const GROUP_INVITE_PREVIEW_STATUS = {
  VALID: "valid",
  INVALID: "invalid",
} as const;

export type GroupInvitePreviewStatus =
  (typeof GROUP_INVITE_PREVIEW_STATUS)[keyof typeof GROUP_INVITE_PREVIEW_STATUS];

export const GROUP_INVITE_ERROR_CODES = {
  GROUP_NOT_FOUND: "GROUP_NOT_FOUND",
  INVITE_NOT_PENDING: "INVITE_NOT_PENDING",
} as const;

export type GroupInviteErrorCode =
  (typeof GROUP_INVITE_ERROR_CODES)[keyof typeof GROUP_INVITE_ERROR_CODES];

export const GROUP_INVITE_DEFAULTS = {
  NIL_UUID: "00000000-0000-0000-0000-000000000000",
} as const;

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
