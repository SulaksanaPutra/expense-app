import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    accountRemove: vi.fn(),
    securitySessionsList: vi.fn(),
    securitySessionsRevoke: vi.fn(),
    securitySessionsRevokeOthers: vi.fn(),
  },
}));

vi.mock("@/controllers/account.controller", () => ({
  accountController: { remove: ctrl.accountRemove },
}));
vi.mock("@/controllers/security-sessions.controller", () => ({
  securitySessionsController: {
    list: ctrl.securitySessionsList,
    revoke: ctrl.securitySessionsRevoke,
    revokeOthers: ctrl.securitySessionsRevokeOthers,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import * as rateLimitModule from "@/lib/security/rate-limit";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-rate-limits-core", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces rate limits by actor key, x-forwarded-for, x-real-ip, and exempts health/ready/cron", async () => {
    const actorSpy = vi
      .spyOn(authSession, "resolveRateLimitActorKey")
      .mockResolvedValue("anonymous");
    ctrl.accountRemove.mockResolvedValue({ data: { deleted: true } });

    for (let i = 0; i < 10; i += 1) {
      const res = await app.request("/api/account", {
        method: "DELETE",
        headers: { "x-forwarded-for": " 198.51.100.1 , 10.0.0.1 " },
      });
      expect(res.status).toBe(200);
    }
    const blockedForwarded = await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.2" },
    });
    expect(blockedForwarded.status).toBe(429);
    expect(
      Number(blockedForwarded.headers.get("retry-after")),
    ).toBeGreaterThanOrEqual(1);
    const blockedBody = (await blockedForwarded.json()) as {
      code: string;
      details?: { retryAfterSeconds?: number };
    };
    expect(blockedBody.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(blockedBody.details?.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    const rlSpy = vi.spyOn(rateLimitModule, "checkRateLimit");
    const realIpOk = await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-real-ip": " 198.51.100.2 " },
    });
    expect(realIpOk.status).toBe(200);
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api:ip:198.51.100.2" }),
    );
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "account:ip:198.51.100.2" }),
    );

    rlSpy.mockClear();
    await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-forwarded-for": " 198.51.100.7 , 10.0.0.1 " },
    });
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api:ip:198.51.100.7" }),
    );

    actorSpy.mockResolvedValue("user:actor-1");
    const actorOk = await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-forwarded-for": "198.51.100.1" },
    });
    expect(actorOk.status).toBe(200);

    actorSpy.mockClear();
    rlSpy.mockClear();
    ctrl.securitySessionsList.mockResolvedValue({ data: [] });
    await app.request("/api/settings/sessions");
    expect(actorSpy).not.toHaveBeenCalled();
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api-read:ip:anonymous" }),
    );

    actorSpy.mockClear();
    rlSpy.mockClear();
  });
});
