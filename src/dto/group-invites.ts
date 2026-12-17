import { createTransformer } from "@/lib/transform";
import type {
  GroupInvite,
  GroupInviteStatus,
  GroupStatus,
  GroupType,
  SplitMode,
} from "@/types";
import type { ApiResponse } from "./common";

interface JoinGroupOutput {
  groupId: string;
  slug: string;
  status: GroupStatus;
  joinedSharePercentage: number;
}

export interface EmailInviteResource {
  id: string;
  groupId: string;
  invitedEmail: string;
  token: string;
  status: GroupInviteStatus;
  expiresAt: string;
  createdAt: string;
  invitePath: string | null;
}

export const EmailInviteResource = createTransformer<
  GroupInvite & { invitePath?: string | null },
  EmailInviteResource
>("EmailInviteResource", {
  id: "id",
  groupId: "group_id",
  invitedEmail: "invited_email",
  token: "token",
  status: "status",
  expiresAt: "expires_at",
  createdAt: "created_at",
  invitePath: (source) => source.invitePath ?? null,
});

export interface JoinGroupResource {
  groupId: string;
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
  splitMode: SplitMode;
  activeMemberCount: number;
  alreadyMember: boolean;
  projectedSharePercentage: number;
}

export interface GroupInvitePreviewStatusResource {
  status: "valid" | "invalid";
  code?: string;
  message?: string;
  slug: string;
  isAuthenticated: boolean;
  userEmail: string | null;
  invite?: GroupInvitePreviewResource;
}

export type SendGroupInviteResponse = ApiResponse<EmailInviteResource>;

export type JoinGroupResponse = ApiResponse<JoinGroupResource>;
