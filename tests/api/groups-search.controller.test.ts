import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupMember,
} from "@/types";

const mockGetUserId = vi.hoisted(() => vi.fn());
const mockListMembersByUser = vi.hoisted(() => vi.fn());
const mockListGroups = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: mockGetUserId,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByUser: mockListMembersByUser,
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    list: mockListGroups,
  },
}));

import { groupsController } from "@/controllers/groups.controller";

const USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "11111111-1111-4111-8111-111111111111";

function createSampleGroup(): Group {
  return {
    id: GROUP_ID,
    name: "Bali Trip",
    slug: "bali-trip-abc123",
    group_type: GROUP_TYPE.TRIP,
    category: GROUP_CATEGORY.TRIP,
    status: GROUP_STATUS.ACTIVE,
    base_currency: "USD",
    split_mode: SPLIT_MODE.EQUAL,
    operational_budget_cents: null,
    billing_cycle_anchor_day: 15,
    cycle_reset_day: 15,
    trip_auto_archive_enabled: false,
    trip_auto_archive_days: 30,
    residential_lease_prompt_enabled: false,
    zero_balance_since: null,
    lease_prompt_snoozed_until: null,
    archived_at: null,
    archived_by: null,
    invite_token: "invite-token-1",
    invite_token_version: 1,
    created_by: USER_ID,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function createSampleMembership(): GroupMember {
  return {
    group_id: GROUP_ID,
    user_id: USER_ID,
    role: MEMBER_ROLE.ADMIN,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: 50,
    share_units: 1,
    joined_at: "2026-01-01T00:00:00.000Z",
  };
}

describe("groupsController.list with q search parameter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserId.mockResolvedValue(USER_ID);
    mockListMembersByUser.mockResolvedValue([createSampleMembership()]);
  });

  it("trims q and forwards it to groupsService.list", async () => {
    const group = createSampleGroup();
    mockListGroups.mockResolvedValue({ groups: [group], totalCount: 1 });

    const response = await groupsController.list({
      q: "  Bali  ",
      pageSize: 6,
    });

    expect(mockListGroups).toHaveBeenCalledWith({ q: "Bali", pageSize: 6 });
    expect(response.data).toHaveLength(1);
    expect(response.data[0]?.id).toBe(GROUP_ID);
    expect(response.data[0]?.billingCycleAnchorDay).toBe(15);
    expect(response.data[0]?.currentUserRole).toBe(MEMBER_ROLE.ADMIN);
    expect(response.meta).toEqual({ totalCount: 1 });
  });

  it("rejects q longer than 100 characters", async () => {
    await expect(
      groupsController.list({ q: "a".repeat(101) }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(mockListGroups).not.toHaveBeenCalled();
  });
});
