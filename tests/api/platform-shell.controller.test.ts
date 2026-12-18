import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseOperationError, ValidationError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupMember,
  type User,
} from "@/types";

const { getUserIdMock, getOptionalUserIdMock, getClientMock } = vi.hoisted(
  () => ({
    getUserIdMock: vi.fn(),
    getOptionalUserIdMock: vi.fn(),
    getClientMock: vi.fn(),
  }),
);

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
    getOptionalUserId: getOptionalUserIdMock,
    getClient: getClientMock,
  },
}));

import { shellController } from "@/controllers/shell.controller";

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

function createTableMockClient(
  tableRows: Record<string, unknown[]>,
  tableErrors: Record<string, { code: string; message: string }> = {},
) {
  const fromCalls: string[] = [];
  const rawClient = {
    from: vi.fn((table: string) => {
      fromCalls.push(table);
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
        const forcedError = tableErrors[table];
        if (forcedError) {
          return Promise.resolve({ data: null, error: forcedError }).then(
            onFulfilled,
            onRejected,
          );
        }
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
  };
  const client = wrapSupabaseClient(rawClient);
  return Object.assign(client, { fromCalls });
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const RATIO_GROUP_ID = "55555555-5555-4555-8555-555555555555";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_USER: User = {
  id: USER_ID,
  email: "alex@example.com",
  full_name: "Alex Rivera",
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

const MOCK_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const MOCK_FORMER_MEMBERSHIP: GroupMember = {
  group_id: RATIO_GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.FORMER_MEMBER,
  share_percentage: 0,
  share_units: 1,
  joined_at: TS,
};

describe("shellController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getOptionalUserIdMock.mockResolvedValue(USER_ID);
  });

  it("returns empty shell context when unauthenticated", async () => {
    getOptionalUserIdMock.mockResolvedValueOnce(null);
    const res = await shellController.getContext();
    expect(res.data).toEqual({ user: null, memberships: [] });
  });

  it("orchestrates scoped user profile and memberships without querying groups or notifications", async () => {
    const client = createTableMockClient({
      users: [MOCK_USER],
      group_members: [MOCK_MEMBERSHIP],
    });
    getClientMock.mockResolvedValue(client);

    const res = await shellController.getContext();
    expect(res.data.user).toEqual({
      id: USER_ID,
      fullName: "Alex Rivera",
      email: "alex@example.com",
      avatarUrl: null,
      displayCurrency: "USD",
      baseCurrency: "USD",
      personalShareCapCents: null,
    });
    expect(res.data.memberships).toHaveLength(1);
    expect(res.data.memberships[0]).toEqual({
      groupId: GROUP_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      sharePercentage: 50,
      shareUnits: 1,
      joinedAt: TS,
    });
    expect(client.fromCalls).not.toContain("groups");
    expect(client.fromCalls).not.toContain("notifications");
    expect(client.fromCalls).not.toContain("user_settings");

    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [MOCK_USER],
        group_members: [],
      }),
    );

    const emptyMembershipsRes = await shellController.getContext();
    expect(emptyMembershipsRes.data.user?.id).toBe(USER_ID);
    expect(emptyMembershipsRes.data.memberships).toEqual([]);
  });

  it("returns empty shell context when authenticated user profile row is missing", async () => {
    const client = createTableMockClient({
      users: [],
      group_members: [MOCK_MEMBERSHIP],
    });
    getClientMock.mockResolvedValue(client);

    const res = await shellController.getContext();
    expect(res.data).toEqual({ user: null, memberships: [] });
    expect(client.fromCalls).not.toContain("groups");
    expect(client.fromCalls).not.toContain("notifications");
  });

  it("maps FORMER_MEMBER memberships alongside active memberships", async () => {
    const client = createTableMockClient({
      users: [MOCK_USER],
      group_members: [MOCK_FORMER_MEMBERSHIP, MOCK_MEMBERSHIP],
    });
    getClientMock.mockResolvedValue(client);

    const res = await shellController.getContext();
    expect(res.data.user?.id).toBe(USER_ID);
    expect(res.data.memberships).toHaveLength(2);
    expect(res.data.memberships[0]).toMatchObject({
      groupId: RATIO_GROUP_ID,
      role: MEMBER_ROLE.MEMBER,
      status: MEMBER_STATUS.FORMER_MEMBER,
      sharePercentage: 0,
      shareUnits: 1,
    });
    expect(res.data.memberships[1]).toMatchObject({
      groupId: GROUP_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
    });
  });

  it("rejects non-object input with ValidationError", async () => {
    await expect(shellController.getContext("invalid")).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("propagates non-RecordNotFoundError database failures from user profile lookup", async () => {
    getClientMock.mockResolvedValue(
      createTableMockClient(
        {
          users: [],
          group_members: [],
        },
        {
          users: { code: "08006", message: "connection failure" },
        },
      ),
    );

    await expect(shellController.getContext()).rejects.toBeInstanceOf(
      DatabaseOperationError,
    );
  });
});
