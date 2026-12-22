import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainConflictError, ValidationError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupMember,
} from "@/types";

const { getClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getClientMock,
    getUserId: getUserIdMock,
  },
}));

import { groupMembersController } from "@/controllers/group-members.controller";
import { groupSettingsController } from "@/controllers/group-settings.controller";
import { groupsController } from "@/controllers/groups.controller";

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

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const OUTSIDER_ID = "44444444-4444-4444-8444-444444444444";
const TS = "2026-12-01T00:00:00.000Z";

const BASE_GROUP: Group = {
  id: GROUP_ID,
  name: "Apartment 4B",
  slug: "apartment-4b",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.PERCENTAGE,
  operational_budget_cents: null,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: false,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "token-123",
  invite_token_version: 1,
  created_by: ADMIN_ID,
  created_at: TS,
  updated_at: TS,
};

const ADMIN_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: ADMIN_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const REGULAR_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: MEMBER_ID,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(ADMIN_ID);
});

describe("FE-FIX-03: memberShares persistence and archived group settings guard", () => {
  it("persists percentage memberShares via groupMembersController.updateShares and clears NEEDS_RATIO_UPDATE via groupsController.update", async () => {
    const updatedAdmin = { ...ADMIN_MEMBER, share_percentage: 60 };
    const updatedMember = { ...REGULAR_MEMBER, share_percentage: 40 };
    const calls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
      { data: [updatedAdmin, updatedMember], error: null },
      {
        data: [
          { id: ADMIN_ID, full_name: "Admin", email: "admin@example.com" },
          { id: MEMBER_ID, full_name: "Member", email: "member@example.com" },
        ],
        error: null,
      },
    ]);

    const res = await groupMembersController.updateShares({
      groupId: GROUP_ID,
      splitMode: SPLIT_MODE.PERCENTAGE,
      memberShares: [
        { userId: ADMIN_ID, sharePercentage: 60 },
        { userId: MEMBER_ID, sharePercentage: 40 },
      ],
    });

    expect(
      res.data.map((m) => ({
        userId: m.userId,
        sharePercentage: m.sharePercentage,
        shareUnits: m.shareUnits,
      })),
    ).toEqual([
      { userId: ADMIN_ID, sharePercentage: 60, shareUnits: 1 },
      { userId: MEMBER_ID, sharePercentage: 40, shareUnits: 1 },
    ]);
    const memberUpserts = calls.filter(
      (c, i) =>
        c.method === "upsert" &&
        calls[i - 1]?.method === "from" &&
        calls[i - 1]?.args[0] === "group_members",
    );
    expect(memberUpserts).toHaveLength(1);
    expect(memberUpserts[0].args[0]).toEqual([
      { group_id: GROUP_ID, user_id: ADMIN_ID, share_percentage: 60 },
      { group_id: GROUP_ID, user_id: MEMBER_ID, share_percentage: 40 },
    ]);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      {
        data: { ...BASE_GROUP, status: GROUP_STATUS.NEEDS_RATIO_UPDATE },
        error: null,
      },
      { data: { ...BASE_GROUP, status: GROUP_STATUS.ACTIVE }, error: null },
    ]);
    const groupRes = await groupsController.update({
      groupId: GROUP_ID,
      splitMode: SPLIT_MODE.PERCENTAGE,
      status: GROUP_STATUS.ACTIVE,
    });
    expect(groupRes.data.status).toBe(GROUP_STATUS.ACTIVE);
  });

  it("rejects percentage memberShares that do not sum to 100%", async () => {
    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
    ]);

    await expect(
      groupMembersController.updateShares({
        groupId: GROUP_ID,
        splitMode: SPLIT_MODE.PERCENTAGE,
        memberShares: [
          { userId: ADMIN_ID, sharePercentage: 55 },
          { userId: MEMBER_ID, sharePercentage: 40 },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects duplicate or non-active member allocations", async () => {
    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
    ]);
    await expect(
      groupMembersController.updateShares({
        groupId: GROUP_ID,
        splitMode: SPLIT_MODE.PERCENTAGE,
        memberShares: [
          { userId: ADMIN_ID, sharePercentage: 50 },
          { userId: ADMIN_ID, sharePercentage: 50 },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
    ]);
    await expect(
      groupMembersController.updateShares({
        groupId: GROUP_ID,
        splitMode: SPLIT_MODE.PERCENTAGE,
        memberShares: [
          { userId: ADMIN_ID, sharePercentage: 50 },
          { userId: OUTSIDER_ID, sharePercentage: 50 },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("persists SHARES mode shareUnits and derives percentages summing to 100%", async () => {
    const calls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
      {
        data: [
          { ...ADMIN_MEMBER, share_percentage: 75, share_units: 3 },
          { ...REGULAR_MEMBER, share_percentage: 25, share_units: 1 },
        ],
        error: null,
      },
      {
        data: [
          { id: ADMIN_ID, full_name: "Admin", email: "admin@example.com" },
          { id: MEMBER_ID, full_name: "Member", email: "member@example.com" },
        ],
        error: null,
      },
    ]);

    const res = await groupMembersController.updateShares({
      groupId: GROUP_ID,
      splitMode: SPLIT_MODE.SHARES,
      memberShares: [
        { userId: ADMIN_ID, shareUnits: 3 },
        { userId: MEMBER_ID, shareUnits: 1 },
      ],
    });

    expect(
      res.data.map((m) => ({
        userId: m.userId,
        sharePercentage: m.sharePercentage,
        shareUnits: m.shareUnits,
      })),
    ).toEqual([
      { userId: ADMIN_ID, sharePercentage: 75, shareUnits: 3 },
      { userId: MEMBER_ID, sharePercentage: 25, shareUnits: 1 },
    ]);
    const memberUpserts = calls.filter(
      (c, i) =>
        c.method === "upsert" &&
        calls[i - 1]?.method === "from" &&
        calls[i - 1]?.args[0] === "group_members",
    );
    expect(memberUpserts[0].args[0]).toEqual([
      {
        group_id: GROUP_ID,
        user_id: ADMIN_ID,
        share_percentage: 75,
        share_units: 3,
      },
      {
        group_id: GROUP_ID,
        user_id: MEMBER_ID,
        share_percentage: 25,
        share_units: 1,
      },
    ]);
  });

  it("rejects non-positive or missing shareUnits in SHARES mode", async () => {
    await expect(
      groupMembersController.updateShares({
        groupId: GROUP_ID,
        splitMode: SPLIT_MODE.SHARES,
        memberShares: [
          { userId: ADMIN_ID, shareUnits: 0 },
          { userId: MEMBER_ID, shareUnits: 1 },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [ADMIN_MEMBER, REGULAR_MEMBER], error: null, count: 2 },
    ]);
    await expect(
      groupMembersController.updateShares({
        groupId: GROUP_ID,
        splitMode: SPLIT_MODE.SHARES,
        memberShares: [{ userId: ADMIN_ID, sharePercentage: 100 }],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects archived groups in groupsController.update", async () => {
    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: { ...BASE_GROUP, status: GROUP_STATUS.ARCHIVED }, error: null },
    ]);
    await expect(
      groupsController.update({
        groupId: GROUP_ID,
        splitMode: SPLIT_MODE.PERCENTAGE,
      }),
    ).rejects.toMatchObject({
      details: { code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED },
    });
  });
});
