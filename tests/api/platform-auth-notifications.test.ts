import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseOperationError, DomainConflictError } from "@/lib/errors";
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

import { authController } from "@/controllers/auth.controller";
import { notificationsController } from "@/controllers/notifications.controller";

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
  overrides?: {
    auth?: Record<string, unknown>;
    storage?: Record<string, unknown>;
  },
): {
  client: ReturnType<typeof wrapSupabaseClient>;
  calls: Array<{ method: string; args: unknown[] }>;
} {
  const calls: Array<{ method: string; args: unknown[] }> = [];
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
    BUILDER_METHODS.map((m) => [
      m,
      vi.fn((...args: unknown[]) => {
        calls.push({ method: m, args });
        return builder;
      }),
    ]),
  );
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(next()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn((table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder;
    }),
    rpc: vi.fn((fn: string, args?: unknown) => {
      calls.push({ method: "rpc", args: [fn, args] });
      return builder;
    }),
    auth: overrides?.auth ?? {},
    storage: overrides?.storage ?? {},
  };

  return { client: wrapSupabaseClient(rawClient), calls };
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

describe("authController", () => {
  it("sends magic link via Supabase OTP", async () => {
    const signInWithOtp = vi.fn().mockResolvedValue({ error: null });
    const { client } = createMockClient([], { auth: { signInWithOtp } });
    getClientMock.mockResolvedValue(client);

    const res = await authController.sendMagicLink({
      email: "alice@example.com",
      origin: "https://app.test",
    });
    expect(res.data.sent).toBe(true);
    expect(signInWithOtp).toHaveBeenCalledOnce();
  });

  it("handles OAuth callback, signOut, and unsupported passkey/demo endpoints", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: "alice@example.com",
          user_metadata: { full_name: "Alice" },
        },
      },
      error: null,
    });
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const { client, calls } = createMockClient([{ data: null, error: null }], {
      auth: { exchangeCodeForSession, signOut },
    });
    getClientMock.mockResolvedValue(client);

    const cb = await authController.handleCallback({
      code: "code-1",
      origin: "https://app.test",
    });
    expect(cb.redirectUrl).toBe("https://app.test/dashboard");
    expect(
      calls.some((c) => c.method === "from" && c.args[0] === "users"),
    ).toBe(true);

    const out = await authController.signOut({ origin: "https://app.test" });
    expect(out.clearSupabaseCookies).toBe(false);
    await expect(authController.handlePasskeyProxy({})).rejects.toThrow(
      DomainConflictError,
    );
    await expect(
      authController.devDemoLogin({ origin: "https://app.test" }),
    ).rejects.toThrow(DomainConflictError);
  });

  it("signs in demo user when LEDGERSPLIT_DEMO_MODE is enabled", async () => {
    const prevDemoMode = process.env.LEDGERSPLIT_DEMO_MODE;
    process.env.LEDGERSPLIT_DEMO_MODE = "true";
    try {
      const signInWithPassword = vi.fn().mockResolvedValue({
        data: {
          user: {
            id: USER_ID,
            email: "demo@ledgersplit.test",
            user_metadata: { full_name: "Jordan Doe" },
          },
        },
        error: null,
      });
      const { client, calls } = createMockClient(
        [{ data: null, error: null }],
        {
          auth: { signInWithPassword },
        },
      );
      getClientMock.mockResolvedValue(client);

      const res = await authController.devDemoLogin({
        origin: "https://app.test",
      });
      expect(res.redirectUrl).toBe("https://app.test/dashboard");
      expect(signInWithPassword).toHaveBeenCalledOnce();
      expect(
        calls.some((c) => c.method === "from" && c.args[0] === "users"),
      ).toBe(true);
    } finally {
      if (prevDemoMode === undefined) {
        delete process.env.LEDGERSPLIT_DEMO_MODE;
      } else {
        process.env.LEDGERSPLIT_DEMO_MODE = prevDemoMode;
      }
    }
  });
});

describe("notificationsController", () => {
  it("scopes queries and updates by authSession.getUserId() with DB range pagination", async () => {
    const { client, calls } = createMockClient([
      { data: [MOCK_NOTIFICATION], error: null, count: 1 },
      { data: [{ id: NOTIF_ID }], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const listRes = await notificationsController.list({
      page: 2,
      limit: 10,
      unreadOnly: "true",
    });
    expect(listRes.data).toHaveLength(1);
    expect(
      calls.some(
        (c) =>
          c.method === "eq" && c.args[0] === "user_id" && c.args[1] === USER_ID,
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.method === "range" && c.args[0] === 10 && c.args[1] === 19,
      ),
    ).toBe(true);

    const markRes = await notificationsController.markRead({ ids: [NOTIF_ID] });
    expect(markRes.data.updatedCount).toBe(1);
  });

  it("returns empty list on RecordNotFoundError and re-throws unexpected errors", async () => {
    const { client: emptyClient } = createMockClient([
      { data: [], error: null, count: 0 },
    ]);
    getClientMock.mockResolvedValue(emptyClient);

    await expect(notificationsController.list({})).resolves.toMatchObject({
      data: [],
      meta: { unreadCount: 0, totalCount: 0 },
    });

    const { client: brokenClient } = createMockClient([
      { data: null, error: { code: "XX000", message: "db down" } },
    ]);
    getClientMock.mockResolvedValue(brokenClient);
    await expect(notificationsController.list({})).rejects.toThrow(
      DatabaseOperationError,
    );
  });
});
