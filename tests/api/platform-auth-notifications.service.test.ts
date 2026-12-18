import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceNotConfiguredError, ValidationDomainError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { NOTIFICATION_TYPE, type Notification } from "@/types";

const { getClientMock, getUserIdMock, hasSupabaseEnvMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
  hasSupabaseEnvMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getClient: getClientMock, getUserId: getUserIdMock },
}));
vi.mock("@/lib/auth/guards", () => ({ hasSupabaseEnv: hasSupabaseEnvMock }));

import { authService } from "@/services/auth.service";
import { notificationsService } from "@/services/notifications.service";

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

function createMockClient(
  dbResults: {
    data: unknown;
    error: {
      code?: string | null;
      message?: string | null;
      details?: string | null;
      hint?: string | null;
    } | null;
    count?: number | null;
  }[],
): {
  client: ReturnType<typeof wrapSupabaseClient>;
} {
  const next = (): {
    data: unknown;
    error: {
      code?: string | null;
      message?: string | null;
      details?: string | null;
      hint?: string | null;
    } | null;
    count?: number | null;
  } =>
    dbResults.length > 0
      ? (dbResults.shift() as {
          data: unknown;
          error: {
            code?: string | null;
            message?: string | null;
            details?: string | null;
            hint?: string | null;
          } | null;
          count?: number | null;
        })
      : { data: null, error: null };
  const builder: Record<string, unknown> = Object.fromEntries(
    BUILDER_METHODS.map((m) => [m, vi.fn(() => builder)]),
  );
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(next()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn(() => builder),
    rpc: vi.fn(() => builder),
    auth: {},
    storage: {},
  };

  return { client: wrapSupabaseClient(rawClient) };
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const NOTIF_ID = "44444444-4444-4444-8444-444444444444";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_NOTIFICATION: Notification = {
  id: NOTIF_ID,
  user_id: USER_ID,
  group_id: GROUP_ID,
  actor_id: OTHER_USER_ID,
  expense_id: null,
  revision_id: null,
  type: NOTIFICATION_TYPE.NEW_EXPENSE,
  title: "New Expense",
  description: "Bob added Dinner",
  delta_cents: -2500,
  currency: "USD",
  href: `/groups/${GROUP_ID}`,
  is_read: false,
  dedupe_key: null,
  created_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_ID);
  hasSupabaseEnvMock.mockReturnValue(true);
});

describe("authService", () => {
  it("throws typed domain errors when magic link input is invalid or Supabase is unconfigured", async () => {
    await expect(
      authService.sendMagicLink({ email: "bad" }, "https://app.test"),
    ).rejects.toThrow(ValidationDomainError);

    hasSupabaseEnvMock.mockReturnValue(false);
    await expect(
      authService.sendMagicLink(
        { email: "alice@example.com" },
        "https://app.test",
      ),
    ).rejects.toThrow(ServiceNotConfiguredError);
  });
});

describe("notificationsService", () => {
  it("returns unreadCount and inserts notification batches", async () => {
    const { client } = createMockClient([
      { data: null, error: null, count: 4 },
      { data: null, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const countRes = await notificationsService.getUnreadCount(USER_ID);
    expect(countRes.unreadCount).toBe(4);
    const insertRes = await notificationsService.insertMany([
      MOCK_NOTIFICATION,
    ]);
    expect(insertRes.insertedCount).toBe(1);
  });
});
