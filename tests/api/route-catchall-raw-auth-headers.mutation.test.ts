import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    healthGet: vi.fn(),
    healthGetReady: vi.fn(),
    reportOutboxRunCron: vi.fn(),
  },
}));

vi.mock("@/controllers/health.controller", () => ({
  healthController: {
    get: ctrl.healthGet,
    getReady: ctrl.healthGetReady,
  },
}));
vi.mock("@/controllers/report-outbox.controller", () => ({
  reportOutboxController: { runCron: ctrl.reportOutboxRunCron },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-raw-auth-headers", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("trims and validates raw Authorization headers on health and cron", async () => {
    ctrl.healthGet.mockResolvedValue({ ok: true, status: "ok" });
    ctrl.reportOutboxRunCron.mockResolvedValue({ data: { claimedCount: 0 } });
    const cacheSpy = vi.spyOn(authSession, "runWithRequestSessionCache");
    const makeReqWithRawHeaders = (
      url: string,
      method: string,
      rawHeaders: Record<string, string>,
    ): Request => {
      const req = new Request(url, { method });
      const origGet = req.headers.get.bind(req.headers);
      vi.spyOn(req.headers, "get").mockImplementation((name: string) => {
        const lower = name.toLowerCase();
        if (lower in rawHeaders) return rawHeaders[lower];
        return origGet(name);
      });
      return req;
    };

    cacheSpy.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/health", "GET", {
        authorization: "   Bearer tok-raw-trim   ",
      }),
    );
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), "tok-raw-trim");

    cacheSpy.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/health", "GET", {
        authorization: "Bearer tok-line1\nextra",
      }),
    );
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), undefined);

    // L457:23 & L457:47 — /api/cron/reports raw Authorization header edge cases
    ctrl.reportOutboxRunCron.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/cron/reports", "POST", {
        authorization: "  Bearer cron-trimmed  ",
      }),
    );
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "cron-trimmed",
    });

    ctrl.reportOutboxRunCron.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/cron/reports", "POST", {
        authorization: "prefix Bearer cron-ignored",
      }),
    );
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "",
    });

    ctrl.reportOutboxRunCron.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/cron/reports", "POST", {
        authorization: "Bearer cron-line1\nextra",
      }),
    );
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "",
    });

  });
});
