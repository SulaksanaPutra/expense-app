import { OpenAPIHono } from "@hono/zod-openapi";
import { beforeEach, describe, expect, it, vi } from "vitest";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const HANDLE_ID = "44444444-4444-4444-8444-444444444444";
const NOTIF_ID = "55555555-5555-4555-8555-555555555555";
const NOW_ISO = "2026-12-08T00:00:00.000Z";

const mockGroup = {
  id: GROUP_ID,
  name: "Apartment 4B",
  slug: "apartment-4b-1234",
  group_type: "RESIDENTIAL" as const,
  category: "HOME" as const,
  status: "ACTIVE" as const,
  base_currency: "USD",
  default_split_mode: "EQUAL" as const,
  operational_budget_cents: null,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  auto_settle_on_reset: true,
  allow_any_member_add_expense: true,
  require_receipt_over_100: false,
  send_cycle_close_reminders: true,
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

const mockMembership = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: "ADMIN" as const,
  status: "ACTIVE" as const,
  share_percentage: 50,
  share_units: 1,
  joined_at: NOW_ISO,
};

const mockUser = {
  id: USER_ID,
  full_name: "Jordan Doe",
  email: "jordan@example.com",
  phone_number: "+14155550100",
  phone_verified: true,
  timezone: "America/Los_Angeles",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: 150000,
  auto_include_in_expenses: true,
  notification_prefs: {
    new_expense_added: true,
    settlement_recorded: true,
    cycle_close_reminder: true,
    monthly_summary_digest: true,
  },
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

vi.mock("@/services/session.service", () => ({
  getAuthenticatedUserId: vi.fn(async () => USER_ID),
  getAuthenticatedProfile: vi.fn(async () => mockUser),
  getAuthenticatedMemberships: vi.fn(async () => [mockMembership]),
  resolveRateLimitActorKey: vi.fn(async () => USER_ID),
  getRequestSupabaseClient: vi.fn(async () => null),
}));

vi.mock("@/services/groups.service", () => ({
  listGroups: vi.fn(async () => ({
    ok: true,
    data: { groups: [mockGroup], cycleSlug: "2026-12" },
  })),
  createGroup: vi.fn(async () => ({
    ok: true,
    data: { group: mockGroup },
  })),
  updateGroup: vi.fn(async () => ({
    ok: true,
    data: { group: mockGroup },
  })),
  updateGroupRatios: vi.fn(async () => ({
    ok: true,
    data: { group: mockGroup },
  })),
  archiveGroup: vi.fn(async () => ({
    ok: true,
    data: {
      groupId: GROUP_ID,
      status: "ARCHIVED" as const,
      tripAutoArchiveEnabled: true,
      tripAutoArchiveDays: 14,
      residentialLeasePromptEnabled: true,
      leasePromptSnoozedUntil: null,
      archivedAt: NOW_ISO,
    },
  })),
  restoreGroup: vi.fn(async () => ({
    ok: true,
    data: {
      groupId: GROUP_ID,
      status: "ACTIVE" as const,
      tripAutoArchiveEnabled: true,
      tripAutoArchiveDays: 14,
      residentialLeasePromptEnabled: true,
      leasePromptSnoozedUntil: null,
      archivedAt: null,
    },
  })),
  deleteGroup: vi.fn(async () => ({
    ok: true,
    data: { groupId: GROUP_ID },
  })),
}));

vi.mock("@/services/group-members.service", () => ({
  listGroupMembers: vi.fn(async () => ({
    ok: true,
    data: { members: [mockMembership] },
  })),
  createGroupGuest: vi.fn(async () => ({
    ok: true,
    data: {
      member: { ...mockMembership, user_id: OTHER_USER_ID, role: "MEMBER" as const },
      fullName: "Budi",
      isGuest: true,
    },
  })),
  claimGroupGuest: vi.fn(async () => ({
    ok: true,
    data: { groupId: GROUP_ID, guestUserId: OTHER_USER_ID },
  })),
  leaveGroup: vi.fn(async () => ({
    ok: true,
    data: {
      groupId: GROUP_ID,
      groupName: "Apartment 4B",
      groupStatus: "ACTIVE" as const,
      remainingActiveCount: 1,
    },
  })),
  removeGroupMember: vi.fn(async () => ({
    ok: true,
    data: {
      groupId: GROUP_ID,
      targetUserId: OTHER_USER_ID,
      transition: "REMOVED" as const,
      netBalanceCents: 0,
      groupStatus: "ACTIVE" as const,
      memberShares: [{ userId: USER_ID, status: "ACTIVE" as const, sharePercentage: 100 }],
    },
  })),
}));

vi.mock("@/services/group-invites.service", () => ({
  INVITE_TOKEN_TTL_MS: 14 * 24 * 60 * 60 * 1000,
  verifySignedInviteToken: vi.fn(() => ({
    ok: true,
    payload: { g: GROUP_ID, s: "apartment-4b-1234", v: 1, iat: Date.now() },
  })),
  sendGroupInvite: vi.fn(async () => ({
    ok: true,
    data: {
      invite: {
        id: "66666666-6666-4666-8666-666666666666",
        group_id: GROUP_ID,
        invited_email: "friend@example.com",
        invited_by: USER_ID,
        token: "tok.sig",
        status: "PENDING" as const,
        expires_at: NOW_ISO,
        created_at: NOW_ISO,
      },
      invitePath: "/join/apartment-4b-1234?token=tok.sig",
    },
  })),
  regenerateGroupInvite: vi.fn(async () => ({
    ok: true,
    data: {
      groupId: GROUP_ID,
      slug: "apartment-4b-1234",
      inviteToken: "new.sig",
      inviteTokenVersion: 2,
      invitePath: "/join/apartment-4b-1234?token=new.sig",
    },
  })),
  joinGroup: vi.fn(async () => ({
    ok: true,
    data: {
      groupId: GROUP_ID,
      slug: "apartment-4b-1234",
      status: "ACTIVE" as const,
      joinedSharePercentage: 50,
    },
  })),
}));

vi.mock("@/services/audit-logs.service", () => ({
  listGroupAuditLogs: vi.fn(async () => ({
    ok: true,
    data: {
      groupId: GROUP_ID,
      entries: [
        {
          id: "77777777-7777-4777-8777-777777777777",
          group_id: GROUP_ID,
          actor_id: USER_ID,
          event_type: "GROUP_CREATED" as const,
          summary: "Created group Apartment 4B",
          metadata: {},
          created_at: NOW_ISO,
        },
      ],
    },
  })),
  appendGroupAuditLog: vi.fn(async (params: { groupId: string; eventType: string; summary: string }) => ({
    ok: true,
    data: {
      id: "88888888-8888-4888-8888-888888888888",
      group_id: params.groupId,
      actor_id: USER_ID,
      event_type: params.eventType,
      summary: params.summary,
      metadata: {},
      created_at: NOW_ISO,
    },
  })),
}));

vi.mock("@/services/reminders.service", () => ({
  REMINDER_COOLDOWN_MS: 24 * 60 * 60 * 1000,
  computeReminderCooldownWindow: vi.fn((sentAt: string) => ({
    sentAt,
    nextAllowedAt: NOW_ISO,
    remainingMs: 3_600_000,
    remainingHours: 1,
  })),
  listReminders: vi.fn(async () => ({
    ok: true,
    data: { logs: [] },
  })),
  sendReminder: vi.fn(async () => ({
    ok: true,
    data: {
      reminderId: "99999999-9999-4999-8999-999999999999",
      channel: "PUSH" as const,
      deliveryMode: "push" as const,
      sentAt: NOW_ISO,
    },
  })),
  sendBatchReminders: vi.fn(async () => ({
    ok: true,
    data: { sent: [], rateLimited: [], failed: [] },
  })),
}));

vi.mock("@/services/settings.service", () => ({
  SETTINGS_REPORT_MAX_ROWS: 10_000,
  getSettings: vi.fn(async () => ({
    ok: true,
    data: { user: mockUser, groupCount: 1, handles: [] },
  })),
  updateSettings: vi.fn(async () => ({
    ok: true,
    data: { user: mockUser },
  })),
  listSettlementHandles: vi.fn(async () => ({
    ok: true,
    data: { handles: [] },
  })),
  createSettlementHandle: vi.fn(async () => ({
    ok: true,
    data: {
      handle: {
        id: HANDLE_ID,
        user_id: USER_ID,
        provider: "VENMO" as const,
        handle: "@jordan",
        display_note: null,
        is_default: true,
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
      },
      handles: [],
    },
  })),
  updateSettlementHandle: vi.fn(async () => ({
    ok: true,
    data: {
      handle: {
        id: HANDLE_ID,
        user_id: USER_ID,
        provider: "VENMO" as const,
        handle: "@jordan",
        display_note: null,
        is_default: true,
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
      },
      handles: [],
    },
  })),
  deleteSettlementHandle: vi.fn(async () => ({
    ok: true,
    data: { deletedHandleId: HANDLE_ID, handles: [] },
  })),
  getSecuritySessions: vi.fn(async () => ({
    ok: true,
    data: {
      sso: {
        googleConnected: true,
        email: "jordan@example.com",
        providerLabel: "Google Workspace SSO",
        statusLabel: "Active",
        twoFactorEnforced: true,
      },
      passkeys: [],
      sessions: [],
    },
  })),
  revokeSessions: vi.fn(async () => ({
    ok: true,
    data: {
      scope: "others" as const,
      signedOutLocal: false,
      sessions: [],
      message: "Signed out all other devices.",
    },
  })),
  listPasskeys: vi.fn(async () => ({
    ok: true,
    data: { passkeys: [], managedBy: "supabase_auth" as const },
  })),
  deletePasskey: vi.fn(async () => ({
    ok: true,
    data: {
      removedPasskeyId: "pk-1",
      passkeys: [],
      managedBy: "supabase_auth" as const,
    },
  })),
  getSettingsReport: vi.fn(async () => ({
    ok: true,
    data: { expenses: [], totalCount: 0, truncated: false },
  })),
}));

vi.mock("@/services/notifications.service", () => ({
  listNotifications: vi.fn(async () => ({
    ok: true,
    data: {
      notifications: [
        {
          id: NOTIF_ID,
          user_id: USER_ID,
          group_id: GROUP_ID,
          actor_id: OTHER_USER_ID,
          expense_id: null,
          revision_id: null,
          type: "NEW_EXPENSE" as const,
          title: "New expense",
          description: "Groceries added",
          delta_cents: 1200,
          currency: "USD",
          href: "/expenses",
          is_read: false,
          created_at: NOW_ISO,
        },
      ],
      unreadCount: 1,
    },
  })),
  markNotificationsRead: vi.fn(async () => ({
    ok: true,
    data: { updatedCount: 1 },
  })),
  insertNotifications: vi.fn(async () => ({
    ok: true,
    data: { insertedCount: 1 },
  })),
}));

vi.mock("@/services/receipts.service", () => ({
  getReceiptSignedUrl: vi.fn(async () => ({
    ok: true,
    data: {
      signedUrl: "https://storage.example.com/signed",
      storagePath: `${USER_ID}/${GROUP_ID}/receipt.png`,
      expiresInSeconds: 60,
    },
  })),
  uploadReceipt: vi.fn(async () => ({
    ok: true,
    data: {
      receiptUrl: `receipts://${USER_ID}/${GROUP_ID}/receipt.png`,
      storagePath: `${USER_ID}/${GROUP_ID}/receipt.png`,
      sizeBytes: 128,
    },
  })),
}));

vi.mock("@/services/account.service", () => ({
  getAccountStatus: vi.fn(async () => ({
    ok: true,
    data: { canDelete: true, balances: [] },
  })),
  deleteAccount: vi.fn(async () => ({
    ok: true,
    data: { deletedUserId: USER_ID },
  })),
}));

vi.mock("@/services/auth.service", () => ({
  sendMagicLink: vi.fn(async () => ({ ok: true, data: { sent: true } })),
  initiateGoogleOAuth: vi.fn(async () => ({
    ok: true,
    data: { url: "https://accounts.google.com/o/oauth2/auth" },
  })),
  handleAuthCallback: vi.fn(async () => ({
    ok: true,
    data: { redirectUrl: "http://localhost:3000/dashboard" },
  })),
  signOutUser: vi.fn(async () => ({
    ok: true,
    data: {
      redirectUrl: "http://localhost:3000/login",
      clearSupabaseCookies: false,
    },
  })),
  handlePasskeyProxy: vi.fn(async () => ({
    ok: false,
    status: 501,
    code: "PASSKEY_UNSUPPORTED",
    error: "Passkey sign-in is not enabled on this server yet.",
  })),
}));

vi.mock("@/services/search.service", () => ({
  searchWorkspace: vi.fn(async () => ({
    ok: true,
    data: { groups: [], expenses: [] },
  })),
}));

vi.mock("@/services/fx.service", () => ({
  getFxRate: vi.fn(async () => ({
    ok: true,
    data: {
      from: "USD",
      to: "EUR",
      rate: 0.92,
      source: "API" as const,
      isFallback: false,
    },
  })),
}));

vi.mock("@/services/realtime.service", () => ({
  pollRealtimeEvents: vi.fn(async () => ({
    ok: true,
    data: {
      cursor: NOW_ISO,
      notifications: [],
      unreadCount: 0,
      ledgerUpdatedAt: NOW_ISO,
      hasChanges: false,
      serverTime: NOW_ISO,
    },
  })),
}));

vi.mock("@/services/cron.service", () => ({
  runCycleResetCron: vi.fn(async () => ({
    ok: true,
    data: {
      runDate: "2026-12-08",
      evaluatedGroups: 1,
      remindersSent: 0,
      reminderGroupsNotified: 0,
      reminderGroupsSkippedAlreadySent: 0,
      reminderGroupsSkippedDisabled: 0,
      cyclesClosed: 0,
      cyclesAlreadyClosed: 0,
      manualGroupsLeftOpen: 0,
      lockedExpenses: 0,
      autoSettlementsCreated: 0,
      autoSettledTotalCents: 0,
      outcomes: [],
    },
  })),
}));

vi.mock("@/services/shell.service", () => ({
  loadShellContext: vi.fn(async () => ({
    ok: true,
    data: {
      user: mockUser,
      groups: [mockGroup],
      memberships: [mockMembership],
      notifications: [],
    },
  })),
}));

vi.mock("@/services/expenses.service", () => ({
  listExpenses: vi.fn(async () => ({
    ok: true,
    data: { expenses: [], totalCount: 0 },
  })),
}));

vi.mock("@/services/settlements.service", () => ({
  listSettlements: vi.fn(async () => ({
    ok: true,
    data: { settlements: [], totalCount: 0 },
  })),
}));

vi.mock("@/services/billing-cycles.service", () => ({
  listBillingCycles: vi.fn(async () => ({
    ok: true,
    data: { billingCycles: [] },
  })),
}));

import { listGroupsController } from "@/controllers/groups.controller";
import { getShellContextController } from "@/controllers/shell.controller";
import { accountRoutes } from "@/routes/account.routes";
import { auditLogsRoutes } from "@/routes/audit-logs.routes";
import { authRoutes } from "@/routes/auth.routes";
import { cronRoutes } from "@/routes/cron.routes";
import { fxRoutes } from "@/routes/fx.routes";
import { groupInvitesRoutes } from "@/routes/group-invites.routes";
import { groupMembersRoutes } from "@/routes/group-members.routes";
import { groupsRoutes } from "@/routes/groups.routes";
import {
  formatApiErrorResponse,
  zodValidationDefaultHook,
} from "@/routes/middleware";
import { notificationsRoutes } from "@/routes/notifications.routes";
import { realtimeRoutes } from "@/routes/realtime.routes";
import { receiptsRoutes } from "@/routes/receipts.routes";
import { remindersRoutes } from "@/routes/reminders.routes";
import { searchRoutes } from "@/routes/search.routes";
import { settingsRoutes } from "@/routes/settings.routes";

function buildTestApp(): OpenAPIHono {
  const testApp = new OpenAPIHono({
    defaultHook: zodValidationDefaultHook,
  }).basePath("/api");
  testApp.onError((err, c) => formatApiErrorResponse(c, err));
  testApp.route("/", groupsRoutes);
  testApp.route("/", groupMembersRoutes);
  testApp.route("/", groupInvitesRoutes);
  testApp.route("/", auditLogsRoutes);
  testApp.route("/", remindersRoutes);
  testApp.route("/", settingsRoutes);
  testApp.route("/", notificationsRoutes);
  testApp.route("/", receiptsRoutes);
  testApp.route("/", accountRoutes);
  testApp.route("/", authRoutes);
  testApp.route("/", searchRoutes);
  testApp.route("/", fxRoutes);
  testApp.route("/", realtimeRoutes);
  testApp.route("/", cronRoutes);
  return testApp;
}

describe("Wave 3 Groups & Platform Hono Routes and Controller Parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serves /api/groups and matches listGroupsController SSR parity", async () => {
    const app = buildTestApp();
    const res = await app.request("/api/groups?cycleSlug=2026-12&includeArchived=true");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[]; meta: { cycleSlug: string } };
    expect(body.data).toHaveLength(1);
    expect(body.meta.cycleSlug).toBe("2026-12");

    const ssrRes = await listGroupsController({
      cycleSlug: "2026-12",
      includeArchived: true,
    });
    expect(ssrRes.ok).toBe(true);
    if (ssrRes.ok) {
      expect(ssrRes.data.data).toHaveLength(1);
      expect(ssrRes.data.meta?.cycleSlug).toBe("2026-12");
    }
  });

  it("handles group lifecycle routes (POST, PATCH, archive, restore, leave, ratios, DELETE)", async () => {
    const app = buildTestApp();

    const createRes = await app.request("/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Apartment 4B",
        category: "HOME",
        baseCurrency: "USD",
        defaultSplitMode: "EQUAL",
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

    const leaveRes = await app.request(`/api/groups/${GROUP_ID}/leave`, {
      method: "POST",
    });
    expect(leaveRes.status).toBe(200);

    const ratiosRes = await app.request(`/api/groups/${GROUP_ID}/ratios`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        defaultSplitMode: "EQUAL",
        allocations: [{ userId: USER_ID, sharePercentage: 100 }],
      }),
    });
    expect(ratiosRes.status).toBe(200);

    const deleteRes = await app.request(`/api/groups/${GROUP_ID}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
  });

  it("handles flattened group-members, group-invites, audit-logs, and reminders routes", async () => {
    const app = buildTestApp();

    const guestRes = await app.request("/api/group-members/guests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GROUP_ID, name: "Budi" }),
    });
    expect(guestRes.status).toBe(201);

    const claimRes = await app.request("/api/group-members/guests/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GROUP_ID, guestUserId: OTHER_USER_ID }),
    });
    expect(claimRes.status).toBe(200);

    const removeRes = await app.request(
      `/api/group-members/${OTHER_USER_ID}?groupId=${GROUP_ID}`,
      { method: "DELETE" },
    );
    expect(removeRes.status).toBe(200);

    const inviteRes = await app.request("/api/group-invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GROUP_ID, email: "friend@example.com" }),
    });
    expect(inviteRes.status).toBe(201);

    const regenRes = await app.request("/api/group-invites/regenerate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GROUP_ID }),
    });
    expect(regenRes.status).toBe(200);

    const joinRes = await app.request("/api/group-invites/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "apartment-4b-1234", token: "tok.sig" }),
    });
    expect(joinRes.status).toBe(200);

    const auditRes = await app.request(`/api/audit-logs?groupId=${GROUP_ID}`);
    expect(auditRes.status).toBe(200);

    const remListRes = await app.request(`/api/reminders?groupId=${GROUP_ID}`);
    expect(remListRes.status).toBe(200);

    const remPostRes = await app.request("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GROUP_ID,
        debtorId: OTHER_USER_ID,
        amountCents: 2500,
      }),
    });
    expect(remPostRes.status).toBe(200);
  });

  it("handles settings, report, handles, sessions, passkeys, and platform routes", async () => {
    const app = buildTestApp();

    const getSettingsRes = await app.request("/api/settings");
    expect(getSettingsRes.status).toBe(200);

    const reportRes = await app.request("/api/settings/report");
    expect(reportRes.status).toBe(200);

    const createHandleRes = await app.request("/api/settings/settlement-handles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "VENMO", handle: "@jordan", isDefault: true }),
    });
    expect(createHandleRes.status).toBe(201);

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

    const cronRes = await app.request("/api/cron/cycle-reset", { method: "POST" });
    expect(cronRes.status).toBe(200);

    const accountRes = await app.request("/api/account", { method: "DELETE" });
    expect(accountRes.status).toBe(200);

    const magicRes = await app.request("/api/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "jordan@example.com" }),
    });
    expect(magicRes.status).toBe(200);

    const shellRes = await getShellContextController();
    expect(shellRes.ok).toBe(true);
    if (shellRes.ok) {
      expect(shellRes.data.data.groups).toHaveLength(1);
    }
  });
});
