import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    authDevDemoLogin: vi.fn(),
    authSendMagicLink: vi.fn(),
    authInitiateGoogleOAuth: vi.fn(),
    authHandleCallback: vi.fn(),
    authSignOut: vi.fn(),
    authHandlePasskeyProxy: vi.fn(),
    healthGet: vi.fn(),
    healthGetReady: vi.fn(),
    aiReportsStatus: vi.fn(),
    reportOutboxRunCron: vi.fn(),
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
vi.mock("@/controllers/health.controller", () => ({
  healthController: {
    get: ctrl.healthGet,
    getReady: ctrl.healthGetReady,
  },
}));
vi.mock("@/controllers/ai-reports-quick.controller", () => ({
  aiReportsQuickController: { status: ctrl.aiReportsStatus },
}));
vi.mock("@/controllers/report-outbox.controller", () => ({
  reportOutboxController: { runCron: ctrl.reportOutboxRunCron },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import * as rateLimitModule from "@/lib/security/rate-limit";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-rate-limits-exemptions", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("skips actor lookup on auth routes and exempts health, ready, and cron from rate limits", async () => {
    const actorSpy = vi
      .spyOn(authSession, "resolveRateLimitActorKey")
      .mockResolvedValue("anonymous");
    const rlSpy = vi.spyOn(rateLimitModule, "checkRateLimit");
    actorSpy.mockClear();
    rlSpy.mockClear();
    ctrl.authSendMagicLink.mockResolvedValue({ data: { sent: true } });
    await app.request("/api/auth/magic-link", { method: "POST" });
    expect(actorSpy).not.toHaveBeenCalled();
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "auth:ip:anonymous" }),
    );

    ctrl.healthGet.mockResolvedValue({ ok: true });
    ctrl.healthGetReady.mockResolvedValue({ ok: false });
    ctrl.reportOutboxRunCron.mockResolvedValue({ data: { claimedCount: 0 } });

    rlSpy.mockClear();
    const healthRes = await app.request("/api/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    expect(rlSpy).not.toHaveBeenCalled();

    const readyFail = await app.request("/api/ready");
    expect(readyFail.status).toBe(503);
    expect(readyFail.headers.get("cache-control")).toBe("no-store");
    expect(rlSpy).not.toHaveBeenCalled();

    ctrl.aiReportsStatus.mockResolvedValue({
      data: { liveAvailable: true, reason: "OK" },
    });
    const aiReportsStatusRes = await app.request("/api/ai/reports/status");
    expect(aiReportsStatusRes.status).toBe(200);
    expect(aiReportsStatusRes.headers.get("cache-control")).toBe("no-store");
    expect(ctrl.aiReportsStatus).toHaveBeenCalledTimes(1);
    expect(rlSpy).not.toHaveBeenCalled();

    const cronRes = await app.request("/api/cron/reports", {
      method: "POST",
      headers: {
        Authorization: "Bearer   cron-secret-xyz  ",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ batchSize: 5 }),
    });
    expect(cronRes.status).toBe(200);
    expect(ctrl.reportOutboxRunCron).toHaveBeenCalledWith({
      batchSize: 5,
      bearerToken: "cron-secret-xyz",
    });

    const cronNoAuth = await app.request("/api/cron/reports", {
      method: "POST",
    });
    expect(cronNoAuth.status).toBe(200);
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "",
    });
    expect(rlSpy).not.toHaveBeenCalled();
  });
});
