import type { GroupInvite, GroupInviteStatus, GroupStatus } from "@/types";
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

export interface EmailInviteResource {
  id: Uuid;
  groupId: Uuid;
  invitedEmail: string;
  status: GroupInviteStatus;
  expiresAt: IsoDateString;
  createdAt: IsoDateString;
  invitePath: string;
}

export interface JoinGroupResource {
  groupId: Uuid;
  slug: string;
  status: GroupStatus;
  joinedSharePercentage: number;
}

export type SendGroupInviteResponse = ApiResponse<EmailInviteResource>;

export type RegenerateGroupInviteResponse = ApiResponse<GroupInviteResource>;

export type JoinGroupResponse = ApiResponse<JoinGroupResource>;
