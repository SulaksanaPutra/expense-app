import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";
import { deleteAccount, getAccountStatus } from "@/services/account.service";
import {
  appendGroupAuditLog,
  listGroupAuditLogs,
} from "@/services/audit-logs.service";
import {
  handleAuthCallback,
  handlePasskeyProxy,
  initiateGoogleOAuth,
  sendMagicLink,
  signOutUser,
} from "@/services/auth.service";
import { runCycleResetCron } from "@/services/cron.service";
import { getDashboardSummary } from "@/services/dashboard.service";
import { clearFxCacheForTests, getFxRate } from "@/services/fx.service";
import {
  getUnreadNotificationCount,
  insertNotifications,
  listNotifications,
  markNotificationsRead,
} from "@/services/notifications.service";
import { pollRealtimeEvents } from "@/services/realtime.service";
import {
  getReceiptSignedUrl,
  uploadReceipt,
} from "@/services/receipts.service";
import {
  listReminders,
  sendBatchReminders,
  sendReminder,
} from "@/services/reminders.service";
import { searchWorkspace } from "@/services/search.service";
import {
  createSettlementHandle,
  deleteSettlementHandle,
  getSettings,
  getSettingsReport,
  updateSettings,
  updateSettlementHandle,
} from "@/services/settings.service";
import { loadShellContext } from "@/services/shell.service";
import {
  closeBillingCycleAtomic,
  createGroupAtomic,
  setDefaultSettlementHandleAtomic,
} from "@/services/transactions.service";
import type { GroupMember, User } from "@/types";

const mockSession = vi.hoisted(() => ({
  supabase: null as unknown,
  userId: null as string | null,
  profile: null as User | null,
  memberships: [] as GroupMember[],
  hasEnv: true,
  hasAdminEnv: false,
  adminClient: null as unknown,
}));

vi.mock("@/services/session.service", () => ({
  getRequestSupabaseClient: vi.fn(async () => mockSession.supabase),
  getAuthenticatedUserId: vi.fn(async () => mockSession.userId),
  getAuthenticatedProfile: vi.fn(async () => mockSession.profile),
  getAuthenticatedMemberships: vi.fn(async () => mockSession.memberships),
  resolveRateLimitActorKey: vi.fn(
    async () => mockSession.userId ?? "anonymous",
  ),
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: vi.fn(() => mockSession.hasEnv),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: vi.fn(() => mockSession.hasAdminEnv),
  createAdminClient: vi.fn(() => mockSession.adminClient),
}));

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";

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
    auto_include_in_expenses: true,
    notification_prefs: {
      new_expense_added: true,
      settlement_recorded: true,
      cycle_close_reminder: true,
      monthly_summary_digest: false,
    },
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeMembership(overrides: Partial<GroupMember> = {}): GroupMember {
  return {
    group_id: GROUP_ID,
    user_id: USER_ID,
    role: "ADMIN",
    status: "ACTIVE",
    share_percentage: 50,
    share_units: 1,
    joined_at: "2026-01-01T00:00:00.000Z",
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
  upsert(): Promise<QueryResult> {
    return Promise.resolve(this.result);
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
  or(): this {
    return this;
  }
  order(): this {
    return this;
  }
  limit(): this {
    return this;
  }
  maybeSingle(): Promise<QueryResult> {
    return Promise.resolve(this.result);
  }
  single(): Promise<QueryResult> {
    return Promise.resolve(this.result);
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
): unknown {
  return {
    from: vi.fn((table: string) => {
      const handler = tableHandlers[table];
      return new MockQueryBuilder(handler ? handler() : { data: [], error: null });
    }),
    auth: overrides.auth ?? {
      getUser: vi.fn(async () => ({
        data: { user: mockSession.userId ? { id: mockSession.userId, email: "alex@example.com", app_metadata: {}, identities: [] } : null },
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
    rpc: overrides.rpc ?? vi.fn(async () => ({ data: null, error: null })),
  };
}

describe("Wave 2 Platform & Support Services (#184 & #185)", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    clearFxCacheForTests();
    mockSession.hasEnv = true;
    mockSession.hasAdminEnv = false;
    mockSession.adminClient = null;
    mockSession.userId = USER_ID;
    mockSession.profile = makeProfile();
    mockSession.memberships = [makeMembership()];
    mockSession.supabase = createTableMock({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("401 Authentication Isolation", () => {
    it("returns 401 UNAUTHORIZED across protected services when unauthenticated", async () => {
      mockSession.userId = null;
      mockSession.profile = null;
      mockSession.memberships = [];

      const results = await Promise.all([
        listGroupAuditLogs({ groupId: GROUP_ID }),
        listReminders(),
        sendReminder({ groupId: GROUP_ID, debtorId: OTHER_USER_ID }),
        listNotifications(),
        getReceiptSignedUrl({ path: `${USER_ID}/${GROUP_ID}/r.png` }),
        getSettings(),
        getAccountStatus(),
        searchWorkspace({ q: "rent" }),
        getFxRate({ from: "USD", to: "EUR" }),
        pollRealtimeEvents(),
        getDashboardSummary(),
        closeBillingCycleAtomic({
          groupId: GROUP_ID,
          periodStart: "2026-11-01",
          periodEnd: "2026-11-30",
        }),
      ]);

      for (const res of results) {
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.status).toBe(401);
          expect(res.code).toBe("UNAUTHORIZED");
        }
      }
    });
  });

  describe("#184 Audit Logs Service", () => {
    it("returns 403 FORBIDDEN for non-members", async () => {
      mockSession.memberships = [];
      const res = await listGroupAuditLogs({ groupId: GROUP_ID });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(403);
        expect(res.code).toBe("FORBIDDEN");
      }
    });

    it("lists and filters audit logs and supports single-table append", async () => {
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
            {
              id: "a2",
              group_id: GROUP_ID,
              actor_id: USER_ID,
              event_type: "BILLING_CYCLE_CLOSED",
              summary: "Closed November cycle",
              metadata: {},
              created_at: "2026-12-01T09:00:00.000Z",
            },
          ],
          error: null,
        }),
      });

      const allRes = await listGroupAuditLogs({ groupId: GROUP_ID });
      expect(allRes.ok).toBe(true);
      if (allRes.ok) {
        expect(allRes.data.entries).toHaveLength(2);
      }

      const rulesRes = await listGroupAuditLogs({
        groupId: GROUP_ID,
        filter: "RULES",
        searchQuery: "ratios",
      });
      expect(rulesRes.ok).toBe(true);
      if (rulesRes.ok) {
        expect(rulesRes.data.entries).toHaveLength(1);
        expect(rulesRes.data.entries[0]?.id).toBe("a1");
      }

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

      const appendRes = await appendGroupAuditLog({
        groupId: GROUP_ID,
        eventType: "GROUP_ARCHIVED",
        summary: "Archived group",
      });
      expect(appendRes.ok).toBe(true);
      if (appendRes.ok) {
        expect(appendRes.data.event_type).toBe("GROUP_ARCHIVED");
      }
    });
  });

  describe("#184 Reminders Service (24h Cooldown & 429)", () => {
    it("enforces 24-hour cooldown per (creditor, debtor, group) with 429", async () => {
      const nowMs = Date.parse("2026-12-08T12:00:00.000Z");
      const recentSentAt = new Date(nowMs - 2 * 60 * 60 * 1000).toISOString();

      mockSession.supabase = createTableMock({
        groups: () => ({
          data: {
            id: GROUP_ID,
            name: "Apt 4B",
            status: "ACTIVE",
            base_currency: "USD",
          },
          error: null,
        }),
        group_members: () => ({
          data: [
            { user_id: USER_ID, role: "ADMIN", status: "ACTIVE" },
            { user_id: OTHER_USER_ID, role: "MEMBER", status: "ACTIVE" },
          ],
          error: null,
        }),
        reminder_logs: () => ({
          data: [
            {
              id: "rem-1",
              creditor_id: USER_ID,
              debtor_id: OTHER_USER_ID,
              group_id: GROUP_ID,
              channel: "PUSH",
              sent_at: recentSentAt,
            },
          ],
          error: null,
        }),
      });

      const res = await sendReminder(
        { groupId: GROUP_ID, debtorId: OTHER_USER_ID },
        { nowMs },
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(429);
        expect(res.code).toBe("REMINDER_COOLDOWN");
      }
    });

    it("sends reminder via sandbox SMS when opted-in and verified, and supports list/batch", async () => {
      const nowMs = Date.parse("2026-12-08T12:00:00.000Z");
      let logCall = 0;

      mockSession.supabase = {
        from: vi.fn((table: string) => {
          if (table === "groups") {
            return new MockQueryBuilder({
              data: {
                id: GROUP_ID,
                name: "Apt 4B",
                status: "ACTIVE",
                base_currency: "USD",
              },
              error: null,
            });
          }
          if (table === "group_members") {
            return new MockQueryBuilder({
              data: [
                { user_id: USER_ID, role: "ADMIN", status: "ACTIVE" },
                { user_id: OTHER_USER_ID, role: "MEMBER", status: "ACTIVE" },
              ],
              error: null,
            });
          }
          if (table === "users") {
            return new MockQueryBuilder({
              data: [
                {
                  id: USER_ID,
                  full_name: "Alex",
                  email: "alex@example.com",
                  phone_number: null,
                  phone_verified: false,
                  notification_prefs: {},
                },
                {
                  id: OTHER_USER_ID,
                  full_name: "Sam",
                  email: "sam@example.com",
                  phone_number: "+14155550199",
                  phone_verified: true,
                  notification_prefs: { sms_nudges_opt_in: true },
                },
              ],
              error: null,
            });
          }
          if (table === "reminder_logs") {
            logCall += 1;
            if (logCall === 1) {
              return new MockQueryBuilder({ data: [], error: null });
            }
            return new MockQueryBuilder({
              data: {
                id: "rem-new",
                creditor_id: USER_ID,
                debtor_id: OTHER_USER_ID,
                group_id: GROUP_ID,
                channel: "SMS",
                sent_at: new Date(nowMs).toISOString(),
              },
              error: null,
            });
          }
          return new MockQueryBuilder({ data: [], error: null });
        }),
      };

      const res = await sendBatchReminders(
        {
          targets: [
            { groupId: GROUP_ID, debtorId: OTHER_USER_ID, amountCents: 4500 },
          ],
        },
        { nowMs },
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.sent).toHaveLength(1);
        expect(res.data.sent[0]?.channel).toBe("SMS");
        expect(res.data.sent[0]?.deliveryMode).toBe("sandbox_sms");
      }

      mockSession.supabase = createTableMock({
        reminder_logs: () => ({
          data: [
            {
              id: "rem-new",
              creditor_id: USER_ID,
              debtor_id: OTHER_USER_ID,
              group_id: GROUP_ID,
              channel: "SMS",
              sent_at: new Date(nowMs).toISOString(),
            },
          ],
          error: null,
        }),
      });
      const listRes = await listReminders({ groupId: GROUP_ID }, { nowMs });
      expect(listRes.ok).toBe(true);
      if (listRes.ok) {
        expect(listRes.data.logs).toHaveLength(1);
      }
    });

    it("rejects non-active members with 403", async () => {
      mockSession.memberships = [makeMembership({ status: "FORMER_MEMBER" })];
      const listRes = await listReminders({ groupId: GROUP_ID });
      expect(listRes.ok).toBe(false);
      if (!listRes.ok) {
        expect(listRes.status).toBe(403);
      }
    });
  });

  describe("#184 Notifications Service", () => {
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

      const listRes = await listNotifications({ limit: 10 });
      expect(listRes.ok).toBe(true);
      if (listRes.ok) {
        expect(listRes.data.notifications).toHaveLength(1);
        expect(listRes.data.unreadCount).toBe(1);
      }

      const countRes = await getUnreadNotificationCount();
      expect(countRes.ok).toBe(true);
      if (countRes.ok) {
        expect(countRes.data.unreadCount).toBe(1);
      }

      const markRes = await markNotificationsRead({ ids: ["n1"] });
      expect(markRes.ok).toBe(true);
      if (markRes.ok) {
        expect(markRes.data.updatedCount).toBe(1);
      }

      const insertRes = await insertNotifications([
        {
          user_id: USER_ID,
          type: "REMINDER_NUDGE",
          title: "Reminder",
          description: "Please settle",
        },
      ]);
      expect(insertRes.ok).toBe(true);
      if (insertRes.ok) {
        expect(insertRes.data.insertedCount).toBe(1);
      }
    });
  });

  describe("#184 Receipts Service (Storage Auth & Signed URL)", () => {
    it("rejects unauthorized receipt access with 403 and allows owner/member", async () => {
      mockSession.supabase = createTableMock({
        group_members: () => ({ data: null, error: null }),
      });

      const forbiddenRes = await getReceiptSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/receipt.png`,
      });
      expect(forbiddenRes.ok).toBe(false);
      if (!forbiddenRes.ok) {
        expect(forbiddenRes.status).toBe(403);
      }

      const ownerRes = await getReceiptSignedUrl({
        path: `${USER_ID}/${GROUP_ID}/receipt.png`,
      });
      expect(ownerRes.ok).toBe(true);
      if (ownerRes.ok) {
        expect(ownerRes.data.signedUrl).toBe(
          "https://storage.example/signed-receipt",
        );
        expect(ownerRes.data.expiresInSeconds).toBe(60);
      }
    });

    it("validates magic bytes and uploads valid PNG receipt", async () => {
      const badRes = await uploadReceipt(
        {
          fileName: "bad.png",
          mimeType: "image/png",
          sizeBytes: 100,
        },
        new Uint8Array([0x00, 0x01, 0x02, 0x03]),
      );
      expect(badRes.ok).toBe(false);
      if (!badRes.ok) {
        expect(badRes.status).toBe(400);
        expect(badRes.code).toBe("INVALID_RECEIPT_MAGIC_BYTES");
      }

      const pngHeader = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
      ]);
      const okRes = await uploadReceipt(
        {
          fileName: "receipt.png",
          mimeType: "image/png",
          sizeBytes: pngHeader.length,
        },
        pngHeader,
      );
      expect(okRes.ok).toBe(true);
      if (okRes.ok) {
        expect(okRes.data.receiptUrl.startsWith("receipts://")).toBe(true);
      }
    });
  });

  describe("#185 Settings & Account Services", () => {
    it("loads and updates settings, manages handles, and returns raw report data", async () => {
      const handleRow = {
        id: "h1",
        user_id: USER_ID,
        provider: "VENMO" as const,
        handle: "@alex",
        display_note: null,
        is_default: true,
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
      };

      mockSession.supabase = createTableMock({
        group_members: () => ({
          data: [{ group_id: GROUP_ID }],
          error: null,
        }),
        settlement_handles: () => ({
          data: [handleRow],
          error: null,
        }),
        users: () => ({
          data: makeProfile({ full_name: "Alex Updated" }),
          error: null,
        }),
        expenses: () => ({
          data: [{ id: "e1", group_id: GROUP_ID }],
          count: 1,
          error: null,
        }),
      });

      const getRes = await getSettings();
      expect(getRes.ok).toBe(true);
      if (getRes.ok) {
        expect(getRes.data.groupCount).toBe(1);
        expect(getRes.data.handles).toHaveLength(1);
      }

      const updateRes = await updateSettings({
        fullName: "Alex Updated",
        displayCurrency: "EUR",
      });
      expect(updateRes.ok).toBe(true);
      if (updateRes.ok) {
        expect(updateRes.data.user.full_name).toBe("Alex Updated");
      }

      let handleCallCount = 0;
      mockSession.supabase = createTableMock({
        settlement_handles: () => {
          handleCallCount += 1;
          return {
            data:
              handleCallCount === 4 || handleCallCount === 7
                ? [handleRow]
                : handleRow,
            error: null,
          };
        },
      });
      const updateHandleRes = await updateSettlementHandle({
        handleId: "h1",
        handle: "@alex-new",
      });
      expect(updateHandleRes.ok).toBe(true);
      if (updateHandleRes.ok) {
        expect(updateHandleRes.data.handles).toHaveLength(1);
      }

      const deleteHandleRes = await deleteSettlementHandle({ handleId: "h1" });
      expect(deleteHandleRes.ok).toBe(true);

      const invalidHandleRes = await createSettlementHandle({
        provider: "VENMO",
        handle: "   ",
        isDefault: true,
      });
      expect(invalidHandleRes.ok).toBe(false);
      if (!invalidHandleRes.ok) {
        expect(invalidHandleRes.status).toBe(400);
        expect(invalidHandleRes.code).toBe("INVALID_HANDLE");
      }

      mockSession.supabase = createTableMock({
        group_members: () => ({
          data: [{ group_id: GROUP_ID }],
          error: null,
        }),
        expenses: () => ({
          data: [{ id: "e1", group_id: GROUP_ID }],
          count: 1,
          error: null,
        }),
      });
      const reportRes = await getSettingsReport({ groupId: GROUP_ID });
      expect(reportRes.ok).toBe(true);
      if (reportRes.ok) {
        expect(reportRes.data.expenses).toHaveLength(1);
        expect(reportRes.data.truncated).toBe(false);
        expect(reportRes.data.totalCount).toBe(1);
      }
    });

    it("blocks account deletion with 409 when unsettled balances exist", async () => {
      mockSession.supabase = createTableMock({
        group_members: () => ({
          data: [{ group_id: GROUP_ID, role: "ADMIN", status: "ACTIVE" }],
          error: null,
        }),
        groups: () => ({
          data: [{ id: GROUP_ID, name: "Apt 4B", status: "ACTIVE", base_currency: "USD" }],
          error: null,
        }),
        expenses: () => ({
          data: [
            {
              group_id: GROUP_ID,
              paid_by: USER_ID,
              amount_cents: 2000,
              split_breakdown: [
                { user_id: USER_ID, share_cents: 1000 },
                { user_id: OTHER_USER_ID, share_cents: 1000 },
              ],
              deleted_at: null,
            },
          ],
          error: null,
        }),
        settlements: () => ({ data: [], error: null }),
      });

      const statusRes = await getAccountStatus();
      expect(statusRes.ok).toBe(true);
      if (statusRes.ok) {
        expect(statusRes.data.canDelete).toBe(false);
      }

      const delRes = await deleteAccount();
      expect(delRes.ok).toBe(false);
      if (!delRes.ok) {
        expect(delRes.status).toBe(409);
        expect(delRes.code).toBe("UNSETTLED_BALANCES");
      }
    });
  });

  describe("#185 Auth, Search, FX, Realtime, Cron, Shell, Dashboard & Transactions", () => {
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

      const badEmail = await sendMagicLink(
        { email: "not-an-email" },
        "https://ledgersplit.app",
      );
      expect(badEmail.ok).toBe(false);

      const magicRes = await sendMagicLink(
        { email: "alex@example.com", redirectTo: "/expenses" },
        "https://ledgersplit.app",
      );
      expect(magicRes.ok).toBe(true);

      const oauthRes = await initiateGoogleOAuth(
        { redirectTo: "/dashboard" },
        "https://ledgersplit.app",
      );
      expect(oauthRes.ok).toBe(true);

      const cbRes = await handleAuthCallback({
        code: "pkce-code",
        next: "/expenses",
        origin: "https://ledgersplit.app",
      });
      expect(cbRes.ok).toBe(true);
      if (cbRes.ok) {
        expect(cbRes.data.redirectUrl).toBe("https://ledgersplit.app/expenses");
      }

      const passkeyRes = await handlePasskeyProxy();
      expect(passkeyRes.ok).toBe(false);
      if (!passkeyRes.ok) {
        expect(passkeyRes.status).toBe(501);
      }

      const signoutRes = await signOutUser({ origin: "https://ledgersplit.app" });
      expect(signoutRes.ok).toBe(true);
      if (signoutRes.ok) {
        expect(signoutRes.data.redirectUrl).toBe("https://ledgersplit.app/login");
      }
    });

    it("executes scoped search, FX lookup, realtime poll, shell context, and dashboard summary", async () => {
      mockSession.supabase = createTableMock({
        groups: () => ({
          data: [
            {
              id: GROUP_ID,
              name: "Apt 4B",
              slug: "apt-4b",
              base_currency: "USD",
              status: "ACTIVE",
              billing_cycle_anchor_day: 1,
            },
          ],
          error: null,
        }),
        expenses: () => ({
          data: [
            {
              id: "e1",
              group_id: GROUP_ID,
              description: "Groceries",
              category: "Food",
              amount_cents: 4200,
              currency: "USD",
              expense_date: "2026-12-05",
              created_at: "2026-12-05T12:00:00.000Z",
            },
          ],
          count: 1,
          error: null,
        }),
        notifications: () => ({
          data: [],
          error: null,
        }),
        settlements: () => ({
          data: [],
          error: null,
        }),
      });

      const searchRes = await searchWorkspace({ q: "Apt" });
      expect(searchRes.ok).toBe(true);
      if (searchRes.ok) {
        expect(searchRes.data.groups).toHaveLength(1);
        expect(searchRes.data.expenses).toHaveLength(1);
      }

      const fxSame = await getFxRate({ from: "USD", to: "USD" });
      expect(fxSame.ok).toBe(true);
      if (fxSame.ok) {
        expect(fxSame.data.rate).toBe(1);
      }

      const rtRes = await pollRealtimeEvents({
        groupId: GROUP_ID,
        since: "2026-12-01T00:00:00.000Z",
      });
      expect(rtRes.ok).toBe(true);
      if (rtRes.ok) {
        expect(rtRes.data.hasChanges).toBe(true);
      }

      const shellRes = await loadShellContext();
      expect(shellRes.ok).toBe(true);
      if (shellRes.ok) {
        expect(shellRes.data.user?.id).toBe(USER_ID);
        expect(shellRes.data.groups).toHaveLength(1);
      }

      const dashRes = await getDashboardSummary({ groupId: GROUP_ID });
      expect(dashRes.ok).toBe(true);
      if (dashRes.ok) {
        expect(dashRes.data.totalExpenseCount).toBe(1);
      }
    });

    it("validates cron bearer secret and runs admin cycle reset", async () => {
      process.env.CRON_SECRET = "super-secret";
      const badCron = await runCycleResetCron({
        bearerToken: "wrong-secret",
        runDate: "2026-12-01",
      });
      expect(badCron.ok).toBe(false);
      if (!badCron.ok) {
        expect(badCron.status).toBe(401);
      }

      mockSession.hasAdminEnv = true;
      mockSession.adminClient = createTableMock({
        groups: () => ({ data: [], error: null }),
      });

      const okCron = await runCycleResetCron({
        bearerToken: "super-secret",
        runDate: "2026-12-01",
      });
      expect(okCron.ok).toBe(true);
      if (okCron.ok) {
        expect(okCron.data.evaluatedGroups).toBe(0);
      }
      delete process.env.CRON_SECRET;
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

      const closeRes = await closeBillingCycleAtomic({
        groupId: GROUP_ID,
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
      });
      expect(closeRes.ok).toBe(true);
      if (closeRes.ok) {
        expect(closeRes.data.billingCycleId).toBe("bc-1");
        expect(closeRes.data.autoSettlementsCreated).toBe(2);
      }

      const groupRes = await createGroupAtomic({
        name: "Apt 4B",
        slug: "apt-4b",
        groupType: "RESIDENTIAL",
        category: "HOME",
        baseCurrency: "USD",
        defaultSplitMode: "EQUAL",
        billingCycleAnchorDay: 1,
      });
      expect(groupRes.ok).toBe(true);
      if (groupRes.ok) {
        expect(groupRes.data.groupId).toBe(GROUP_ID);
      }

      const handleRes = await setDefaultSettlementHandleAtomic({
        handleId: "h1",
      });
      expect(handleRes.ok).toBe(true);
      if (handleRes.ok) {
        expect(handleRes.data.handleId).toBe("h1");
      }
    });
  });
});
