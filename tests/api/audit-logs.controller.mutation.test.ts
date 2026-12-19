import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import {
  AUDIT_LOG_CATEGORIES,
  AUDIT_LOG_FILTERS,
  GROUP_AUDIT_EVENT_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupAuditLog,
  type GroupMember,
  type User,
} from "@/types";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  auditLogsListMock,
  usersListByIdsMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  auditLogsListMock: vi.fn(),
  usersListByIdsMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { getByGroupAndUser: getByGroupAndUserMock },
}));

vi.mock("@/services/audit-logs.service", () => ({
  auditLogsService: { list: auditLogsListMock },
}));

vi.mock("@/services/users.service", () => ({
  usersService: { listByIds: usersListByIdsMock },
}));

import { auditLogsController } from "@/controllers/audit-logs.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const TS = "2026-12-01T00:00:00.000Z";

const ACTIVE_MEMBER: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const MOCK_USER: User = {
  id: USER_ID,
  full_name: "Alex",
  email: "alex@example.com",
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

function makeEntry(overrides: Partial<GroupAuditLog> = {}): GroupAuditLog {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    group_id: GROUP_ID,
    event_type: GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED,
    actor_id: USER_ID,
    summary: "Cycle closed",
    metadata: { details: ["line 1", 2] },
    created_at: TS,
    ...overrides,
  };
}

describe("auditLogsController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue(ACTIVE_MEMBER);
    usersListByIdsMock.mockResolvedValue([MOCK_USER]);
  });

  it("classifies all audit event categories, hydrates actors, and normalizes metadata.details", async () => {
    const entries: GroupAuditLog[] = [
      makeEntry({
        id: "e1",
        event_type: GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED,
        actor_id: USER_ID,
        metadata: { details: ["first", 123] },
      }),
      makeEntry({
        id: "e2",
        event_type: GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED,
        actor_id: OTHER_USER_ID,
        metadata: { details: "not-an-array" },
      }),
      makeEntry({
        id: "e3",
        event_type: GROUP_AUDIT_EVENT_TYPE.SPLIT_MODE_CHANGED,
        actor_id: null,
        metadata: ["array-metadata"] as unknown as Record<string, unknown>,
      }),
      makeEntry({
        id: "e4",
        event_type: GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_FLAGGED,
        actor_id: null,
        metadata: null,
      }),
      makeEntry({
        id: "e5",
        event_type: GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_CLEARED,
        actor_id: null,
        metadata: {},
      }),
      makeEntry({
        id: "e6",
        event_type: GROUP_AUDIT_EVENT_TYPE.MEMBER_JOINED,
        actor_id: USER_ID,
        metadata: { details: ["joined"] },
      }),
    ];

    auditLogsListMock.mockResolvedValueOnce({
      groupId: GROUP_ID,
      entries,
      totalCount: 6,
    });

    const res = await auditLogsController.list({
      groupId: GROUP_ID,
      filter: AUDIT_LOG_FILTERS.ALL,
      searchQuery: "cycle",
      page: "1",
      pageSize: "10",
    });

    expect(getByGroupAndUserMock).toHaveBeenCalledWith(GROUP_ID, USER_ID);
    expect(usersListByIdsMock).toHaveBeenCalledWith([
      USER_ID,
      OTHER_USER_ID,
    ]);
    expect(res.data.map((d) => d.category)).toEqual([
      AUDIT_LOG_CATEGORIES.LEDGER,
      AUDIT_LOG_CATEGORIES.RATIOS,
      AUDIT_LOG_CATEGORIES.RATIOS,
      AUDIT_LOG_CATEGORIES.RATIOS,
      AUDIT_LOG_CATEGORIES.RATIOS,
      AUDIT_LOG_CATEGORIES.GOVERNANCE,
    ]);
    expect(res.data[0]?.actor?.id).toBe(USER_ID);
    expect(res.data[0]?.details).toEqual(["first", "123"]);
    expect(res.data[1]?.actor).toBeNull();
    expect(res.data[1]?.details).toEqual([]);
    expect(res.data[2]?.actor).toBeNull();
    expect(res.data[2]?.details).toEqual([]);
    expect(res.data[3]?.details).toEqual([]);
    expect(res.data[4]?.details).toEqual([]);
    expect(res.data[5]?.details).toEqual(["joined"]);
    expect(res.meta).toEqual({
      pagination: {
        page: 1,
        pageSize: 10,
        totalItems: 6,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      groupId: GROUP_ID,
      totalCount: 6,
    });
  });

  it("denies access when user is not an active group member", async () => {
    getByGroupAndUserMock.mockResolvedValueOnce(null);
    await expect(
      auditLogsController.list({ groupId: GROUP_ID }),
    ).rejects.toThrow(AccessDeniedError);
    expect(auditLogsListMock).not.toHaveBeenCalled();
  });

  it("validates filter enum, UUID groupId, and positive integer pagination", async () => {
    for (const bad of [
      { groupId: "not-uuid" },
      { groupId: GROUP_ID, filter: "UNKNOWN" },
      { groupId: GROUP_ID, page: 0 },
      { groupId: GROUP_ID, page: 1.5 },
      { groupId: GROUP_ID, pageSize: 0 },
      { groupId: GROUP_ID, pageSize: -5 },
    ]) {
      await expect(auditLogsController.list(bad)).rejects.toThrow(
        ValidationError,
      );
    }
  });
});
