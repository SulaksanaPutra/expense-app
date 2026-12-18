import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GROUP_CATEGORY,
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
const NOW_ISO = "2026-12-08T00:00:00.000Z";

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
  invite_token: "tok.sig",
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

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: vi.fn(async () => USER_ID),
    getOptionalUserId: vi.fn(async () => USER_ID),
    getProfile: vi.fn(async () => mockUser),
    getMemberships: vi.fn(async () => [mockMembership]),
    resolveRateLimitActorKey: vi.fn(async () => USER_ID),
    getClient: vi.fn(async () => null),
    getAdminClient: vi.fn(async () => null),
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    list: vi.fn(async () => ({ groups: [mockGroup], totalCount: 1 })),
    listByIds: vi.fn(async () => [mockGroup]),
    getById: vi.fn(async () => mockGroup),
    getBySlug: vi.fn(async () => mockGroup),
    update: vi.fn(async () => mockGroup),
    archive: vi.fn(async () => ({
      ...mockGroup,
      status: GROUP_STATUS.ARCHIVED,
      archived_at: NOW_ISO,
    })),
    restore: vi.fn(async () => ({
      ...mockGroup,
      status: GROUP_STATUS.ACTIVE,
      archived_at: null,
    })),
    remove: vi.fn(async () => ({ groupId: GROUP_ID })),
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    createGroupWithAdmin: vi.fn(async () => ({
      groupId: GROUP_ID,
      slug: mockGroup.slug,
    })),
    deleteGroupAtomic: vi.fn(async () => ({ groupId: GROUP_ID })),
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
  },
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Groups Lifecycle Hono Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serves /api/groups with cycleSlug query metadata", async () => {
    const res = await app.request("/api/groups?cycleSlug=2026-12");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: unknown[];
      meta: { cycleSlug: string };
    };
    expect(body.data).toHaveLength(1);
    expect(body.meta.cycleSlug).toBe("2026-12");
  });

  it("handles group lifecycle routes (POST, PATCH, archive, restore, DELETE)", async () => {
    const createRes = await app.request("/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Apartment 4B",
        category: "HOME",
        baseCurrency: "USD",
        splitMode: "EQUAL",
        operationalBudgetCents: null,
        billingCycleAnchorDay: 1,
        memberEmails: [],
      }),
    });
    expect(createRes.status).toBe(201);

    const patchRes = await app.request(`/api/groups/${GROUP_ID}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Apartment 4B Updated" }),
    });
    expect(patchRes.status).toBe(200);

    const archiveRes = await app.request(`/api/groups/${GROUP_ID}/archive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(archiveRes.status).toBe(200);

    const restoreRes = await app.request(`/api/groups/${GROUP_ID}/restore`, {
      method: "POST",
    });
    expect(restoreRes.status).toBe(200);

    const deleteRes = await app.request(`/api/groups/${GROUP_ID}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
  });
});
