import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupMember,
  type User,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const NOW_ISO = "2026-12-08T00:00:00.000Z";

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

vi.mock("@/lib/auth/session", () => ({
  authSession: {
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

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    deleteAccountAtomic: vi.fn(async () => ({ deletedUserId: USER_ID })),
  },
}));

vi.mock("@/services/account.service", () => ({
  accountService: {
    remove: vi.fn(async () => undefined),
  },
}));

vi.mock("@/services/auth.service", () => ({
  authService: {
    sendMagicLink: vi.fn(async () => ({
      email: "jordan@example.com",
      sent: true,
    })),
    initiateGoogleOAuth: vi.fn(async () => ({
      url: "https://accounts.google.com/o/oauth2/auth",
    })),
    handleCallback: vi.fn(async () => ({
      redirectUrl: "http://localhost:3000/dashboard",
    })),
    signOut: vi.fn(async () => ({
      redirectUrl: "http://localhost:3000/login",
      clearSupabaseCookies: false,
    })),
  },
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Account & Auth Hono Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles account deletion and magic-link auth routes", async () => {
    const accountRes = await app.request("/api/account", { method: "DELETE" });
    expect(accountRes.status).toBe(200);

    const magicRes = await app.request("/api/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "jordan@example.com" }),
    });
    expect(magicRes.status).toBe(200);
  });
});
