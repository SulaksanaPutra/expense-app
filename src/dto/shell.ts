import { createTransformer } from "@/lib/transform";
import type {
  GroupMember,
  MemberRole,
  MemberStatus,
  User,
} from "@/types";
import type { ApiResponse } from "./common";

export interface ShellMembershipResource {
  groupId: string;
  role: MemberRole;
  status: MemberStatus;
  sharePercentage: number;
  shareUnits: number;
  joinedAt: string;
}

const ShellMembershipResource = createTransformer<
  GroupMember,
  ShellMembershipResource
>("ShellMembershipResource", {
  groupId: "group_id",
  role: "role",
  status: "status",
  sharePercentage: "share_percentage",
  shareUnits: "share_units",
  joinedAt: "joined_at",
});

export interface ShellUserResource {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  displayCurrency?: string;
  baseCurrency?: string;
  personalShareCapCents?: number | null;
}

const ShellUserResource = createTransformer<
  User & {
    avatarUrl?: string | null;
  },
  ShellUserResource
>("ShellUserResource", {
  id: "id",
  fullName: "full_name",
  email: "email",
  avatarUrl: (src) => src.avatarUrl ?? null,
  displayCurrency: "display_currency",
  baseCurrency: "base_currency",
  personalShareCapCents: "personal_share_cap_cents",
});

export interface ShellContextResource {
  user: ShellUserResource | null;
  memberships: ShellMembershipResource[];
}

export const ShellContextResource = createTransformer<
  {
    user: (User & { avatarUrl?: string | null }) | null;
    memberships: GroupMember[];
  },
  ShellContextResource
>("ShellContextResource", {
  user: (src) => (src.user ? ShellUserResource.from(src.user) : null),
  memberships: (src) => ShellMembershipResource.fromMany(src.memberships),
});

export type GetShellContextResponse = ApiResponse<ShellContextResource>;
