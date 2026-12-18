import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordNotFoundError } from "@/lib/errors";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  SPLIT_MODE,
  type Group,
} from "@/types";

const mockGetClient = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: mockGetClient,
  },
}));

import { groupsService } from "@/services/groups.service";

function createSampleGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Bali Trip",
    slug: "bali-trip-abc123",
    group_type: GROUP_TYPE.TRIP,
    category: GROUP_CATEGORY.TRIP,
    status: GROUP_STATUS.ACTIVE,
    base_currency: "USD",
    split_mode: SPLIT_MODE.EQUAL,
    operational_budget_cents: null,
    billing_cycle_anchor_day: 1,
    cycle_reset_day: 1,
    trip_auto_archive_enabled: false,
    trip_auto_archive_days: 30,
    residential_lease_prompt_enabled: false,
    zero_balance_since: null,
    lease_prompt_snoozed_until: null,
    archived_at: null,
    archived_by: null,
    invite_token: "invite-token-1",
    invite_token_version: 1,
    created_by: "22222222-2222-4222-8222-222222222222",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function createMockSupabase(rows: Group[]) {
  const calls: {
    from: string[];
    eq: Array<[string, unknown]>;
    or: string[];
    range: Array<[number, number]>;
  } = {
    from: [],
    eq: [],
    or: [],
    range: [],
  };

  const queryBuilder = {
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    eq: vi.fn((col: string, val: unknown) => {
      calls.eq.push([col, val]);
      return queryBuilder;
    }),
    or: vi.fn((filter: string) => {
      calls.or.push(filter);
      return queryBuilder;
    }),
    range: vi.fn(async (from: number, to: number) => {
      calls.range.push([from, to]);
      return { data: rows, count: rows.length };
    }),
  };

  const client = {
    from: vi.fn((table: string) => {
      calls.from.push(table);
      return queryBuilder;
    }),
  };

  return { client, calls };
}

describe("groupsService.list with optional q search filtering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("applies single-table groups ilike .or() filter on name and slug when q is provided", async () => {
    const group = createSampleGroup();
    const { client, calls } = createMockSupabase([group]);
    mockGetClient.mockResolvedValue(client);

    const result = await groupsService.list({ q: "bali", pageSize: 6 });

    expect(calls.from).toEqual(["groups"]);
    expect(calls.or).toEqual(["name.ilike.%bali%,slug.ilike.%bali%"]);
    expect(calls.range).toEqual([[0, 5]]);
    expect(result).toEqual({ groups: [group], totalCount: 1 });
  });

  it("sanitizes PostgREST metacharacters from q before building the .or() filter", async () => {
    const group = createSampleGroup({ name: "Apt 4B", slug: "apt-4b" });
    const { client, calls } = createMockSupabase([group]);
    mockGetClient.mockResolvedValue(client);

    const result = await groupsService.list({ q: 'apt%_\\,()"4b' });

    expect(calls.or).toEqual([
      "name.ilike.%apt       4b%,slug.ilike.%apt       4b%",
    ]);
    expect(result.totalCount).toBe(1);
  });

  it("throws RecordNotFoundError when q contains only PostgREST metacharacters", async () => {
    const { client, calls } = createMockSupabase([]);
    mockGetClient.mockResolvedValue(client);

    await expect(
      groupsService.list({ q: '%_\\,()"' }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
    expect(calls.or).toEqual([]);
    expect(calls.range).toEqual([]);
  });

  it("omits .or() filter when q is undefined or whitespace", async () => {
    const group = createSampleGroup();
    const { client, calls } = createMockSupabase([group]);
    mockGetClient.mockResolvedValue(client);

    const result = await groupsService.list({ q: "   " });

    expect(calls.from).toEqual(["groups"]);
    expect(calls.or).toEqual([]);
    expect(result.groups).toHaveLength(1);
  });
});
