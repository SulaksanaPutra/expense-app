import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import {
  GROUP_CATEGORY,
  GROUP_INVITE_STATUS,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type User,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const HANDLE_ID = "44444444-4444-4444-8444-444444444444";
const NOTIF_ID = "55555555-5555-4555-8555-555555555555";
const INVITE_ID = "66666666-6666-4666-8666-666666666666";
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
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

vi.mock("@/services/session.service", () => ({
  sessionService: {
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

vi.mock("@/services/users.service", () => ({
  usersService: {
    listByIds: vi.fn(async () => [mockUser]),
    getById: vi.fn(async () => mockUser),
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    list: vi.fn(async () => ({ groups: [mockGroup], totalCount: 1 })),
    listByIds: vi.fn(async () => [mockGroup]),
    getById: vi.fn(async () => mockGroup),
    getBySlug: vi.fn(async () => mockGroup),
    update: vi.fn(async () => mockGroup),
    archive: vi.fn(async () => ({ ...mockGroup, status: GROUP_STATUS.ARCHIVED, archived_at: NOW_ISO })),
    restore: vi.fn(async () => ({ ...mockGroup, status: GROUP_STATUS.ACTIVE, archived_at: null })),
    remove: vi.fn(async () => ({ groupId: GROUP_ID })),
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    createGroupWithAdmin: vi.fn(async () => ({ groupId: GROUP_ID, slug: mockGroup.slug })),
    removeGroupMemberAtomic: vi.fn(async () => ({
      groupId: GROUP_ID,
      targetUserId: OTHER_USER_ID,
      transition: "REMOVED" as const,
      netBalanceCents: 0,
      groupStatus: GROUP_STATUS.ACTIVE,
      memberShares: [{ userId: USER_ID, status: MEMBER_STATUS.ACTIVE, sharePercentage: 100 }],
    })),
    acceptGroupInviteAtomic: vi.fn(async () => ({
      groupId: GROUP_ID,
      slug: mockGroup.slug,
      status: GROUP_STATUS.ACTIVE,
      joinedSharePercentage: 50,
    })),
    deleteGroupAtomic: vi.fn(async () => ({ groupId: GROUP_ID })),
    setDefaultSettlementHandle: vi.fn(async () => ({ handleId: HANDLE_ID })),
    deleteAccountAtomic: vi.fn(async () => ({ deletedUserId: USER_ID })),
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByUser: vi.fn(async () => [mockMembership]),
    listByGroup: vi.fn(async () => ({ members: [mockMembership], totalCount: 1 })),
    getByGroupAndUser: vi.fn(async () => mockMembership),
    add: vi.fn(async () => mockMembership),
    updateRole: vi.fn(async () => mockMembership),
    remove: vi.fn(async () => ({ ...mockMembership, user_id: OTHER_USER_ID })),
  },
}));

vi.mock("@/services/group-invites.service", () => ({
  groupInvitesService: {
    listByGroup: vi.fn(async () => ({ invites: [], totalCount: 0 })),
    getByToken: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: "tok.sig",
      status: GROUP_INVITE_STATUS.PENDING,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
    create: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: "tok.sig",
      status: GROUP_INVITE_STATUS.PENDING,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
    revoke: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: "tok.sig",
      status: GROUP_INVITE_STATUS.REVOKED,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
    accept: vi.fn(async () => ({
      id: INVITE_ID,
      group_id: GROUP_ID,
      invited_email: "friend@example.com",
      invited_by: USER_ID,
      token: "tok.sig",
      status: GROUP_INVITE_STATUS.ACCEPTED,
      expires_at: NOW_ISO,
      created_at: NOW_ISO,
    })),
    createSignedInviteToken: vi.fn(() => "tok.sig"),
    verifySignedInviteToken: vi.fn(() => ({
      ok: true,
      payload: { g: GROUP_ID, s: "apartment-4b-1234", v: 1, iat: Date.now() },
    })),
    buildInvitePath: vi.fn(() => "/join/apartment-4b-1234?token=tok.sig"),
  },
}));

vi.mock("@/services/audit-logs.service", () => ({
  auditLogsService: {
    list: vi.fn(async () => ({
      groupId: GROUP_ID,
      totalCount: 1,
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
    })),
    append: vi.fn(async () => ({})),
  },
}));

vi.mock("@/services/reminders.service", () => ({
  remindersService: {
    list: vi.fn(async () => ({ logs: [], totalCount: 0 })),
    create: vi.fn(async () => ({
      id: "99999999-9999-4999-8999-999999999999",
      creditor_id: USER_ID,
      debtor_id: OTHER_USER_ID,
      group_id: GROUP_ID,
      channel: "PUSH" as const,
      sent_at: NOW_ISO,
    })),
  },
}));

vi.mock("@/services/user-settings.service", () => ({
  userSettingsService: {
    getByUserId: vi.fn(async () => ({
      user_id: USER_ID,
      auto_include_in_expenses: true,
      notification_prefs: {},
      updated_at: NOW_ISO,
    })),
    upsert: vi.fn(async () => ({
      user_id: USER_ID,
      auto_include_in_expenses: true,
      notification_prefs: {},
      updated_at: NOW_ISO,
    })),
  },
}));

vi.mock("@/services/settlement-handles.service", () => ({
  settlementHandlesService: {
    listByUser: vi.fn(async () => []),
    getById: vi.fn(async () => ({
      id: HANDLE_ID,
      user_id: USER_ID,
      provider: PAYMENT_RAIL.VENMO,
      handle: "@jordan",
      display_note: null,
      is_default: true,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })),
    create: vi.fn(async () => ({
      id: HANDLE_ID,
      user_id: USER_ID,
      provider: PAYMENT_RAIL.VENMO,
      handle: "@jordan",
      display_note: null,
      is_default: true,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
    })),
  },
}));

vi.mock("@/services/expenses.service", () => ({
  expensesService: {
    list: vi.fn(async () => ({ expenses: [], totalCount: 0 })),
  },
}));

vi.mock("@/services/expense-reports.service", () => ({
  expenseReportsService: {
    list: vi.fn(async () => ({
      reports: [],
      totalCount: 0,
      truncated: false,
      limit: 1000,
      lastSyncedAt: null,
    })),
  },
}));

vi.mock("@/services/notifications.service", () => ({
  notificationsService: {
    list: vi.fn(async () => ({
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
      totalCount: 1,
      unreadCount: 1,
    })),
    markRead: vi.fn(async () => ({ updatedCount: 1 })),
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

vi.mock("@/services/account.service", () => ({
  accountService: {
    getStatus: vi.fn(async () => ({ canDelete: true, balances: [] })),
    deleteAccount: vi.fn(async () => ({ deletedUserId: USER_ID })),
    deleteAuthUser: vi.fn(async () => undefined),
  },
}));

vi.mock("@/services/auth.service", () => ({
  authService: {
    sendMagicLink: vi.fn(async () => ({ email: "jordan@example.com", sent: true })),
    initiateGoogleOAuth: vi.fn(async () => ({ url: "https://accounts.google.com/o/oauth2/auth" })),
    handleCallback: vi.fn(async () => ({ redirectUrl: "http://localhost:3000/dashboard" })),
    signOut: vi.fn(async () => ({ redirectUrl: "http://localhost:3000/login", clearSupabaseCookies: false })),
    handlePasskeyProxy: vi.fn(async () => {
      throw new AppError("Passkey sign-in is not enabled on this server yet.", 501, "PASSKEY_UNSUPPORTED");
    }),
  },
}));

vi.mock("@/services/search.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/search.service")>();
  return {
    searchService: {
      ...actual.searchService,
    },
  };
});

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

vi.mock("@/services/realtime.service", () => ({
  realtimeService: {
    pollEvents: vi.fn(async () => ({
      cursor: NOW_ISO,
      notifications: [],
      unreadCount: 0,
      ledgerUpdatedAt: NOW_ISO,
      hasChanges: false,
      serverTime: NOW_ISO,
    })),
  },
}));

vi.mock("@/services/shell.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/shell.service")>();
  return {
    shellService: {
      ...actual.shellService,
      loadContext: vi.fn(async () => ({
        user: mockUser,
        groups: [mockGroup],
        memberships: [mockMembership],
        notifications: [],
      })),
    },
  };
});

import { app } from "@/app/api/[[...route]]/route";
import { groupsController } from "@/controllers/groups.controller";
import { shellController } from "@/controllers/shell.controller";

describe("Groups & Platform Hono Routes and Controller Parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serves /api/groups and matches groupsController.list SSR parity", async () => {
    const res = await app.request("/api/groups?cycleSlug=2026-12");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[]; meta: { cycleSlug: string } };
    expect(body.data).toHaveLength(1);
    expect(body.meta.cycleSlug).toBe("2026-12");

    const ssrRes = await groupsController.list({ cycleSlug: "2026-12" });
    expect(ssrRes.data).toHaveLength(1);
    expect(ssrRes.meta?.cycleSlug).toBe("2026-12");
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

  it("handles flattened group-members, group-invites, audit-logs, and reminders routes", async () => {
    const membersRes = await app.request(`/api/group-members?groupId=${GROUP_ID}`);
    expect(membersRes.status).toBe(200);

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

    const acceptRes = await app.request("/api/group-invites/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "apartment-4b-1234", token: "tok.sig" }),
    });
    expect(acceptRes.status).toBe(200);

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
      }),
    });
    expect(remPostRes.status).toBe(201);
  });

  it("handles settings, report, handles, notifications, and platform routes", async () => {
    const getSettingsRes = await app.request("/api/settings/user");
    expect(getSettingsRes.status).toBe(200);

    const reportRes = await app.request("/api/expenses/report");
    expect(reportRes.status).toBe(200);

    const createHandleRes = await app.request("/api/settings/handles", {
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

    const accountRes = await app.request("/api/account", { method: "DELETE" });
    expect(accountRes.status).toBe(200);

    const magicRes = await app.request("/api/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "jordan@example.com" }),
    });
    expect(magicRes.status).toBe(200);

    const shellRes = await shellController.getContext();
    expect(shellRes.data.groups).toHaveLength(1);
  });
});
