import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  ValidationDomainError,
  ValidationError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_INVITE_ERROR_CODES,
  GROUP_INVITE_PREVIEW_STATUS,
  GROUP_INVITE_STATUS,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type GroupInvite,
  type GroupMember,
  type User,
} from "@/types";

const { getClientMock, getUserIdMock, getOptionalUserIdMock } = vi.hoisted(
  () => ({
    getClientMock: vi.fn(),
    getUserIdMock: vi.fn(),
    getOptionalUserIdMock: vi.fn(),
  }),
);

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getClientMock,
    getUserId: getUserIdMock,
    getOptionalUserId: getOptionalUserIdMock,
  },
}));

import { groupInvitesController } from "@/controllers/group-invites.controller";
import { groupMembersController } from "@/controllers/group-members.controller";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

type CallLog = Array<{ method: string; args: unknown[] }>;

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
  "gte",
  "lt",
  "lte",
  "ilike",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createWrappedMockClient(resultQueue: MockSupabaseResult[]) {
  const calls: CallLog = [];
  const nextResult = () =>
    resultQueue.length > 0
      ? (resultQueue.shift() as MockSupabaseResult)
      : { data: null, error: null };
  const builder: Record<string, unknown> = {};
  for (const method of BUILDER_METHODS) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(nextResult()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn((table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder;
    }),
    rpc: vi.fn((fn: string, args?: unknown) => {
      calls.push({ method: "rpc", args: [fn, args] });
      return builder;
    }),
  };
  return { client: wrapSupabaseClient(rawClient), calls };
}

const mockClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

function makeSignedInviteToken(params: {
  groupId: string;
  slug: string;
  version: number;
}): string {
  const payload = {
    g: params.groupId,
    s: params.slug,
    v: params.version,
    iat: Date.now(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const secret =
    process.env.INVITE_TOKEN_SECRET?.trim() ||
    "ledgersplit-dev-invite-signing-secret-v1";
  const sigB64 = createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_ID = "44444444-4444-4444-8444-444444444444";
const INVITE_ID = "55555555-5555-4555-8555-555555555555";
const TS = "2026-12-01T00:00:00.000Z";

const ADMIN_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: ADMIN_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 60,
  share_units: 3,
  joined_at: TS,
};

const REGULAR_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: MEMBER_ID,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 40,
  share_units: 0,
  joined_at: TS,
};

const SAMPLE_USER: User = {
  id: ADMIN_ID,
  full_name: "Alice Doe",
  email: "alice@example.com",
  phone_number: null,
  phone_verified: false,
  timezone: "UTC",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: null,
  is_guest: false,
  guest_created_by: null,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_INVITE: GroupInvite = {
  id: INVITE_ID,
  group_id: GROUP_ID,
  invited_email: "new@example.com",
  invited_by: ADMIN_ID,
  token: "tok",
  status: GROUP_INVITE_STATUS.PENDING,
  expires_at: "2026-12-15T00:00:00.000Z",
  created_at: TS,
};

const INVITE_CONTEXT = {
  id: GROUP_ID,
  name: "Apartment 4B",
  slug: "apartment-4b",
  group_type: GROUP_TYPE.RESIDENTIAL,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  invite_token_version: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(ADMIN_ID);
  getOptionalUserIdMock.mockResolvedValue(null);
});

describe("groupMembersController mutation coverage", () => {
  it("handles list validation, inactive/missing member -> GROUP_MEMBER_REQUIRED, DB errors, and DTO fields", async () => {
    await expect(
      groupMembersController.list({ groupId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupMembersController.list({ groupId: GROUP_ID, page: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    try {
      await groupMembersController.list({ groupId: GROUP_ID });
      expect.fail("Expected AccessDeniedError");
    } catch (err) {
      expect(err).toBeInstanceOf(AccessDeniedError);
      expect((err as AccessDeniedError).details?.code).toBe(
        GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
      );
    }

    // Inactive member also throws AccessDeniedError with GROUP_MEMBER_REQUIRED
    mockClientWith([
      {
        data: { ...ADMIN_MEMBER, status: MEMBER_STATUS.FORMER_MEMBER },
        error: null,
      },
    ]);
    try {
      await groupMembersController.list({ groupId: GROUP_ID });
      expect.fail("Expected AccessDeniedError");
    } catch (err) {
      expect(err).toBeInstanceOf(AccessDeniedError);
      expect((err as AccessDeniedError).details?.code).toBe(
        GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
      );
    }

    mockClientWith([
      { data: null, error: { code: "42P01", message: "missing" } },
    ]);
    await expect(
      groupMembersController.list({ groupId: GROUP_ID }),
    ).rejects.toBeInstanceOf(DatabaseOperationError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
      { data: [SAMPLE_USER], error: null },
    ]);
    const res = await groupMembersController.list({
      groupId: GROUP_ID,
      page: 1,
      pageSize: 10,
    });
    expect(res.meta).toEqual({ groupId: GROUP_ID, totalCount: 2 });
    expect(res.data[0]?.isCurrentUser).toBe(true);
    expect(res.data[0]?.isGuest).toBe(false);
    expect(res.data[0]?.user.fullName).toBe("Alice Doe");
    expect(res.data[1]?.isCurrentUser).toBe(false);
    expect(res.data[1]?.isGuest).toBe(false);
    expect(res.data[1]?.user.fullName).toBe("Unknown User");
  });

  it("validates add inputs, enforces admin guard, applies defaults, and hydrates user", async () => {
    await expect(
      groupMembersController.add({ groupId: GROUP_ID, userId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupMembersController.add({
        groupId: GROUP_ID,
        userId: MEMBER_ID,
        sharePercentage: 101,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupMembersController.add({
        groupId: GROUP_ID,
        userId: MEMBER_ID,
        shareUnits: 0,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([{ data: REGULAR_MEMBER, error: null }]);
    await expect(
      groupMembersController.add({ groupId: GROUP_ID, userId: OTHER_ID }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED },
    });

    const callsDefault = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      {
        data: {
          ...REGULAR_MEMBER,
          user_id: OTHER_ID,
          share_percentage: 0,
          share_units: 1,
        },
        error: null,
      },
      { data: [], error: null },
    ]);
    const addedDefault = await groupMembersController.add({
      groupId: GROUP_ID,
      userId: OTHER_ID,
    });
    expect(addedDefault.data.userId).toBe(OTHER_ID);
    expect(addedDefault.data.isCurrentUser).toBe(false);
    expect(addedDefault.data.isGuest).toBe(false);
    expect(addedDefault.data.user.fullName).toBe("Unknown User");
    const insertCall = callsDefault.find((c) => c.method === "insert");
    expect(insertCall?.args[0]).toMatchObject({
      group_id: GROUP_ID,
      user_id: OTHER_ID,
      role: MEMBER_ROLE.MEMBER,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 0,
      share_units: 1,
    });

    const callsExplicit = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: ADMIN_MEMBER, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    const addedExplicit = await groupMembersController.add({
      groupId: GROUP_ID,
      userId: ADMIN_ID,
      role: MEMBER_ROLE.ADMIN,
      sharePercentage: 60,
      shareUnits: 3,
    });
    expect(addedExplicit.data.isCurrentUser).toBe(true);
    expect(addedExplicit.data.isGuest).toBe(false);
    expect(addedExplicit.data.user.fullName).toBe("Alice Doe");
    const explicitInsert = callsExplicit.find((c) => c.method === "insert");
    expect(explicitInsert?.args[0]).toMatchObject({
      role: MEMBER_ROLE.ADMIN,
      share_percentage: 60,
      share_units: 3,
    });
  });

  it("validates updateRole, enforces admin guard, and hydrates both fallback and matched current user", async () => {
    await expect(
      groupMembersController.updateRole({
        groupId: GROUP_ID,
        userId: MEMBER_ID,
        role: "OWNER",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([{ data: REGULAR_MEMBER, error: null }]);
    await expect(
      groupMembersController.updateRole({
        groupId: GROUP_ID,
        userId: OTHER_ID,
        role: MEMBER_ROLE.ADMIN,
      }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED },
    });

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: { ...REGULAR_MEMBER, role: MEMBER_ROLE.ADMIN }, error: null },
      { data: [], error: null },
    ]);
    const updated = await groupMembersController.updateRole({
      groupId: GROUP_ID,
      userId: MEMBER_ID,
      role: MEMBER_ROLE.ADMIN,
    });
    expect(updated.data.role).toBe(MEMBER_ROLE.ADMIN);
    expect(updated.data.isCurrentUser).toBe(false);
    expect(updated.data.isGuest).toBe(false);
    expect(updated.data.user.fullName).toBe("Unknown User");

    // Updating current user hydrates from usersService.listByIds([member.user_id]) and sets isCurrentUser=true
    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: { ...ADMIN_MEMBER, role: MEMBER_ROLE.MEMBER }, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    const updatedSelf = await groupMembersController.updateRole({
      groupId: GROUP_ID,
      userId: ADMIN_ID,
      role: MEMBER_ROLE.MEMBER,
    });
    expect(updatedSelf.data.isCurrentUser).toBe(true);
    expect(updatedSelf.data.isGuest).toBe(false);
    expect(updatedSelf.data.user.fullName).toBe("Alice Doe");
  });

  it("allows self-removal for non-admin member, requires admin to remove others, and returns removed IDs", async () => {
    await expect(
      groupMembersController.remove({ groupId: "bad", userId: MEMBER_ID }),
    ).rejects.toBeInstanceOf(ValidationError);

    getUserIdMock.mockResolvedValue(MEMBER_ID);
    const selfCalls = mockClientWith([
      { data: REGULAR_MEMBER, error: null },
      { data: REGULAR_MEMBER, error: null },
    ]);
    const selfRes = await groupMembersController.remove({
      groupId: GROUP_ID,
      userId: MEMBER_ID,
    });
    expect(selfRes.data).toEqual({ groupId: GROUP_ID, userId: MEMBER_ID });
    expect(
      selfCalls.filter(
        (c) => c.method === "from" && c.args[0] === "group_members",
      ),
    ).toHaveLength(2);

    mockClientWith([
      { data: REGULAR_MEMBER, error: null },
      { data: REGULAR_MEMBER, error: null },
    ]);
    await expect(
      groupMembersController.remove({ groupId: GROUP_ID, userId: OTHER_ID }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED },
    });

    getUserIdMock.mockResolvedValue(ADMIN_ID);
    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: ADMIN_MEMBER, error: null },
      { data: REGULAR_MEMBER, error: null },
    ]);
    const adminRes = await groupMembersController.remove({
      groupId: GROUP_ID,
      userId: MEMBER_ID,
    });
    expect(adminRes.data).toEqual({ groupId: GROUP_ID, userId: MEMBER_ID });
  });
});

describe("groupInvitesController mutation coverage", () => {
  it("preview handles missing group, archived group, invalid token, revoked invite, and user lookup DB errors", async () => {
    await expect(
      groupInvitesController.preview({ slug: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Non-RecordNotFoundError on usersService.getById must be rethrown
    getOptionalUserIdMock.mockResolvedValue(ADMIN_ID);
    mockClientWith([
      { data: null, error: { code: "42P01", message: "users table down" } },
    ]);
    await expect(
      groupInvitesController.preview({ slug: "apartment-4b" }),
    ).rejects.toBeInstanceOf(DatabaseOperationError);
    getOptionalUserIdMock.mockResolvedValue(null);

    mockClientWith([
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    const notFound = await groupInvitesController.preview({
      slug: "missing-group",
    });
    expect(notFound.data).toMatchObject({
      status: GROUP_INVITE_PREVIEW_STATUS.INVALID,
      code: GROUP_INVITE_ERROR_CODES.GROUP_NOT_FOUND,
      slug: "missing-group",
      isAuthenticated: false,
      userEmail: null,
    });

    mockClientWith([
      { data: null, error: { code: "42P01", message: "boom" } },
    ]);
    await expect(
      groupInvitesController.preview({ slug: "apartment-4b" }),
    ).rejects.toBeInstanceOf(DatabaseOperationError);

    mockClientWith([
      {
        data: { ...INVITE_CONTEXT, status: GROUP_STATUS.ARCHIVED },
        error: null,
      },
    ]);
    const archived = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: "any",
    });
    expect(archived.data).toMatchObject({
      status: GROUP_INVITE_PREVIEW_STATUS.INVALID,
      code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      slug: "apartment-4b",
    });

    mockClientWith([{ data: INVITE_CONTEXT, error: null }]);
    const badToken = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: "invalid.token",
    });
    expect(badToken.data.status).toBe(GROUP_INVITE_PREVIEW_STATUS.INVALID);

    const validToken = makeSignedInviteToken({
      groupId: GROUP_ID,
      slug: "apartment-4b",
      version: 2,
    });
    mockClientWith([
      { data: INVITE_CONTEXT, error: null },
      {
        data: { ...SAMPLE_INVITE, status: GROUP_INVITE_STATUS.REVOKED },
        error: null,
      },
    ]);
    const revoked = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: validToken,
    });
    expect(revoked.data).toMatchObject({
      status: GROUP_INVITE_PREVIEW_STATUS.INVALID,
      code: GROUP_INVITE_ERROR_CODES.INVITE_NOT_PENDING,
    });
  });

  it("preview computes projectedSharePercentage for EQUAL, SHARES, CUSTOM, and resolves membership from either existingMemberships or activeMembers", async () => {
    const validToken = makeSignedInviteToken({
      groupId: GROUP_ID,
      slug: "apartment-4b",
      version: 2,
    });

    // Unauthenticated EQUAL mode with 2 active + 1 former member -> 100 / (2 + 1) = 33.33
    const equalCalls = mockClientWith([
      { data: INVITE_CONTEXT, error: null },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
      {
        data: [
          ADMIN_MEMBER,
          REGULAR_MEMBER,
          {
            ...REGULAR_MEMBER,
            user_id: OTHER_ID,
            status: MEMBER_STATUS.FORMER_MEMBER,
          },
        ],
        error: null,
        count: 3,
      },
    ]);
    const equalPreview = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: validToken,
    });
    expect(equalPreview.data.status).toBe(GROUP_INVITE_PREVIEW_STATUS.VALID);
    if (equalPreview.data.status === GROUP_INVITE_PREVIEW_STATUS.VALID) {
      expect(equalPreview.data.invite?.activeMemberCount).toBe(2);
      expect(equalPreview.data.invite?.alreadyMember).toBe(false);
      expect(equalPreview.data.invite?.projectedSharePercentage).toBe(33.33);
    }
    // Verify listByGroup was called with { page: 1, pageSize: 100 } -> range(0, 99)
    expect(
      equalCalls.some(
        (c) => c.method === "range" && c.args[0] === 0 && c.args[1] === 99,
      ),
    ).toBe(true);

    // SHARES mode: ADMIN has share_units=3, REGULAR has share_units=0 (fallback 1) -> totalShares = 3 + 1 + 1 = 5 -> 20%
    mockClientWith([
      {
        data: { ...INVITE_CONTEXT, split_mode: SPLIT_MODE.SHARES },
        error: null,
      },
      { data: null, error: { code: "PGRST116", message: "No rows" } },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
    ]);
    const sharesPreview = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: validToken,
    });
    expect(sharesPreview.data.status).toBe(GROUP_INVITE_PREVIEW_STATUS.VALID);
    if (sharesPreview.data.status === GROUP_INVITE_PREVIEW_STATUS.VALID) {
      expect(sharesPreview.data.invite?.projectedSharePercentage).toBe(20);
    }

    // Authenticated existing active member ONLY in existingMemberships (absent from listByGroup) -> resolves via existingMember
    getOptionalUserIdMock.mockResolvedValue(ADMIN_ID);
    const memberCalls = mockClientWith([
      { data: null, error: { code: "PGRST116", message: "No user" } },
      {
        data: { ...INVITE_CONTEXT, split_mode: SPLIT_MODE.CUSTOM },
        error: null,
      },
      { data: [ADMIN_MEMBER], error: null },
      { data: SAMPLE_INVITE, error: null },
      { data: [REGULAR_MEMBER], error: null, count: 1 },
    ]);
    const memberPreview = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: validToken,
    });
    expect(memberPreview.data.status).toBe(GROUP_INVITE_PREVIEW_STATUS.VALID);
    if (memberPreview.data.status === GROUP_INVITE_PREVIEW_STATUS.VALID) {
      expect(memberPreview.data.isAuthenticated).toBe(true);
      expect(memberPreview.data.userEmail).toBeNull();
      expect(memberPreview.data.invite?.alreadyMember).toBe(true);
      expect(memberPreview.data.invite?.projectedSharePercentage).toBe(60);
    }
    expect(
      memberCalls.some(
        (c) =>
          c.method === "in" &&
          c.args[0] === "group_id" &&
          Array.isArray(c.args[1]) &&
          c.args[1][0] === GROUP_ID,
      ),
    ).toBe(true);

    // Authenticated member missing from existingMemberships but present in activeMembers -> resolves via activeMembers.find
    mockClientWith([
      { data: SAMPLE_USER, error: null },
      {
        data: { ...INVITE_CONTEXT, split_mode: SPLIT_MODE.CUSTOM },
        error: null,
      },
      { data: [], error: null },
      { data: SAMPLE_INVITE, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
    ]);
    const fallbackMemberPreview = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: validToken,
    });
    expect(fallbackMemberPreview.data.status).toBe(
      GROUP_INVITE_PREVIEW_STATUS.VALID,
    );
    if (
      fallbackMemberPreview.data.status === GROUP_INVITE_PREVIEW_STATUS.VALID
    ) {
      expect(fallbackMemberPreview.data.invite?.alreadyMember).toBe(true);
      expect(
        fallbackMemberPreview.data.invite?.projectedSharePercentage,
      ).toBe(60);
    }

    // Authenticated non-member in CUSTOM mode -> projectedSharePercentage = 0, userEmail hydrated
    getOptionalUserIdMock.mockResolvedValue(OTHER_ID);
    mockClientWith([
      {
        data: { ...SAMPLE_USER, id: OTHER_ID, email: "other@example.com" },
        error: null,
      },
      {
        data: { ...INVITE_CONTEXT, split_mode: SPLIT_MODE.CUSTOM },
        error: null,
      },
      { data: [], error: null },
      { data: null, error: { code: "PGRST116", message: "No invite" } },
      { data: [ADMIN_MEMBER], error: null, count: 1 },
    ]);
    const customPreview = await groupInvitesController.preview({
      slug: "apartment-4b",
      token: validToken,
    });
    expect(customPreview.data.status).toBe(GROUP_INVITE_PREVIEW_STATUS.VALID);
    if (customPreview.data.status === GROUP_INVITE_PREVIEW_STATUS.VALID) {
      expect(customPreview.data.userEmail).toBe("other@example.com");
      expect(customPreview.data.invite?.alreadyMember).toBe(false);
      expect(customPreview.data.invite?.projectedSharePercentage).toBe(0);
    }
  });

  it("list, create (lowercased email + 14-day TTL + encoded path), revoke, and accept (trim validation, invalid token code, rejectedCode)", async () => {
    await expect(
      groupInvitesController.list({ groupId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [SAMPLE_INVITE], error: null, count: 1 },
    ]);
    const listed = await groupInvitesController.list({
      groupId: GROUP_ID,
      page: 1,
      pageSize: 20,
    });
    expect(listed.meta).toEqual({ groupId: GROUP_ID, totalCount: 1 });
    expect(listed.data).toHaveLength(1);

    const beforeCreate = Date.now();
    const createCalls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      {
        data: {
          invite: { ...SAMPLE_INVITE, token: "a+b/c=" },
          group_slug: "apt 4b",
        },
        error: null,
      },
    ]);
    const created = await groupInvitesController.create({
      groupId: GROUP_ID,
      email: "  NEW@EXAMPLE.COM  ",
    });
    expect(created.data.invitePath).toBe("/join/apt%204b?token=a%2Bb%2Fc%3D");
    const createRpc = createCalls.find(
      (c) => c.method === "rpc" && c.args[0] === "create_group_invite_atomic",
    );
    const createArgs = createRpc?.args[1] as {
      p_invited_email: string;
      p_expires_at: string;
    };
    expect(createArgs.p_invited_email).toBe("new@example.com");
    const ttlDelta = Date.parse(createArgs.p_expires_at) - beforeCreate;
    expect(ttlDelta).toBeGreaterThanOrEqual(14 * 24 * 60 * 60 * 1000 - 5000);
    expect(ttlDelta).toBeLessThanOrEqual(14 * 24 * 60 * 60 * 1000 + 5000);

    await expect(
      groupInvitesController.revoke({ groupId: GROUP_ID, inviteId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([{ data: REGULAR_MEMBER, error: null }]);
    await expect(
      groupInvitesController.revoke({
        groupId: GROUP_ID,
        inviteId: INVITE_ID,
      }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED },
    });

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      {
        data: { ...SAMPLE_INVITE, status: GROUP_INVITE_STATUS.REVOKED },
        error: null,
      },
    ]);
    const revoked = await groupInvitesController.revoke({
      groupId: GROUP_ID,
      inviteId: INVITE_ID,
    });
    expect(revoked.data.status).toBe(GROUP_INVITE_STATUS.REVOKED);

    // accept validates whitespace-only slug & token
    await expect(
      groupInvitesController.accept({ slug: "   ", token: "tok" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupInvitesController.accept({ slug: "apartment-4b", token: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Invalid token error includes verification.code in details
    try {
      await groupInvitesController.accept({
        slug: "apartment-4b",
        token: "bad.tok",
      });
      expect.fail("Expected ValidationDomainError");
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationDomainError);
      expect((err as ValidationDomainError).details?.code).toBeTruthy();
    }

    const validToken = makeSignedInviteToken({
      groupId: GROUP_ID,
      slug: "apartment-4b",
      version: 2,
    });
    mockClientWith([
      {
        data: { rejected_code: GROUP_INVITE_ERROR_CODES.INVITE_NOT_PENDING },
        error: null,
      },
    ]);
    try {
      await groupInvitesController.accept({
        slug: "  apartment-4b  ",
        token: `  ${validToken}  `,
      });
      expect.fail("Expected ValidationDomainError");
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationDomainError);
      expect((err as ValidationDomainError).details?.code).toBe(
        GROUP_INVITE_ERROR_CODES.INVITE_NOT_PENDING,
      );
    }
  });
});
