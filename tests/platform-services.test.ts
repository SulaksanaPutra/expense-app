import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationDomainError } from "@/lib/errors";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { accountService } from "@/services/account.service";
import { auditLogsService } from "@/services/audit-logs.service";
import { authService } from "@/services/auth.service";
import { fxService } from "@/services/fx.service";
import { notificationsService } from "@/services/notifications.service";
import { realtimeService } from "@/services/realtime.service";
import { receiptsService } from "@/services/receipts.service";
import { remindersService } from "@/services/reminders.service";
import { searchService } from "@/services/search.service";
import { securitySessionsService } from "@/services/security-sessions.service";
import { settlementHandlesService } from "@/services/settlement-handles.service";
import { shellService } from "@/services/shell.service";
import { transactionsService } from "@/services/transactions.service";
import { userSettingsService } from "@/services/user-settings.service";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SPLIT_METHOD,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type User,
  type UserSetting,
} from "@/types";

const mockSession = vi.hoisted(() => ({
  supabase: null as unknown,
  userId: null as string | null,
  hasEnv: true,
  adminClient: null as unknown,
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: vi.fn(async () => mockSession.supabase),
    getAdminClient: vi.fn(async () => mockSession.adminClient),
    getUserId: vi.fn(async () => {
      if (!mockSession.userId) {
        const err = new Error("Authentication required.") as Error & {
          status: number;
          code: string;
        };
        err.status = 401;
        err.code = "UNAUTHORIZED";
        throw err;
      }
      return mockSession.userId;
    }),
    getOptionalUserId: vi.fn(async () => mockSession.userId),
    resolveRateLimitActorKey: vi.fn(
      async () => mockSession.userId ?? "anonymous",
    ),
  },
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: vi.fn(() => mockSession.hasEnv),
}));

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const TS = "2026-01-01T00:00:00.000Z";

function makeProfile(overrides: Partial<User> = {}): User {
  return {
    id: USER_ID,
    full_name: "Alex Rivera",
    email: "alex@example.com",
    phone_number: "+14155550100",
    phone_verified: true,
    timezone: "America/Los_Angeles",
    base_currency: "USD",
    display_currency: "USD",
    personal_share_cap_cents: 50000,
    is_guest: false,
    created_at: TS,
    updated_at: TS,
    ...overrides,
  };
}

function makeMembership(overrides: Partial<GroupMember> = {}): GroupMember {
  return {
    group_id: GROUP_ID,
    user_id: USER_ID,
    role: MEMBER_ROLE.ADMIN,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: 50,
    share_units: 1,
    joined_at: TS,
    ...overrides,
  };
}

function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: GROUP_ID,
    name: "Apt 4B",
    slug: "apt-4b",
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
    invite_token: "inv-1",
    invite_token_version: 1,
    created_by: USER_ID,
    created_at: TS,
    updated_at: TS,
    ...overrides,
  };
}

interface QueryResult {
  data?: unknown;
  error?: { message: string; code?: string } | null;
  count?: number | null;
}

class MockQueryBuilder {
  private result: QueryResult;
  constructor(result: QueryResult) {
    this.result = result;
  }
  select(): this {
    return this;
  }
  insert(): this {
    return this;
  }
  update(): this {
    return this;
  }
  delete(): this {
    return this;
  }
  upsert(): this {
    return this;
  }
  eq(): this {
    return this;
  }
  neq(): this {
    return this;
  }
  in(): this {
    return this;
  }
  is(): this {
    return this;
  }
  gte(): this {
    return this;
  }
  ilike(): this {
    return this;
  }
  or(): this {
    return this;
  }
  order(): this {
    return this;
  }
  range(): this {
    return this;
  }
  limit(): this {
    return this;
  }
  maybeSingle(): this {
    return this;
  }
  single(): this {
    return this;
  }
  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.result).then(onfulfilled, onrejected);
  }
}

function createTableMock(
  tableHandlers: Record<string, () => QueryResult>,
  overrides: {
    auth?: Record<string, unknown>;
    storage?: Record<string, unknown>;
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<QueryResult>;
  } = {},
) {
  return wrapSupabaseClient({
    from: vi.fn((table: string) => {
      const handler = tableHandlers[table];
      return new MockQueryBuilder(handler ? handler() : { data: [], error: null });
    }),
    auth: overrides.auth ?? {
      getUser: vi.fn(async () => ({
        data: {
          user: mockSession.userId
            ? { id: mockSession.userId, email: "alex@example.com", app_metadata: {}, identities: [] }
            : null,
        },
        error: null,
      })),
      getSession: vi.fn(async () => ({ data: { session: null } })),
      signOut: vi.fn(async () => ({ error: null })),
      updateUser: vi.fn(async () => ({ error: null })),
    },
    storage: overrides.storage ?? {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn(async () => ({
          data: { signedUrl: "https://storage.example/signed-receipt" },
          error: null,
        })),
        upload: vi.fn(async () => ({ error: null })),
        list: vi.fn(async () => ({ data: [], error: null })),
      })),
    },
    rpc: overrides.rpc
      ? vi.fn((fn: string, args: Record<string, unknown>) =>
          new MockQueryBuilder({ data: null, error: null }).then(() =>
            overrides.rpc!(fn, args),
          ),
        )
      : vi.fn(() => new MockQueryBuilder({ data: null, error: null })),
  });
}

describe("ADR-0011 Namespaced Platform & Support Services", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    fxService.clearCacheForTests();
    mockSession.hasEnv = true;
    mockSession.adminClient = null;
    mockSession.userId = USER_ID;
    mockSession.supabase = createTableMock({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("auditLogsService", () => {
    it("lists, filters, and appends group audit logs", async () => {
      mockSession.supabase = createTableMock({
        group_audit_logs: () => ({
          data: [
            {
              id: "a1",
              group_id: GROUP_ID,
              actor_id: USER_ID,
              event_type: "RATIOS_UPDATED",
              summary: "Updated split ratios",
              metadata: {},
              created_at: "2026-12-01T10:00:00.000Z",
            },
          ],
          count: 1,
          error: null,
        }),
      });

      const listRes = await auditLogsService.list({
        groupId: GROUP_ID,
        filter: "RULES",
        searchQuery: "ratios",
      });
      expect(listRes.entries).toHaveLength(1);
      expect(listRes.entries[0]?.id).toBe("a1");

      mockSession.supabase = createTableMock({
        group_audit_logs: () => ({
          data: {
            id: "a3",
            group_id: GROUP_ID,
            actor_id: USER_ID,
            event_type: "GROUP_ARCHIVED",
            summary: "Archived group",
            metadata: {},
            created_at: "2026-12-08T00:00:00.000Z",
          },
          error: null,
        }),
      });

      const appendRes = await auditLogsService.append({
        groupId: GROUP_ID,
        eventType: "GROUP_ARCHIVED",
        summary: "Archived group",
      });
      expect(appendRes.event_type).toBe("GROUP_ARCHIVED");
    });
  });

  describe("remindersService", () => {
    it("creates and lists reminder logs", async () => {
      const createdRow = {
        id: "rem-new",
        creditor_id: USER_ID,
        debtor_id: OTHER_USER_ID,
        group_id: GROUP_ID,
        channel: "SMS",
        sent_at: "2026-12-08T12:00:00.000Z",
      };

      mockSession.supabase = createTableMock({
        reminder_logs: () => ({ data: createdRow, error: null }),
      });

      const created = await remindersService.create({
        creditor_id: USER_ID,
        debtor_id: OTHER_USER_ID,
        group_id: GROUP_ID,
        channel: "SMS",
      });
      expect(created.channel).toBe("SMS");

      mockSession.supabase = createTableMock({
        reminder_logs: () => ({ data: [createdRow], count: 1, error: null }),
      });

      const listRes = await remindersService.list({ groupId: GROUP_ID });
      expect(listRes.logs).toHaveLength(1);
    });
  });

  describe("notificationsService", () => {
    it("lists, counts unread, marks read, and inserts notifications", async () => {
      mockSession.supabase = createTableMock({
        notifications: () => ({
          data: [
            {
              id: "n1",
              user_id: USER_ID,
              group_id: GROUP_ID,
              actor_id: OTHER_USER_ID,
              expense_id: null,
              revision_id: null,
              type: "NEW_EXPENSE",
              title: "New expense",
              description: "Dinner",
              delta_cents: 2500,
              currency: "USD",
              href: "/expenses",
              is_read: false,
              created_at: "2026-12-08T10:00:00.000Z",
            },
          ],
          count: 1,
          error: null,
        }),
      });

      const listRes = await notificationsService.list(USER_ID, { limit: 10 });
      expect(listRes.notifications).toHaveLength(1);
      expect(listRes.unreadCount).toBe(1);

      const countRes = await notificationsService.getUnreadCount(USER_ID);
      expect(countRes.unreadCount).toBe(1);

      const markRes = await notificationsService.markRead(USER_ID, { ids: ["n1"] });
      expect(markRes.updatedCount).toBe(1);

      const insertRes = await notificationsService.insertMany([
        {
          user_id: USER_ID,
          type: "REMINDER_NUDGE",
          title: "Reminder",
          description: "Please settle",
        },
      ]);
      expect(insertRes.insertedCount).toBe(1);
    });
  });

  describe("receiptsService", () => {
    it("creates signed URLs and validates magic bytes on upload", async () => {
      const signed = await receiptsService.getSignedUrl(`${USER_ID}/${GROUP_ID}/receipt.png`);
      expect(signed.signedUrl).toBe("https://storage.example/signed-receipt");
      expect(signed.expiresInSeconds).toBe(60);

      await expect(
        receiptsService.upload(
          USER_ID,
          { fileName: "bad.png", mimeType: "image/png", sizeBytes: 100 },
          new Uint8Array([0x00, 0x01, 0x02, 0x03]),
        ),
      ).rejects.toThrow(ValidationDomainError);

      const pngHeader = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
      ]);
      const okRes = await receiptsService.upload(
        USER_ID,
        { fileName: "receipt.png", mimeType: "image/png", sizeBytes: pngHeader.length },
        pngHeader,
      );
      expect(okRes.receiptUrl.startsWith("receipts://")).toBe(true);
    });
  });

  describe("userSettingsService, settlementHandlesService & accountService", () => {
    it("reads/upserts user settings, manages settlement handles, and builds account status", async () => {
      const settingRow: UserSetting = {
        user_id: USER_ID,
        auto_include_in_expenses: false,
        notification_prefs: {
          new_expense_added: true,
          settlement_recorded: true,
          cycle_close_reminder: true,
          monthly_summary_digest: true,
        },
        updated_at: TS,
      };

      const handleRow = {
        id: "h1",
        user_id: USER_ID,
        provider: "VENMO" as const,
        handle: "@alex",
        display_note: null,
        is_default: true,
        created_at: TS,
        updated_at: TS,
      };

      mockSession.supabase = createTableMock({
        user_settings: () => ({ data: settingRow, error: null }),
        settlement_handles: () => ({ data: [handleRow], error: null }),
      });

      const fetchedSetting = await userSettingsService.getByUserId(USER_ID);
      expect(fetchedSetting.auto_include_in_expenses).toBe(false);

      const upsertedSetting = await userSettingsService.upsert(USER_ID, {
        autoIncludeInExpenses: false,
      });
      expect(upsertedSetting.user_id).toBe(USER_ID);

      const handles = await settlementHandlesService.listByUser(USER_ID);
      expect(handles).toHaveLength(1);

      mockSession.supabase = createTableMock({
        settlement_handles: () => ({ data: handleRow, error: null }),
      });
      const updatedHandle = await settlementHandlesService.update("h1", USER_ID, {
        handle: "@alex-new",
      });
      expect(updatedHandle.id).toBe("h1");

      const deletedHandle = await settlementHandlesService.delete("h1", USER_ID);
      expect(deletedHandle.id).toBe("h1");

      const status = accountService.buildStatus({
        memberships: [makeMembership()],
        groups: [makeGroup()],
        groupBalances: [
          {
            group_id: GROUP_ID,
            user_id: USER_ID,
            currency: "USD",
            balance_cents: -1000,
            unsettled_expense_count: 1,
            updated_at: TS,
          },
        ],
      });
      expect(status.canDelete).toBe(false);
    });
  });

  describe("authService, searchService, fxService, realtimeService, shellService, securitySessionsService & transactionsService", () => {
    it("handles magic link, Google OAuth, PKCE callback, passkey proxy, and signout", async () => {
      mockSession.supabase = createTableMock(
        {},
        {
          auth: {
            signInWithOtp: vi.fn(async () => ({ error: null })),
            signInWithOAuth: vi.fn(async () => ({
              data: { url: "https://accounts.google.com/o/oauth2/auth" },
              error: null,
            })),
            exchangeCodeForSession: vi.fn(async () => ({
              data: {
                user: {
                  id: USER_ID,
                  email: "alex@example.com",
                  user_metadata: { full_name: "Alex" },
                },
              },
              error: null,
            })),
            signOut: vi.fn(async () => ({ error: null })),
          },
        },
      );

      await expect(
        authService.sendMagicLink({ email: "not-an-email" }, "https://ledgersplit.app"),
      ).rejects.toThrow(ValidationDomainError);

      const magicRes = await authService.sendMagicLink(
        { email: "alex@example.com", redirectTo: "/expenses" },
        "https://ledgersplit.app",
      );
      expect(magicRes.sent).toBe(true);

      const oauthRes = await authService.initiateGoogleOAuth(
        { redirectTo: "/dashboard" },
        "https://ledgersplit.app",
      );
      expect(oauthRes.url).toContain("accounts.google.com");

      const cbRes = await authService.handleCallback({
        code: "pkce-code",
        next: "/expenses",
        origin: "https://ledgersplit.app",
      });
      expect(cbRes.redirectUrl).toBe("https://ledgersplit.app/expenses");

      await expect(authService.handlePasskeyProxy()).rejects.toMatchObject({
        code: "DOMAIN_CONFLICT",
        details: { code: "PASSKEY_UNSUPPORTED" },
      });

      const signoutRes = await authService.signOut({ origin: "https://ledgersplit.app" });
      expect(signoutRes.redirectUrl).toBe("https://ledgersplit.app/login");
    });

    it("executes searchService, fxService, realtimeService, shellService, and securitySessionsService", async () => {
      const group = makeGroup();
      const filteredGroups = searchService.filterGroups([group], "Apt");
      expect(filteredGroups).toHaveLength(1);

      const fxSame = await fxService.getRate({ from: "USD", to: "USD" });
      expect(fxSame.rate).toBe(1);

      const rtRes = await realtimeService.pollEvents(
        USER_ID,
        { groupId: GROUP_ID, since: "2026-12-01T00:00:00.000Z" },
        { latestExpenseAt: "2026-12-05T12:00:00.000Z" },
      );
      expect(rtRes.hasChanges).toBe(true);

      const shellGroups = shellService.buildShellGroups([group], [makeMembership()]);
      expect(shellGroups).toHaveLength(1);
      expect(
        shellService.resolveDefaultSplitMethod(makeProfile(), null),
      ).toBe(SPLIT_METHOD.EQUAL);
      expect(
        shellService.resolveDefaultPaymentRail(makeProfile(), null),
      ).toBe(PAYMENT_RAIL.VENMO);

      const sessions = await securitySessionsService.listByUser(USER_ID, {});
      expect(Array.isArray(sessions.sessions)).toBe(true);
    });

    it("wraps Postgres RPC transactions atomically", async () => {
      mockSession.supabase = createTableMock(
        {},
        {
          rpc: vi.fn(async (fn: string) => {
            if (fn === "close_billing_cycle_atomic") {
              return {
                data: {
                  billing_cycle_id: "bc-1",
                  auto_settlements_created: 2,
                  locked_expense_count: 5,
                },
                error: null,
              };
            }
            if (fn === "create_group_with_admin") {
              return {
                data: { group_id: GROUP_ID, slug: "apt-4b" },
                error: null,
              };
            }
            if (fn === "set_default_settlement_handle") {
              return {
                data: { handle_id: "h1" },
                error: null,
              };
            }
            return { data: null, error: null };
          }),
        },
      );

      const closeRes = await transactionsService.closeBillingCycleAtomic({
        groupId: GROUP_ID,
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
      });
      expect(closeRes.billingCycleId).toBe("bc-1");
      expect(closeRes.autoSettlementsCreated).toBe(2);

      const groupRes = await transactionsService.createGroupWithAdmin({
        name: "Apt 4B",
        slug: "apt-4b",
        groupType: "RESIDENTIAL",
        category: "HOME",
        baseCurrency: "USD",
        splitMode: "EQUAL",
        billingCycleAnchorDay: 1,
      });
      expect(groupRes.groupId).toBe(GROUP_ID);

      const handleRes = await transactionsService.setDefaultSettlementHandle({
        handleId: "h1",
      });
      expect(handleRes.handleId).toBe("h1");
    });
  });
});
