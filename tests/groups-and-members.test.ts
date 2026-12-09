import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY, GROUP_INVITE_STATUS, GROUP_STATUS, GROUP_TYPE,
  MEMBER_ROLE, MEMBER_STATUS, SPLIT_MODE,
  type Group, type GroupInvite, type GroupMember, type GroupSetting,
} from "@/types";

const { getClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: { getClient: getClientMock, getUserId: getUserIdMock },
}));

import { groupInvitesService } from "@/services/group-invites.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupSettingsService } from "@/services/group-settings.service";
import { groupsService } from "@/services/groups.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}
type CallLog = Array<{ method: string; args: unknown[] }>;

const BUILDER_METHODS = [
  "select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "is",
  "gte", "lt", "lte", "ilike", "order", "limit", "range", "single", "maybeSingle",
] as const;

function createWrappedMockClient(resultQueue: MockSupabaseResult[]) {
  const calls: CallLog = [];
  const nextResult = () =>
    resultQueue.length > 0 ? (resultQueue.shift() as MockSupabaseResult) : { data: null, error: null };
  const builder: Record<string, unknown> = {};
  for (const method of BUILDER_METHODS) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (onFulfilled?: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) =>
    Promise.resolve(nextResult()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn((table: string) => { calls.push({ method: "from", args: [table] }); return builder; }),
    rpc: vi.fn((fn: string, args?: unknown) => { calls.push({ method: "rpc", args: [fn, args] }); return builder; }),
  };
  return { client: wrapSupabaseClient(rawClient), calls };
}

const hasCall = (calls: CallLog, method: string, ...args: unknown[]) =>
  calls.some((c) => c.method === method && args.every((a, i) => c.args[i] === a));

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const INVITE_ID = "44444444-4444-4444-8444-444444444444";
const TS = "2026-12-01T00:00:00.000Z";

const MOCK_GROUP: Group = {
  id: GROUP_ID, name: "Apartment 4B", slug: "apartment-4b",
  group_type: GROUP_TYPE.RESIDENTIAL, category: GROUP_CATEGORY.HOME, status: GROUP_STATUS.ACTIVE,
  base_currency: "USD", split_mode: SPLIT_MODE.EQUAL, operational_budget_cents: null,
  billing_cycle_anchor_day: 1, cycle_reset_day: 1, trip_auto_archive_enabled: false,
  trip_auto_archive_days: 14, residential_lease_prompt_enabled: true, zero_balance_since: null,
  lease_prompt_snoozed_until: null, archived_at: null, archived_by: null,
  invite_token: "token-123", invite_token_version: 1, created_by: ADMIN_ID,
  created_at: TS, updated_at: TS,
};

const MOCK_SETTING: GroupSetting = {
  group_id: GROUP_ID, auto_settle_on_reset: true, allow_any_member_add_expense: true,
  require_receipt_over_100: false, send_cycle_close_reminders: true, updated_at: TS,
};

const MOCK_ADMIN_MEMBER: GroupMember = {
  group_id: GROUP_ID, user_id: ADMIN_ID, role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS,
};

const MOCK_REGULAR_MEMBER: GroupMember = {
  group_id: GROUP_ID, user_id: MEMBER_ID, role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS,
};

const MOCK_INVITE: GroupInvite = {
  id: INVITE_ID, group_id: GROUP_ID, invited_email: "new@example.com",
  invited_by: ADMIN_ID, token: "signed-token", status: GROUP_INVITE_STATUS.PENDING,
  expires_at: "2026-12-20T00:00:00.000Z", created_at: TS,
};

const mockClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(ADMIN_ID);
});

describe("groupsService", () => {
  it("lists groups with DB-level range pagination and status filter", async () => {
    const calls = mockClientWith([{ data: [MOCK_GROUP], error: null, count: 7 }]);
    const result = await groupsService.list({ status: GROUP_STATUS.ACTIVE, page: 2, pageSize: 3 });

    expect(result).toEqual({ groups: [MOCK_GROUP], totalCount: 7 });
    expect(hasCall(calls, "from", "groups")).toBe(true);
    expect(hasCall(calls, "eq", "status", GROUP_STATUS.ACTIVE)).toBe(true);
    expect(hasCall(calls, "range", 3, 5)).toBe(true);
  });

  it("archives a group using GROUP_STATUS.ARCHIVED", async () => {
    const archived = { ...MOCK_GROUP, status: GROUP_STATUS.ARCHIVED, archived_by: ADMIN_ID, archived_at: TS };
    const calls = mockClientWith([{ data: archived, error: null }]);
    const result = await groupsService.archive(GROUP_ID, ADMIN_ID);

    expect(result.status).toBe(GROUP_STATUS.ARCHIVED);
    expect(hasCall(calls, "from", "groups")).toBe(true);
    expect(hasCall(calls, "eq", "id", GROUP_ID)).toBe(true);
  });
});

describe("groupSettingsService", () => {
  it("fetches and upserts group_settings", async () => {
    const calls = mockClientWith([
      { data: MOCK_SETTING, error: null },
      { data: { ...MOCK_SETTING, require_receipt_over_100: true }, error: null },
    ]);

    const fetched = await groupSettingsService.getByGroup(GROUP_ID);
    const updated = await groupSettingsService.upsert(GROUP_ID, { requireReceiptOver100: true });

    expect(fetched).toEqual(MOCK_SETTING);
    expect(updated.require_receipt_over_100).toBe(true);
    expect(calls.filter((c) => c.method === "from" && c.args[0] === "group_settings")).toHaveLength(2);
  });
});

describe("groupMembersService", () => {
  it("lists members by group with range pagination and updates role", async () => {
    const calls = mockClientWith([
      { data: [MOCK_ADMIN_MEMBER, MOCK_REGULAR_MEMBER], error: null, count: 2 },
      { data: { ...MOCK_REGULAR_MEMBER, role: MEMBER_ROLE.ADMIN }, error: null },
    ]);

    const listRes = await groupMembersService.listByGroup(GROUP_ID, { page: 1, pageSize: 10 });
    const roleRes = await groupMembersService.updateRole(GROUP_ID, MEMBER_ID, MEMBER_ROLE.ADMIN);

    expect(listRes).toEqual({ members: [MOCK_ADMIN_MEMBER, MOCK_REGULAR_MEMBER], totalCount: 2 });
    expect(roleRes.role).toBe(MEMBER_ROLE.ADMIN);
    expect(hasCall(calls, "range", 0, 9)).toBe(true);
  });
});

describe("groupInvitesService", () => {
  it("lists invites with range pagination and revokes pending invite", async () => {
    const calls = mockClientWith([
      { data: [MOCK_INVITE], error: null, count: 1 },
      { data: { ...MOCK_INVITE, status: GROUP_INVITE_STATUS.REVOKED }, error: null },
    ]);

    const listRes = await groupInvitesService.listByGroup(GROUP_ID, { page: 1, pageSize: 5 });
    const revoked = await groupInvitesService.revoke(GROUP_ID, INVITE_ID);

    expect(listRes).toEqual({ invites: [MOCK_INVITE], totalCount: 1 });
    expect(revoked.status).toBe(GROUP_INVITE_STATUS.REVOKED);
    expect(hasCall(calls, "from", "group_invites")).toBe(true);
    expect(hasCall(calls, "range", 0, 4)).toBe(true);
  });
});
