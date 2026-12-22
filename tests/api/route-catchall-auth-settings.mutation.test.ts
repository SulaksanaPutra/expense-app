import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    authDevDemoLogin: vi.fn(),
    authSendMagicLink: vi.fn(),
    authInitiateGoogleOAuth: vi.fn(),
    authHandleCallback: vi.fn(),
    authSignOut: vi.fn(),
    authHandlePasskeyProxy: vi.fn(),
    securitySessionsList: vi.fn(),
    securitySessionsRevoke: vi.fn(),
    securitySessionsRevokeOthers: vi.fn(),
    shellGetContext: vi.fn(),
    userSettingsGet: vi.fn(),
    userSettingsUpdate: vi.fn(),
  },
}));

vi.mock("@/controllers/auth.controller", () => ({
  authController: {
    devDemoLogin: ctrl.authDevDemoLogin,
    sendMagicLink: ctrl.authSendMagicLink,
    initiateGoogleOAuth: ctrl.authInitiateGoogleOAuth,
    handleCallback: ctrl.authHandleCallback,
    signOut: ctrl.authSignOut,
    handlePasskeyProxy: ctrl.authHandlePasskeyProxy,
  },
}));
vi.mock("@/controllers/security-sessions.controller", () => ({
  securitySessionsController: {
    list: ctrl.securitySessionsList,
    revoke: ctrl.securitySessionsRevoke,
    revokeOthers: ctrl.securitySessionsRevokeOthers,
  },
}));
vi.mock("@/controllers/shell.controller", () => ({
  shellController: { getContext: ctrl.shellGetContext },
}));
vi.mock("@/controllers/user-settings.controller", () => ({
  userSettingsController: {
    get: ctrl.userSettingsGet,
    update: ctrl.userSettingsUpdate,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-auth-settings", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
    vi.spyOn(authSession, "resolveRateLimitActorKey").mockResolvedValue(
      "anonymous",
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts device metadata for sessions routes with fallback headers", async () => {
    ctrl.securitySessionsList.mockResolvedValue({ data: [] });
    ctrl.securitySessionsRevoke.mockResolvedValue({ data: { revoked: true } });
    ctrl.securitySessionsRevokeOthers.mockResolvedValue({
      data: { revoked: true },
    });

    await app.request("/api/settings/sessions?ignored=1", {
      headers: {
        "user-agent": "TestAgent/1.0",
        "x-forwarded-for": "203.0.113.5",
        "x-vercel-ip-city": "Denpasar",
      },
    });
    expect(ctrl.securitySessionsList).toHaveBeenCalledWith({
      userAgent: "TestAgent/1.0",
      ipAddress: "203.0.113.5",
      location: "Denpasar",
    });

    await app.request("/api/settings/sessions/revoke", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-real-ip": "203.0.113.9",
        "cf-ipcity": "Tokyo",
      },
      body: JSON.stringify({ scope: "current" }),
    });
    expect(ctrl.securitySessionsRevoke).toHaveBeenCalledWith({
      scope: "current",
      userAgent: null,
      ipAddress: "203.0.113.9",
      location: "Tokyo",
    });

    await app.request("/api/settings/sessions/revoke-others", {
      method: "POST",
    });
    expect(ctrl.securitySessionsRevokeOthers).toHaveBeenCalledWith({
      userAgent: null,
      ipAddress: null,
      location: null,
    });
  });

  it("handles /api/dev/demo-login redirects safely", async () => {
    ctrl.authDevDemoLogin.mockResolvedValueOnce({
      redirectUrl: "/expenses?cycle=2026-12#top",
    });

    const safeRes = await app.request(
      "http://localhost:3000/api/dev/demo-login?next=/expenses",
    );
    expect(safeRes.status).toBe(302);
    expect(safeRes.headers.get("location")).toBe(
      "http://localhost:3000/expenses?cycle=2026-12#top",
    );
    expect(ctrl.authDevDemoLogin).toHaveBeenCalledWith({
      next: "/expenses",
      origin: "http://localhost:3000",
    });

    ctrl.authDevDemoLogin.mockResolvedValueOnce({
      redirectUrl: "/login",
    });
    const loopRes = await app.request(
      "http://localhost:3000/api/dev/demo-login",
    );
    expect(loopRes.status).toBe(302);
    expect(loopRes.headers.get("location")).toBe(
      "http://localhost:3000/dashboard",
    );
  });

  it("wires domain REST endpoints with expected methods, paths, status codes, and origin forwarding", async () => {
    const cases: Array<{
      method: string;
      path: string;
      status: number;
      mock: ReturnType<typeof vi.fn>;
      expectOrigin?: boolean;
    }> = [
      {
        method: "POST",
        path: "/api/auth/magic-link",
        status: 200,
        mock: ctrl.authSendMagicLink,
        expectOrigin: true,
      },
      {
        method: "POST",
        path: "/api/auth/oauth/google",
        status: 200,
        mock: ctrl.authInitiateGoogleOAuth,
        expectOrigin: true,
      },
      {
        method: "GET",
        path: "/api/auth/callback",
        status: 200,
        mock: ctrl.authHandleCallback,
        expectOrigin: true,
      },
      {
        method: "POST",
        path: "/api/auth/sign-out",
        status: 200,
        mock: ctrl.authSignOut,
        expectOrigin: true,
      },
      {
        method: "GET",
        path: "/api/auth/passkey",
        status: 200,
        mock: ctrl.authHandlePasskeyProxy,
      },
      {
        method: "POST",
        path: "/api/auth/passkey",
        status: 200,
        mock: ctrl.authHandlePasskeyProxy,
      },
      {
        method: "POST",
        path: "/api/auth/passkey/register",
        status: 200,
        mock: ctrl.authHandlePasskeyProxy,
      },
      {
        method: "GET",
        path: "/api/shell",
        status: 200,
        mock: ctrl.shellGetContext,
      },
      {
        method: "GET",
        path: "/api/settings/user",
        status: 200,
        mock: ctrl.userSettingsGet,
      },
      {
        method: "PATCH",
        path: "/api/settings/user",
        status: 200,
        mock: ctrl.userSettingsUpdate,
      },
    ];

    for (const tc of cases) {
      resetInMemoryRateLimitsForTests();
      tc.mock.mockReset();
      tc.mock.mockResolvedValueOnce({ ok: true });
      const res = await app.request(`http://localhost:3000${tc.path}`, {
        method: tc.method,
      });
      expect(res.status, `${tc.method} ${tc.path}`).toBe(tc.status);
      expect(tc.mock).toHaveBeenCalledTimes(1);
      if (tc.expectOrigin) {
        expect(tc.mock).toHaveBeenCalledWith(
          expect.objectContaining({ origin: "http://localhost:3000" }),
        );
      }
    }
  });
});
