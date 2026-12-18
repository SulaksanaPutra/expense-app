import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  DomainConflictError,
  ValidationError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  COMMON_DEFAULT,
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_CATEGORY,
  GROUP_DEFAULTS,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SETTLEMENT_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type Settlement,
  type User,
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

import { groupsController } from "@/controllers/groups.controller";
import { settlementsController } from "@/controllers/settlements.controller";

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
const GROUP_2_ID = "11111111-1111-4111-8111-111111111112";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const SETTLEMENT_ID = "44444444-4444-4444-8444-444444444444";
const HANDLE_ID = "55555555-5555-4555-8555-555555555555";
const TS = "2026-12-01T00:00:00.000Z";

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

const SAMPLE_GROUP: Group = {
  id: GROUP_ID,
  name: "Apartment 4B",
  slug: "apartment-4b",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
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

const SAMPLE_SETTLEMENT: Settlement = {
  id: SETTLEMENT_ID,
  group_id: GROUP_ID,
  payer_id: ADMIN_ID,
  recipient_id: MEMBER_ID,
  amount_cents: 2500,
  currency: "USD",
  payment_rail: PAYMENT_RAIL.VENMO,
  settlement_handle_id: HANDLE_ID,
  status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
  confirmed_by: null,
  confirmed_at: null,
  settled_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(ADMIN_ID);
});

describe("groupsController mutation coverage", () => {
  it("lists groups with status enum filter, currentUserRole mapping (including null), and optional cycleSlug meta", async () => {
    await expect(
      groupsController.list({ q: "x".repeat(101) }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: [ADMIN_MEMBER], error: null },
      {
        data: [SAMPLE_GROUP, { ...SAMPLE_GROUP, id: GROUP_2_ID }],
        error: null,
        count: 2,
      },
    ]);
    const res = await groupsController.list({
      status: GROUP_STATUS.ACTIVE,
      cycleSlug: "2026-12",
    });
    expect(res.meta).toEqual({ cycleSlug: "2026-12", totalCount: 2 });
    expect(res.data[0]?.currentUserRole).toBe(MEMBER_ROLE.ADMIN);
    expect(res.data[1]?.currentUserRole).toBeNull();

    mockClientWith([
      { data: [ADMIN_MEMBER], error: null },
      { data: [SAMPLE_GROUP], error: null, count: 1 },
    ]);
    const resNoCycle = await groupsController.list();
    expect(resNoCycle.meta?.cycleSlug).toBeUndefined();
    expect(resNoCycle.meta?.totalCount).toBe(1);
  });

  it("getById maps RecordNotFoundError and inactive members to GROUP_MEMBER_REQUIRED and rethrows unexpected DB errors", async () => {
    await expect(
      groupsController.getById({ groupId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    try {
      await groupsController.getById({ groupId: GROUP_ID });
      expect.fail("Expected AccessDeniedError");
    } catch (err) {
      expect(err).toBeInstanceOf(AccessDeniedError);
      expect((err as AccessDeniedError).details?.code).toBe(
        GROUP_MEMBER_ERROR_CODES.GROUP_MEMBER_REQUIRED,
      );
    }

    mockClientWith([
      {
        data: { ...ADMIN_MEMBER, status: MEMBER_STATUS.FORMER_MEMBER },
        error: null,
      },
    ]);
    try {
      await groupsController.getById({ groupId: GROUP_ID });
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
      groupsController.getById({ groupId: GROUP_ID }),
    ).rejects.toBeInstanceOf(DatabaseOperationError);
  });

  it("create validates currency anchors & trim, derives sanitized/trimmed/truncated/fallback slugs, and resolves groupType by category", async () => {
    await expect(
      groupsController.create({
        name: "   ",
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "USD",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.create({
        name: "Test",
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "US",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.create({
        name: "Test",
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "1USD",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.create({
        name: "Test",
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "USD1",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.create({
        name: "Test",
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "USD",
        splitMode: SPLIT_MODE.EQUAL,
        operationalBudgetCents: -1,
        billingCycleAnchorDay: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.create({
        name: "Test",
        category: GROUP_CATEGORY.HOME,
        baseCurrency: "USD",
        splitMode: SPLIT_MODE.EQUAL,
        billingCycleAnchorDay: 29,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // 1. Symbols-only name -> fallback prefix; UTILITIES -> RESIDENTIAL; padded currency trimmed & uppercased
    const callsFallback = mockClientWith([
      { data: { group_id: GROUP_ID, slug: "group-abc123" }, error: null },
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsController.create({
      name: "!!!",
      category: GROUP_CATEGORY.UTILITIES,
      baseCurrency: "  eur  ",
      splitMode: SPLIT_MODE.EQUAL,
      operationalBudgetCents: 0,
      billingCycleAnchorDay: 28,
    });
    const rpcFallback = callsFallback.find(
      (c) => c.method === "rpc" && c.args[0] === "create_group_with_admin",
    )?.args[1] as {
      p_slug: string;
      p_group_type: string;
      p_base_currency: string;
    };
    expect(rpcFallback.p_slug).toMatch(
      new RegExp(`^${GROUP_DEFAULTS.DEFAULT_SLUG_PREFIX}-[0-9a-f]{6}$`),
    );
    expect(rpcFallback.p_group_type).toBe(GROUP_TYPE.RESIDENTIAL);
    expect(rpcFallback.p_base_currency).toBe("EUR");

    // 2. HOME category -> RESIDENTIAL; slug collapses consecutive symbols and strips multi-hyphens on both ends
    const callsHome = mockClientWith([
      { data: { group_id: GROUP_ID, slug: "foo-bar-abc123" }, error: null },
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsController.create({
      name: "---Foo   Bar---",
      category: GROUP_CATEGORY.HOME,
      baseCurrency: "USD",
      splitMode: SPLIT_MODE.EQUAL,
      billingCycleAnchorDay: 1,
    });
    const rpcHome = callsHome.find(
      (c) => c.method === "rpc" && c.args[0] === "create_group_with_admin",
    )?.args[1] as { p_slug: string; p_group_type: string };
    expect(rpcHome.p_group_type).toBe(GROUP_TYPE.RESIDENTIAL);
    expect(rpcHome.p_slug).toMatch(/^foo-bar-[0-9a-f]{6}$/);

    // 3. TRIP category -> TRIP; long name truncated to <= 36 chars + hex suffix
    const callsTrip = mockClientWith([
      { data: { group_id: GROUP_ID, slug: "trip-abc123" }, error: null },
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsController.create({
      name: "---Super Long Bali Summer Roadtrip 2026 Adventure Group Name---",
      category: GROUP_CATEGORY.TRIP,
      baseCurrency: "USD",
      splitMode: SPLIT_MODE.SHARES,
      billingCycleAnchorDay: 15,
    });
    const rpcTrip = callsTrip.find(
      (c) => c.method === "rpc" && c.args[0] === "create_group_with_admin",
    )?.args[1] as { p_slug: string; p_group_type: string };
    expect(rpcTrip.p_group_type).toBe(GROUP_TYPE.TRIP);
    expect(rpcTrip.p_slug.startsWith("super-long-bali")).toBe(true);
    expect(rpcTrip.p_slug.length).toBeLessThanOrEqual(43);

    // 4. DINING -> RECURRING
    const callsDining = mockClientWith([
      { data: { group_id: GROUP_ID, slug: "dining-abc123" }, error: null },
      { data: SAMPLE_GROUP, error: null },
    ]);
    await groupsController.create({
      name: "Friday Dining",
      category: GROUP_CATEGORY.DINING,
      baseCurrency: "USD",
      splitMode: SPLIT_MODE.PERCENTAGE,
      billingCycleAnchorDay: 1,
    });
    const rpcDining = callsDining.find(
      (c) => c.method === "rpc" && c.args[0] === "create_group_with_admin",
    )?.args[1] as { p_group_type: string };
    expect(rpcDining.p_group_type).toBe(GROUP_TYPE.RECURRING);
  });

  it("update validates fields, enforces admin guard, rejects ARCHIVED groups with GROUP_ARCHIVED, and forwards only defined fields", async () => {
    await expect(
      groupsController.update({ groupId: GROUP_ID, name: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.update({ groupId: GROUP_ID, baseCurrency: "1GBP" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.update({ groupId: GROUP_ID, baseCurrency: "GBP1" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      groupsController.update({ groupId: GROUP_ID, cycleResetDay: 29 }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([{ data: REGULAR_MEMBER, error: null }]);
    await expect(
      groupsController.update({ groupId: GROUP_ID, name: "New Name" }),
    ).rejects.toMatchObject({
      details: { code: GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED },
    });

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: { ...SAMPLE_GROUP, status: GROUP_STATUS.ARCHIVED }, error: null },
    ]);
    try {
      await groupsController.update({ groupId: GROUP_ID, name: "New Name" });
      expect.fail("Expected DomainConflictError");
    } catch (err) {
      expect(err).toBeInstanceOf(DomainConflictError);
      expect((err as DomainConflictError).details?.code).toBe(
        GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      );
    }

    // Minimal patch (name only) must NOT include split_mode
    const minimalCalls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: SAMPLE_GROUP, error: null },
      { data: { ...SAMPLE_GROUP, name: "Only Name" }, error: null },
    ]);
    await groupsController.update({
      groupId: GROUP_ID,
      name: "  Only Name  ",
    });
    const minimalPatch = minimalCalls.find((c) => c.method === "update")
      ?.args[0] as Record<string, unknown>;
    expect(minimalPatch.name).toBe("Only Name");
    expect("split_mode" in minimalPatch).toBe(false);

    const updateCalls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: SAMPLE_GROUP, error: null },
      {
        data: {
          ...SAMPLE_GROUP,
          name: "Updated",
          category: GROUP_CATEGORY.TRIP,
          base_currency: "GBP",
          split_mode: SPLIT_MODE.SHARES,
          cycle_reset_day: 10,
        },
        error: null,
      },
    ]);
    const updated = await groupsController.update({
      groupId: GROUP_ID,
      name: "Updated",
      category: GROUP_CATEGORY.TRIP,
      baseCurrency: "  gbp  ",
      splitMode: SPLIT_MODE.SHARES,
      cycleResetDay: 10,
    });
    expect(updated.data.name).toBe("Updated");
    expect(updated.data.currentUserRole).toBe(MEMBER_ROLE.ADMIN);
    const patchCall = updateCalls.find((c) => c.method === "update");
    expect(patchCall?.args[0]).toMatchObject({
      name: "Updated",
      category: GROUP_CATEGORY.TRIP,
      base_currency: "GBP",
      split_mode: SPLIT_MODE.SHARES,
      cycle_reset_day: 10,
    });
  });

  it("archive computes snooze timestamp, and restore/remove validate UUIDs, enforce admin guard, and return mapped resources", async () => {
    await expect(
      groupsController.archive({
        groupId: GROUP_ID,
        snoozeLeasePromptDays: 366,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const beforeArchive = Date.now();
    const archiveCalls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      {
        data: {
          ...SAMPLE_GROUP,
          status: GROUP_STATUS.ARCHIVED,
          trip_auto_archive_enabled: true,
          trip_auto_archive_days: 30,
          residential_lease_prompt_enabled: false,
          lease_prompt_snoozed_until: "2026-12-11T00:00:00.000Z",
          archived_at: TS,
        },
        error: null,
      },
    ]);
    const archived = await groupsController.archive({
      groupId: GROUP_ID,
      tripAutoArchiveEnabled: true,
      tripAutoArchiveDays: 30,
      residentialLeasePromptEnabled: false,
      snoozeLeasePromptDays: 10,
    });
    expect(archived.data).toMatchObject({
      groupId: GROUP_ID,
      status: GROUP_STATUS.ARCHIVED,
      tripAutoArchiveEnabled: true,
      tripAutoArchiveDays: 30,
      residentialLeasePromptEnabled: false,
    });
    const archiveUpdate = archiveCalls.find((c) => c.method === "update")
      ?.args[0] as { lease_prompt_snoozed_until?: string };
    const snoozeDelta =
      Date.parse(archiveUpdate.lease_prompt_snoozed_until ?? "") -
      beforeArchive;
    expect(snoozeDelta).toBeGreaterThanOrEqual(10 * 86_400_000 - 5000);
    expect(snoozeDelta).toBeLessThanOrEqual(10 * 86_400_000 + 5000);

    // Restore
    await expect(
      groupsController.restore({ groupId: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([{ data: REGULAR_MEMBER, error: null }]);
    await expect(
      groupsController.restore({ groupId: GROUP_ID }),
    ).rejects.toBeInstanceOf(AccessDeniedError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: SAMPLE_GROUP, error: null },
    ]);
    const restored = await groupsController.restore({ groupId: GROUP_ID });
    expect(restored.data.status).toBe(GROUP_STATUS.ACTIVE);

    // Remove
    await expect(
      groupsController.remove({ groupId: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([{ data: REGULAR_MEMBER, error: null }]);
    await expect(
      groupsController.remove({ groupId: GROUP_ID }),
    ).rejects.toBeInstanceOf(AccessDeniedError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: SAMPLE_GROUP, error: null },
    ]);
    const removed = await groupsController.remove({ groupId: GROUP_ID });
    expect(removed.data).toEqual({ groupId: GROUP_ID });
  });
});

describe("settlementsController mutation coverage", () => {
  it("lists settlements with pagination meta, hydrated payer, and fallback recipient", async () => {
    await expect(
      settlementsController.list({ groupId: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.list({ groupId: GROUP_ID, page: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: [SAMPLE_SETTLEMENT], error: null, count: 1 },
      { data: [SAMPLE_USER], error: null },
    ]);
    const res = await settlementsController.list({
      groupId: GROUP_ID,
      cycleSlug: "2026-12",
      page: 1,
      pageSize: 10,
    });
    expect(res.meta).toMatchObject({
      groupId: GROUP_ID,
      totalCount: 1,
      pagination: { page: 1, pageSize: 10, totalItems: 1 },
    });
    expect(res.data[0]?.payer.fullName).toBe("Alice Doe");
    expect(res.data[0]?.recipient.fullName).toBe("Unknown User");
  });

  it("creates settlements with validation bounds (trimmed IDs, currency anchors, handle trim), default currency/rail/handle, and explicit overrides", async () => {
    await expect(
      settlementsController.create({
        groupId: "   ",
        payerId: ADMIN_ID,
        recipientId: MEMBER_ID,
        amountCents: 100,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.create({
        groupId: GROUP_ID,
        payerId: "   ",
        recipientId: MEMBER_ID,
        amountCents: 100,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.create({
        groupId: GROUP_ID,
        payerId: ADMIN_ID,
        recipientId: "   ",
        amountCents: 100,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.create({
        groupId: GROUP_ID,
        payerId: ADMIN_ID,
        recipientId: MEMBER_ID,
        amountCents: 0,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.create({
        groupId: GROUP_ID,
        payerId: ADMIN_ID,
        recipientId: MEMBER_ID,
        amountCents: 100,
        currency: "123",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.create({
        groupId: GROUP_ID,
        payerId: ADMIN_ID,
        recipientId: MEMBER_ID,
        amountCents: 100,
        currency: "1USD",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.create({
        groupId: GROUP_ID,
        payerId: ADMIN_ID,
        recipientId: MEMBER_ID,
        amountCents: 100,
        currency: "USD1",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.create({
        groupId: GROUP_ID,
        payerId: ADMIN_ID,
        recipientId: MEMBER_ID,
        amountCents: 100,
        settlementHandleId: "h".repeat(129),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const callsDefault = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      {
        data: {
          ...SAMPLE_SETTLEMENT,
          currency: COMMON_DEFAULT.CURRENCY,
          payment_rail: PAYMENT_RAIL.OTHER,
          settlement_handle_id: null,
        },
        error: null,
      },
      { data: [], error: null },
    ]);
    const resDefault = await settlementsController.create({
      groupId: GROUP_ID,
      payerId: ADMIN_ID,
      recipientId: MEMBER_ID,
      amountCents: 2500,
    });
    expect(resDefault.data.payer.fullName).toBe("Unknown User");
    expect(resDefault.data.recipient.fullName).toBe("Unknown User");
    const rpcDefault = callsDefault.find(
      (c) => c.method === "rpc" && c.args[0] === "create_settlement_atomic",
    );
    expect(rpcDefault?.args[1]).toEqual({
      p_group_id: GROUP_ID,
      p_actor_id: ADMIN_ID,
      p_payer_id: ADMIN_ID,
      p_recipient_id: MEMBER_ID,
      p_amount_cents: 2500,
      p_currency: COMMON_DEFAULT.CURRENCY,
      p_payment_rail: PAYMENT_RAIL.OTHER,
      p_settlement_handle_id: null,
    });

    const callsExplicit = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: SAMPLE_SETTLEMENT, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    await settlementsController.create({
      groupId: `  ${GROUP_ID}  `,
      payerId: `  ${ADMIN_ID}  `,
      recipientId: `  ${MEMBER_ID}  `,
      amountCents: 2500,
      currency: "  eur  ",
      paymentRail: PAYMENT_RAIL.VENMO,
      settlementHandleId: `  ${HANDLE_ID}  `,
    });
    const rpcExplicit = callsExplicit.find(
      (c) => c.method === "rpc" && c.args[0] === "create_settlement_atomic",
    );
    expect(rpcExplicit?.args[1]).toMatchObject({
      p_group_id: GROUP_ID,
      p_payer_id: ADMIN_ID,
      p_recipient_id: MEMBER_ID,
      p_currency: "EUR",
      p_payment_rail: PAYMENT_RAIL.VENMO,
      p_settlement_handle_id: HANDLE_ID,
    });
  });

  it("confirms and removes settlements with whitespace validation, active member guard, and exact RPC args", async () => {
    await expect(
      settlementsController.confirm({
        groupId: "   ",
        settlementId: SETTLEMENT_ID,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.confirm({ groupId: GROUP_ID, settlementId: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      {
        data: { ...ADMIN_MEMBER, status: MEMBER_STATUS.FORMER_MEMBER },
        error: null,
      },
    ]);
    await expect(
      settlementsController.confirm({
        groupId: GROUP_ID,
        settlementId: SETTLEMENT_ID,
      }),
    ).rejects.toBeInstanceOf(AccessDeniedError);

    const confirmCalls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      {
        data: { ...SAMPLE_SETTLEMENT, status: SETTLEMENT_STATUS.CONFIRMED },
        error: null,
      },
      { data: [SAMPLE_USER], error: null },
    ]);
    const confirmed = await settlementsController.confirm({
      groupId: `  ${GROUP_ID}  `,
      settlementId: `  ${SETTLEMENT_ID}  `,
    });
    expect(confirmed.data.status).toBe(SETTLEMENT_STATUS.CONFIRMED);
    expect(confirmed.data.payer.fullName).toBe("Alice Doe");
    expect(confirmed.data.recipient.fullName).toBe("Unknown User");
    expect(
      confirmCalls.find(
        (c) => c.method === "rpc" && c.args[0] === "confirm_settlement_atomic",
      )?.args[1],
    ).toEqual({
      p_group_id: GROUP_ID,
      p_settlement_id: SETTLEMENT_ID,
      p_actor_id: ADMIN_ID,
    });

    await expect(
      settlementsController.remove({
        groupId: "   ",
        settlementId: SETTLEMENT_ID,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      settlementsController.remove({ groupId: GROUP_ID, settlementId: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);

    const removeCalls = mockClientWith([
      { data: ADMIN_MEMBER, error: null },
      { data: SAMPLE_SETTLEMENT, error: null },
    ]);
    const removed = await settlementsController.remove({
      groupId: `  ${GROUP_ID}  `,
      settlementId: `  ${SETTLEMENT_ID}  `,
    });
    expect(removed.data.settlementId).toBe(SETTLEMENT_ID);
    expect(Number.isNaN(Date.parse(removed.data.deletedAt))).toBe(false);
    expect(
      removeCalls.find(
        (c) => c.method === "rpc" && c.args[0] === "delete_settlement_atomic",
      )?.args[1],
    ).toEqual({
      p_group_id: GROUP_ID,
      p_settlement_id: SETTLEMENT_ID,
      p_actor_id: ADMIN_ID,
    });
  });
});
