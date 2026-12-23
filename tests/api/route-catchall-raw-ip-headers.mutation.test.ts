import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    fxGetRate: vi.fn(),
  },
}));

vi.mock("@/controllers/fx.controller", () => ({
  fxController: { getRate: ctrl.fxGetRate },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import * as rateLimitModule from "@/lib/security/rate-limit";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-raw-ip-headers", () => {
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

  it("trims raw x-real-ip header for rate-limit key", async () => {
    ctrl.fxGetRate.mockResolvedValue({ data: { rate: 1 } });
    const rlSpy = vi.spyOn(rateLimitModule, "checkRateLimit");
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
    // L94:7 — raw x-real-ip with untrimmed whitespace
    rlSpy.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/fx", "GET", {
        "x-real-ip": "  198.51.100.99  ",
      }),
    );
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api-read:ip:198.51.100.99" }),
    );
  });
});
