import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSignedInviteToken,
  verifySignedInviteToken,
} from "@/lib/security/invite-token";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_INVITE_STATUS,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type User,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const INVITE_ID = "66666666-6666-4666-8666-666666666666";
const NOW_ISO = "2026-12-08T00:00:00.000Z";
const SIGNED_INVITE_TOKEN = createSignedInviteToken({
  groupId: GROUP_ID,
  slug: "apartment-4b-1234",
  version: 1,
});

const mockGroup: Group = {
  id: GROUP_ID,
  name: "Apartment 4B",
  slug: "apartment-4b-1234",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  operational_budget_cents: null,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: true,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: SIGNED_INVITE_TOKEN,
  invite_token_version: 1,
  created_by: USER_ID,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

const mockMembership: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: NOW_ISO,
};

const mockUser: User = {
  id: USER_ID,
  full_name: "Jordan Doe",
  email: "jordan@example.com",
  phone_number: "+14155550100",
  phone_verified: true,
  timezone: "America/Los_Angeles",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: 150000,
  is_guest: false,
  guest_created_by: null,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

const BUILDER_METHODS = [
  "select",
  "insert",
  "update",
  "upsert",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createTableMockClient(tableRows: Record<string, unknown[]>) {
  return wrapSupabaseClient({
    from: vi.fn((table: string) => {
      let isSingle = false;
      const builder: Record<string, unknown> = Object.fromEntries(
        BUILDER_METHODS.map((m) => [
          m,
          vi.fn(() => {
            if (m === "single" || m === "maybeSingle") {
              isSingle = true;
            }
            return builder;
          }),
        ]),
      );
      builder.then = (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (r: unknown) => unknown,
      ) => {
        const rows = tableRows[table] ?? [];
        const result = isSingle
          ? rows.length > 0
            ? { data: rows[0], error: null }
            : { data: null, error: { code: "PGRST116", message: "No rows" } }
          : { data: rows, error: null, count: rows.length };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      };
      return builder;
    }),
    rpc: vi.fn(),
  });
}

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: vi.fn(async () => USER_ID),
    getOptionalUserId: vi.fn(async () => USER_ID),
    getProfile: vi.fn(async () => mockUser),
    getMemberships: vi.fn(async () => [mockMembership]),
    resolveRateLimitActorKey: vi.fn(async () => USER_ID),
    getClient: getClientMock,
    getAdminClient: vi.fn(async () => null),
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    removeGroupMemberAtomic: vi.fn(async () => ({
      groupId: GROUP_ID,
      targetUserId: OTHER_USER_ID,
      transition: "REMOVED" as const,
      netBalanceCents: 0,
      groupStatus: GROUP_STATUS.ACTIVE,
      memberShares: [
        { userId: USER_ID, status: MEMBER_STATUS.ACTIVE, sharePercentage: 100 },
      ],
    })),
    createGroupInviteAtomic: vi.fn(async () => ({
      invite: {
        id: INVITE_ID,
        group_id: GROUP_ID,
        invited_email: "friend@example.com",
        invited_by: USER_ID,
        token: SIGNED_INVITE_TOKEN,
        status: GROUP_INVITE_STATUS.PENDING,
        expires_at: NOW_ISO,
        created_at: NOW_ISO,
      },
      groupSlug: mockGroup.slug,
    })),
    acceptGroupInviteAtomic: vi.fn(async () => ({
      groupId: GROUP_ID,
      slug: mockGroup.slug,
      status: mockGroup.status,
      joinedSharePercentage: mockMembership.share_percentage,
      rejectedCode: null,
    })),
    getGroupInviteContextBySlug: vi.fn(async () => ({
      id: mockGroup.id,
      name: mockGroup.name,
      slug: mockGroup.slug,
      groupType: mockGroup.group_type,
      status: mockGroup.status,
      baseCurrency: mockGroup.base_currency,
      splitMode: mockGroup.split_mode,
      inviteTokenVersion: mockGroup.invite_token_version,
    })),
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByUser: vi.fn(async () => [mockMembership]),
    listByGroup: vi.fn(async () => ({
      members: [mockMembership],
      totalCount: 1,
    })),
    getByGroupAndUser: vi.fn(async () => mockMembership),
    add: vi.fn(async () => mockMembership),
    updateRole: vi.fn(async () => mockMembership),
    remove: vi.fn(async () => ({ ...mockMembership, user_id: OTHER_USER_ID })),
  },
}));

vi.mock("@/services/group-invites.service", () => ({
  groupInvitesService: {
    createSignedToken: (input: Parameters<typeof createSignedInviteToken>[0]) =>
      createSignedInviteToken(input),
    verifySignedToken: (input: {
      token: string;
      expectedSlug: string;
      currentVersion: number;
      maxAgeMs: number;
    }) => verifySignedInviteToken(input),
    listByGroup: vi.fn(async () => ({ invites: [], totalCount: 0 })),
    getByToken: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: SIGNED_INVITE_TOKEN,
      status: GROUP_INVITE_STATUS.PENDING,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
    create: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: SIGNED_INVITE_TOKEN,
      status: GROUP_INVITE_STATUS.PENDING,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
    revoke: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: SIGNED_INVITE_TOKEN,
      status: GROUP_INVITE_STATUS.REVOKED,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
    accept: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: SIGNED_INVITE_TOKEN,
      status: GROUP_INVITE_STATUS.ACCEPTED,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
  },
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Group Members & Invites Hono Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [mockUser],
        groups: [mockGroup],
      }),
    );
  });

  it("handles flattened group-members and group-invites routes", async () => {
    const membersRes = await app.request(
      `/api/group-members?groupId=${GROUP_ID}`,
    );
    expect(membersRes.status).toBe(200);

    const removeRes = await app.request(
      `/api/group-members/${OTHER_USER_ID}?groupId=${GROUP_ID}`,
      { method: "DELETE" },
    );
    expect(removeRes.status).toBe(200);

    const inviteRes = await app.request("/api/group-invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GROUP_ID, email: "friend@example.com" }),
    });
    expect(inviteRes.status).toBe(201);

    const acceptRes = await app.request("/api/group-invites/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: "apartment-4b-1234",
        token: SIGNED_INVITE_TOKEN,
      }),
    });
    expect(acceptRes.status).toBe(200);
  });
});
