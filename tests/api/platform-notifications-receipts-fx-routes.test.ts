import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type Notification,
  type User,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const NOTIF_ID = "55555555-5555-4555-8555-555555555555";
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

const mockNotification: Notification = {
  id: NOTIF_ID,
  user_id: USER_ID,
  group_id: GROUP_ID,
  actor_id: OTHER_USER_ID,
  expense_id: null,
  revision_id: null,
  type: "NEW_EXPENSE",
  title: "New expense",
  description: "Groceries added",
  delta_cents: 1200,
  currency: "USD",
  href: "/expenses",
  is_read: false,
  dedupe_key: null,
  created_at: NOW_ISO,
};

const BUILDER_METHODS = [
  "select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "is",
  "order", "limit", "range", "single", "maybeSingle",
] as const;

function createTableMockClient(tableRows: Record<string, unknown[]>) {
  return wrapSupabaseClient({
    from: vi.fn((table: string) => {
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
  });
}

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: vi.fn(async () => USER_ID),
    getOptionalUserId: vi.fn(async () => USER_ID),
    getProfile: vi.fn(async () => mockUser),
    getMemberships: vi.fn(async () => [mockMembership]),
    resolveRateLimitActorKey: vi.fn(async () => USER_ID),
    getClient: getClientMock,
    getAdminClient: vi.fn(async () => null),
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

vi.mock("@/services/expenses.service", () => ({
  expensesService: {
    list: vi.fn(async () => ({ expenses: [], totalCount: 0 })),
  },
}));

vi.mock("@/services/receipts.service", () => ({
  receiptsService: {
    getSignedUrl: vi.fn(async () => ({
      signedUrl: "https://storage.example.com/signed",
      storagePath: `${USER_ID}/${GROUP_ID}/receipt.png`,
      expiresInSeconds: 60,
    })),
    upload: vi.fn(async () => ({
      receiptUrl: `receipts://${USER_ID}/${GROUP_ID}/receipt.png`,
      storagePath: `${USER_ID}/${GROUP_ID}/receipt.png`,
      sizeBytes: 128,
    })),
  },
}));

vi.mock("@/services/fx.service", () => ({
  fxService: {
    getRate: vi.fn(async () => ({
      from: "USD",
      to: "EUR",
      rate: 0.92,
      source: "API" as const,
      isFallback: false,
    })),
  },
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Notifications, Receipts, Search, FX & Realtime Hono Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClientMock.mockResolvedValue(
      createTableMockClient({
        groups: [mockGroup],
        group_members: [mockMembership],
        notifications: [mockNotification],
      }),
    );
  });

  it("handles notifications, receipts, search, fx, and realtime routes", async () => {
    const notifRes = await app.request("/api/notifications");
    expect(notifRes.status).toBe(200);

    const receiptRes = await app.request(
      `/api/receipts?path=${encodeURIComponent(`${USER_ID}/${GROUP_ID}/receipt.png`)}`,
    );
    expect(receiptRes.status).toBe(200);

    const searchRes = await app.request("/api/search?q=groceries");
    expect(searchRes.status).toBe(200);

    const fxRes = await app.request("/api/fx?from=USD&to=EUR");
    expect(fxRes.status).toBe(200);

    const realtimeJsonRes = await app.request("/api/realtime/events");
    expect(realtimeJsonRes.status).toBe(200);

    const realtimeSseRes = await app.request("/api/realtime/events?stream=true");
    expect(realtimeSseRes.status).toBe(200);
    expect(realtimeSseRes.headers.get("content-type")).toContain("text/event-stream");
  });
});
