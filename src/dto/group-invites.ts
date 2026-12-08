import { createTransformer } from "@/lib/transform";
import type {
  GroupInvite,
  GroupInviteStatus,
  GroupStatus,
  GroupType,
  SplitMode,
} from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

export interface SendGroupInviteRequest {
  groupId: Uuid;
  email: string;
}

export interface RegenerateGroupInviteRequest {
  groupId: Uuid;
}

export interface JoinGroupRequest {
  slug: string;
  token: string;
}

export interface SendGroupInviteOutput {
  invite: GroupInvite;
  invitePath: string;
}

export interface RegenerateGroupInviteOutput {
  groupId: Uuid;
  slug: string;
  inviteToken: string;
  inviteTokenVersion: number;
  invitePath: string;
}

export interface JoinGroupOutput {
  groupId: Uuid;
  slug: string;
  status: GroupStatus;
  joinedSharePercentage: number;
}

export interface GroupInviteResource {
  groupId: Uuid;
  slug: string;
  inviteToken: string;
  inviteTokenVersion: number;
  invitePath: string;
}

export const GroupInviteResource = createTransformer<
  RegenerateGroupInviteOutput,
  GroupInviteResource
>("GroupInviteResource", {
  groupId: "groupId",
  slug: "slug",
  inviteToken: "inviteToken",
  inviteTokenVersion: "inviteTokenVersion",
  invitePath: "invitePath",
});

export interface EmailInviteResource {
  id: Uuid;
  groupId: Uuid;
  invitedEmail: string;
  status: GroupInviteStatus;
  expiresAt: IsoDateString;
  createdAt: IsoDateString;
  invitePath: string;
}

export const EmailInviteResource = createTransformer<
  GroupInvite & { invitePath: string },
  EmailInviteResource
>("EmailInviteResource", {
  id: "id",
  groupId: "group_id",
  invitedEmail: "invited_email",
  status: "status",
  expiresAt: "expires_at",
  createdAt: "created_at",
  invitePath: "invitePath",
});

export interface JoinGroupResource {
  groupId: Uuid;
  slug: string;
  status: GroupStatus;
  joinedSharePercentage: number;
}

export const JoinGroupResource = createTransformer<
  JoinGroupOutput,
  JoinGroupResource
>("JoinGroupResource", {
  groupId: "groupId",
  slug: "slug",
  status: "status",
  joinedSharePercentage: "joinedSharePercentage",
});

export interface GroupInvitePreviewResource {
  groupId: string;
  name: string;
  slug: string;
  groupType: GroupType;
  status: GroupStatus;
  baseCurrency: string;
  defaultSplitMode: SplitMode;
  activeMemberCount: number;
  alreadyMember: boolean;
  projectedSharePercentage: number;
}

export interface GroupInvitePreviewResult {
  status: "valid" | "invalid";
  code?: string;
  message?: string;
  slug: string;
  isAuthenticated: boolean;
  userEmail: string | null;
  invite?: GroupInvitePreviewResource;
}

export type SendGroupInviteResponse = ApiResponse<EmailInviteResource>;

export type RegenerateGroupInviteResponse = ApiResponse<GroupInviteResource>;

export type JoinGroupResponse = ApiResponse<JoinGroupResource>;
