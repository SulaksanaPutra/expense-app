import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";
import { SESSION_REVOKE_SCOPE } from "@/types";

const { getUserIdMock, listByUserMock, revokeMock, revokeAllOthersMock } =
  vi.hoisted(() => ({
    getUserIdMock: vi.fn(),
    listByUserMock: vi.fn(),
    revokeMock: vi.fn(),
    revokeAllOthersMock: vi.fn(),
  }));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/security-sessions.service", () => ({
  securitySessionsService: {
    listByUser: listByUserMock,
    revoke: revokeMock,
    revokeAllOthers: revokeAllOthersMock,
  },
}));

import { securitySessionsController } from "@/controllers/security-sessions.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const TS = "2026-12-01T00:00:00.000Z";

const MOCK_SESSIONS_OUTPUT = {
  sso: {
    googleConnected: true,
    email: "alex@example.com",
    providerLabel: "Google",
    statusLabel: "Connected",
    twoFactorEnforced: true,
  },
  passkeys: [
    {
      id: "pk-1",
      credentialId: "cred-1",
      name: "MacBook Touch ID",
      createdAt: TS,
      lastUsedAt: null,
      provider: "supabase" as const,
    },
  ],
  sessions: [
    {
      id: "sess-1",
      deviceLabel: "MacBook Pro",
      browser: "Chrome",
      os: "macOS",
      deviceType: "desktop" as const,
      location: "San Francisco",
      ipAddress: "127.0.0.1",
      createdAt: TS,
      lastActiveAt: TS,
      isCurrent: true,
    },
  ],
};

describe("securitySessionsController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
  });

  it("lists sessions with default empty metadata and with explicit nullable metadata", async () => {
    listByUserMock.mockResolvedValue(MOCK_SESSIONS_OUTPUT);

    const defaultRes = await securitySessionsController.list();
    expect(listByUserMock).toHaveBeenCalledWith(USER_ID, {});
    expect(defaultRes.data.sso.email).toBe("alex@example.com");
    expect(defaultRes.data.passkeys).toHaveLength(1);
    expect(defaultRes.data.sessions).toHaveLength(1);

    await securitySessionsController.list({
      userAgent: "Mozilla/5.0",
      ipAddress: null,
      location: "Bali",
    });
    expect(listByUserMock).toHaveBeenLastCalledWith(USER_ID, {
      userAgent: "Mozilla/5.0",
      ipAddress: null,
      location: "Bali",
    });
  });

  it("rejects invalid metadata on list", async () => {
    await expect(
      securitySessionsController.list({ userAgent: 123 }),
    ).rejects.toThrow(ValidationError);
  });

  it("revokes sessions with valid scope and forwards metadata", async () => {
    revokeMock.mockResolvedValue({
      scope: SESSION_REVOKE_SCOPE.OTHERS,
      signedOutLocal: false,
      sessions: MOCK_SESSIONS_OUTPUT.sessions,
    });

    const res = await securitySessionsController.revoke({
      scope: SESSION_REVOKE_SCOPE.OTHERS,
      sessionId: "sess-2",
      userAgent: "Safari",
      ipAddress: "10.0.0.1",
      location: null,
    });

    expect(revokeMock).toHaveBeenCalledWith(
      USER_ID,
      { scope: SESSION_REVOKE_SCOPE.OTHERS, sessionId: "sess-2" },
      { userAgent: "Safari", ipAddress: "10.0.0.1", location: null },
    );
    expect(res.data.scope).toBe(SESSION_REVOKE_SCOPE.OTHERS);
    expect(res.data.signedOutLocal).toBe(false);
    expect(res.data.sessions).toHaveLength(1);

    revokeMock.mockResolvedValueOnce({
      scope: SESSION_REVOKE_SCOPE.LOCAL,
      signedOutLocal: true,
      sessions: [],
    });
    const localRes = await securitySessionsController.revoke({
      scope: SESSION_REVOKE_SCOPE.LOCAL,
    });
    expect(localRes.data.signedOutLocal).toBe(true);
  });

  it("rejects invalid scope on revoke", async () => {
    await expect(
      securitySessionsController.revoke({ scope: "global" }),
    ).rejects.toThrow(ValidationError);
  });

  it("revokes all other sessions with default and explicit metadata", async () => {
    revokeAllOthersMock.mockResolvedValue({
      scope: SESSION_REVOKE_SCOPE.OTHERS,
      signedOutLocal: false,
      sessions: MOCK_SESSIONS_OUTPUT.sessions,
    });

    const defaultRes = await securitySessionsController.revokeOthers();
    expect(revokeAllOthersMock).toHaveBeenCalledWith(USER_ID, {});
    expect(defaultRes.data.scope).toBe(SESSION_REVOKE_SCOPE.OTHERS);

    await securitySessionsController.revokeOthers({
      userAgent: null,
      ipAddress: "192.168.1.1",
      location: "Tokyo",
    });
    expect(revokeAllOthersMock).toHaveBeenLastCalledWith(USER_ID, {
      userAgent: null,
      ipAddress: "192.168.1.1",
      location: "Tokyo",
    });
  });

  it("rejects invalid metadata on revokeOthers", async () => {
    await expect(
      securitySessionsController.revokeOthers({ ipAddress: 999 }),
    ).rejects.toThrow(ValidationError);
  });
});
