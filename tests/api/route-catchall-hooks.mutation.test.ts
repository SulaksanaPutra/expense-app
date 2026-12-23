import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    healthGet: vi.fn(),
    healthGetReady: vi.fn(),
    fxGetRate: vi.fn(),
  },
}));

vi.mock("@/controllers/health.controller", () => ({
  healthController: {
    get: ctrl.healthGet,
    getReady: ctrl.healthGetReady,
  },
}));
vi.mock("@/controllers/fx.controller", () => ({
  fxController: { getRate: ctrl.fxGetRate },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import * as rateLimitModule from "@/lib/security/rate-limit";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-hooks", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles missing authSession hooks and skips body read on GET/HEAD", async () => {
    ctrl.healthGet.mockResolvedValue({ ok: true, status: "ok" });
    ctrl.fxGetRate.mockResolvedValue({ data: { rate: 1 } });
    // L66:7 — runWithRequestSessionCache not a function
    const sessionRecord = authSession as unknown as Record<string, unknown>;
    const origRunCache = sessionRecord.runWithRequestSessionCache;
    sessionRecord.runWithRequestSessionCache = undefined;
    try {
      const res = await app.request("/api/health");
      expect(res.status).toBe(200);
    } finally {
      sessionRecord.runWithRequestSessionCache = origRunCache;
    }

    // L100:7 — resolveRateLimitActorKey not a function
    const rlSpy = vi.spyOn(rateLimitModule, "checkRateLimit");
    const origResolveActor = sessionRecord.resolveRateLimitActorKey;
    sessionRecord.resolveRateLimitActorKey = undefined;
    try {
      rlSpy.mockClear();
      const res = await app.request("/api/fx?from=USD&to=EUR");
      expect(res.status).toBe(200);
      expect(rlSpy).toHaveBeenCalledWith(
        expect.objectContaining({ key: "api-read:ip:anonymous" }),
      );
    } finally {
      sessionRecord.resolveRateLimitActorKey = origResolveActor;
    }

    sessionRecord.resolveRateLimitActorKey = () => Promise.resolve("anonymous");
    try {
      // L137-138 — GET and HEAD do not read JSON body even with application/json header
      const getReq = new Request(
        "http://localhost:3000/api/fx?from=USD&to=EUR",
        {
          method: "GET",
          headers: { "content-type": "application/json" },
        },
      );
      vi.spyOn(getReq, "text").mockResolvedValue("{bad");
      const getRes = await app.fetch(getReq);
      expect(getRes.status).toBe(200);

      const headReq = new Request(
        "http://localhost:3000/api/fx?from=USD&to=EUR",
        {
          method: "HEAD",
          headers: { "content-type": "application/json" },
        },
      );
      vi.spyOn(headReq, "text").mockResolvedValue("{bad");
      const headRes = await app.fetch(headReq);
      expect(headRes.status).toBe(200);
    } finally {
      sessionRecord.resolveRateLimitActorKey = origResolveActor;
    }
  });
});
