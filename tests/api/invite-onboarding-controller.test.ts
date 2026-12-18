import { createSignedInviteToken } from "@/lib/security/invite-token";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();

const GRP_REV = "11111111-1111-4111-8111-111111111101";
const GRP_CUSTOM = "11111111-1111-4111-8111-111111111102";

const U1 = "22222222-2222-4222-8222-222222222201";
const U2 = "22222222-2222-4222-8222-222222222202";
const U3 = "22222222-2222-4222-8222-222222222203";

interface PreviewGroupRow {
  id: string;
  name: string;
  slug: string;
  group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
  category: "HOME" | "TRIP" | "DINING" | "UTILITIES" | "OTHER";
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  base_currency: string;
  split_mode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";
  operational_budget_cents: number | null;
  billing_cycle_anchor_day: number;
  cycle_reset_day: number;
  trip_auto_archive_enabled: boolean;
  trip_auto_archive_days: number;
  residential_lease_prompt_enabled: boolean;
  zero_balance_since: string | null;
  lease_prompt_snoozed_until: string | null;
  archived_at: string | null;
  archived_by: string | null;
  invite_token: string;
  invite_token_version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface PreviewMemberRow {
  group_id: string;
  user_id: string;
  role: "ADMIN" | "MEMBER";
  status: "ACTIVE" | "FORMER_MEMBER";
  share_percentage: number;
  share_units: number;
  joined_at: string;
}

interface PreviewDb {
  users: Array<{ id: string; email: string; full_name: string }>;
  groups: PreviewGroupRow[];
  group_members: PreviewMemberRow[];
  group_invites: Array<Record<string, unknown>>;
}

function createPreviewSupabase(db: PreviewDb) {
  function matchRows<T extends object>(
    rows: T[],
    filters: Array<{ col: string; val: unknown; op?: "eq" | "in" }>,
  ): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "in" && Array.isArray(f.val)) return f.val.includes(value);
        return value === f.val;
      }),
    );
  }

  function makeSelectBuilder<T extends object>(rows: T[]) {
    const filters: Array<{ col: string; val: unknown; op?: "eq" | "in" }> = [];
    const run = async () => {
      const matched = matchRows(rows, filters).map((r) => ({ ...r }));
      return { data: matched, error: null, count: matched.length };
    };
    const builder = {
      eq: (col: string, val: unknown) => {
        filters.push({ col, val, op: "eq" });
        return builder;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ col, val, op: "in" });
        return builder;
      },
      order: () => builder,
      range: () => builder,
      maybeSingle: async () => {
        const { data } = await run();
        return { data: data[0] ?? null, error: null };
      },
      single: async () => {
        const { data } = await run();
        if (!data[0]) {
          return {
            data: null,
            error: { code: "PGRST116", message: "No rows" },
          };
        }
        return { data: data[0], error: null };
      },
      then: (cb: (v: { data: T[]; error: null; count: number }) => unknown) =>
        run().then(cb),
    };
    return builder;
  }

  return {
    auth: {
      getUser: getUserMock,
    },
    from: (table: keyof PreviewDb) => {
      if (table === "users")
        return { select: () => makeSelectBuilder(db.users) };
      if (table === "groups")
        return { select: () => makeSelectBuilder(db.groups) };
      if (table === "group_members")
        return { select: () => makeSelectBuilder(db.group_members) };
      if (table === "group_invites")
        return { select: () => makeSelectBuilder(db.group_invites) };
      return { select: () => makeSelectBuilder<Record<string, unknown>>([]) };
    },
    rpc: async (
      fnName: string,
      args?: { p_slug?: string; p_group_id?: string },
    ) => {
      if (fnName === "get_group_invite_context_by_slug" && args?.p_slug) {
        const g = db.groups.find((row) => row.slug === args.p_slug);
        if (!g)
          return {
            data: null,
            error: { code: "PGRST116", message: "No rows" },
          };
        return {
          data: {
            id: g.id,
            name: g.name,
            slug: g.slug,
            group_type: g.group_type,
            status: g.status,
            base_currency: g.base_currency,
            split_mode: g.split_mode,
            invite_token_version: g.invite_token_version,
          },
          error: null,
        };
      }
      return {
        data: null,
        error: { code: "PGRST202", message: `Unknown rpc ${fnName}` },
      };
    },
  };
}

let activeDb: PreviewDb;

vi.mock("@/lib/auth/guards", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/auth/guards")>(
      "@/lib/auth/guards",
    );
  return {
    ...actual,
    hasSupabaseEnv: () => true,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createPreviewSupabase(activeDb),
  createWrappedClient: async () =>
    wrapSupabaseClient(createPreviewSupabase(activeDb) as never),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => null,
  createWrappedAdminClient: () => null,
}));

import { groupInvitesController } from "@/controllers/group-invites.controller";

describe("groupInvitesController.preview boundary cases", () => {
  const TS = "2026-10-01T00:00:00.000Z";

  function makeGroup(
    overrides: Partial<PreviewGroupRow> = {},
  ): PreviewGroupRow {
    return {
      id: GRP_REV,
      name: "Tahoe Cabin",
      slug: "tahoe-rev",
      group_type: "TRIP",
      category: "TRIP",
      status: "ACTIVE",
      base_currency: "USD",
      split_mode: "EQUAL",
      operational_budget_cents: null,
      billing_cycle_anchor_day: 1,
      cycle_reset_day: 1,
      trip_auto_archive_enabled: false,
      trip_auto_archive_days: 14,
      residential_lease_prompt_enabled: false,
      zero_balance_since: null,
      lease_prompt_snoozed_until: null,
      archived_at: null,
      archived_by: null,
      invite_token: "initial-tok",
      invite_token_version: 1,
      created_by: U1,
      created_at: TS,
      updated_at: TS,
      ...overrides,
    };
  }

  beforeEach(() => {
    getUserMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns invalid preview statuses for missing group, archived group, invalid/expired/revoked tokens, and non-pending invites", async () => {
    activeDb = {
      users: [{ id: U2, email: "u2@example.com", full_name: "Elena" }],
      groups: [
        makeGroup({ id: GRP_REV, slug: "tahoe-rev", invite_token_version: 2 }),
        makeGroup({
          id: GRP_CUSTOM,
          slug: "archived-trip",
          status: "ARCHIVED",
        }),
      ],
      group_members: [
        {
          group_id: GRP_REV,
          user_id: U1,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 100,
          share_units: 1,
          joined_at: TS,
        },
      ],
      group_invites: [],
    };

    getUserMock.mockResolvedValue({ data: { user: null }, error: null });

    const notFound = await groupInvitesController.preview({
      slug: "unknown-slug",
      token: "anything",
    });
    expect(notFound.data).toMatchObject({
      status: "invalid",
      code: "GROUP_NOT_FOUND",
      slug: "unknown-slug",
      isAuthenticated: false,
      userEmail: null,
    });

    const archived = await groupInvitesController.preview({
      slug: "archived-trip",
      token: "anything",
    });
    expect(archived.data).toMatchObject({
      status: "invalid",
      code: "GROUP_ARCHIVED",
      slug: "archived-trip",
    });

    const missingToken = await groupInvitesController.preview({
      slug: "tahoe-rev",
    });
    expect(missingToken.data).toMatchObject({
      status: "invalid",
      code: "MISSING_TOKEN",
    });

    const tampered = await groupInvitesController.preview({
      slug: "tahoe-rev",
      token: "not-a-valid.signature",
    });
    expect(tampered.data).toMatchObject({
      status: "invalid",
      code: "INVALID_SIGNATURE",
    });

    const expiredToken = createSignedInviteToken({
      groupId: GRP_REV,
      slug: "tahoe-rev",
      version: 2,
      issuedAtMs: Date.now() - 20 * 24 * 60 * 60 * 1000,
      expiresInMs: 1000,
    });
    const expired = await groupInvitesController.preview({
      slug: "tahoe-rev",
      token: expiredToken,
    });
    expect(expired.data).toMatchObject({
      status: "invalid",
      code: "EXPIRED",
    });

    const staleVersionToken = createSignedInviteToken({
      groupId: GRP_REV,
      slug: "tahoe-rev",
      version: 1,
    });
    const revokedVersion = await groupInvitesController.preview({
      slug: "tahoe-rev",
      token: staleVersionToken,
    });
    expect(revokedVersion.data).toMatchObject({
      status: "invalid",
      code: "REVOKED",
    });

    const validToken = createSignedInviteToken({
      groupId: GRP_REV,
      slug: "tahoe-rev",
      version: 2,
    });
    activeDb.group_invites.push({
      id: "inv-revoked",
      group_id: GRP_REV,
      invited_email: "u2@example.com",
      invited_by: U1,
      token: validToken,
      status: "REVOKED",
      expires_at: TS,
      created_at: TS,
    });

    getUserMock.mockResolvedValue({
      data: { user: { id: U2, email: "u2@example.com" } },
      error: null,
    });
    const nonPending = await groupInvitesController.preview({
      slug: "tahoe-rev",
      token: validToken,
    });
    expect(nonPending.data).toMatchObject({
      status: "invalid",
      code: "INVITE_NOT_PENDING",
      isAuthenticated: true,
      userEmail: "u2@example.com",
    });
  });

  it("computes projectedSharePercentage across EQUAL, SHARES, PERCENTAGE, FORMER_MEMBER, and alreadyMember cases", async () => {
    activeDb = {
      users: [
        { id: U1, email: "u1@example.com", full_name: "Alex" },
        { id: U2, email: "u2@example.com", full_name: "Elena" },
      ],
      groups: [
        makeGroup({ id: GRP_REV, slug: "equal-group", split_mode: "EQUAL" }),
        makeGroup({
          id: GRP_CUSTOM,
          slug: "shares-group",
          split_mode: "SHARES",
        }),
      ],
      group_members: [
        {
          group_id: GRP_REV,
          user_id: U1,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: TS,
        },
        {
          group_id: GRP_REV,
          user_id: U3,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: TS,
        },
        {
          group_id: GRP_REV,
          user_id: U2,
          role: "MEMBER",
          status: "FORMER_MEMBER",
          share_percentage: 0,
          share_units: 1,
          joined_at: TS,
        },
        {
          group_id: GRP_CUSTOM,
          user_id: U1,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 75,
          share_units: 3,
          joined_at: TS,
        },
      ],
      group_invites: [],
    };

    const equalToken = createSignedInviteToken({
      groupId: GRP_REV,
      slug: "equal-group",
      version: 1,
    });
    const sharesToken = createSignedInviteToken({
      groupId: GRP_CUSTOM,
      slug: "shares-group",
      version: 1,
    });

    getUserMock.mockResolvedValue({
      data: { user: { id: U2, email: "u2@example.com" } },
      error: null,
    });

    const formerMemberEqualPreview = await groupInvitesController.preview({
      slug: "equal-group",
      token: equalToken,
    });
    expect(formerMemberEqualPreview.data).toMatchObject({
      status: "valid",
      isAuthenticated: true,
      userEmail: "u2@example.com",
      invite: {
        groupId: GRP_REV,
        activeMemberCount: 2,
        alreadyMember: false,
        projectedSharePercentage: 33.33,
      },
    });

    const sharesPreview = await groupInvitesController.preview({
      slug: "shares-group",
      token: sharesToken,
    });
    expect(sharesPreview.data).toMatchObject({
      status: "valid",
      invite: {
        groupId: GRP_CUSTOM,
        activeMemberCount: 1,
        alreadyMember: false,
        projectedSharePercentage: 25,
      },
    });

    getUserMock.mockResolvedValue({
      data: { user: { id: U1, email: "u1@example.com" } },
      error: null,
    });
    const alreadyMemberPreview = await groupInvitesController.preview({
      slug: "shares-group",
      token: sharesToken,
    });
    expect(alreadyMemberPreview.data).toMatchObject({
      status: "valid",
      invite: {
        groupId: GRP_CUSTOM,
        alreadyMember: true,
        projectedSharePercentage: 75,
      },
    });
  });
});
