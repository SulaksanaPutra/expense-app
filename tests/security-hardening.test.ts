import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeRedirectPath } from "@/lib/auth/redirects";
import { getInviteSigningSecret } from "@/services/groups/invite-token";
import {
  checkRateLimit,
  resetInMemoryRateLimitsForTests,
} from "@/lib/security/rate-limit";

const mockCreateClient = vi.fn();
const mockCreateAdminClient = vi.fn();
const mockHasSupabaseEnv = vi.fn(() => true);
const mockHasSupabaseAdminEnv = vi.fn(() => true);
const mockRunCycleResetAndReminders = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => mockCreateAdminClient(),
  hasSupabaseAdminEnv: () => mockHasSupabaseAdminEnv(),
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => mockHasSupabaseEnv(),
}));

vi.mock("@/services/groups/cycle-reset", () => ({
  isValidIsoDateString: (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v),
  runCycleResetAndReminders: (...args: unknown[]) =>
    mockRunCycleResetAndReminders(...args),
}));

import { POST as cronCycleResetPost } from "@/app/api/cron/cycle-reset/route";
import { GET as fxGet } from "@/app/api/fx/route";
import {
  isAllowedReceiptFile,
  POST as receiptsPost,
} from "@/app/api/receipts/route";
import nextConfig from "../next.config";

describe("Security Hardening Verification", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetInMemoryRateLimitsForTests();
    mockHasSupabaseEnv.mockReturnValue(true);
    mockHasSupabaseAdminEnv.mockReturnValue(true);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("rejects image/svg+xml in isAllowedReceiptFile and POST /api/receipts with 400", async () => {
    const svgFile = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      "evil.svg",
      { type: "image/svg+xml" },
    );
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], "ok.png", {
      type: "image/png",
    });

    expect(isAllowedReceiptFile(svgFile)).toBe(false);
    expect(isAllowedReceiptFile(pngFile)).toBe(true);

    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: "user-receipt-svg-test" } },
          error: null,
        }),
      },
      storage: {
        from: () => ({
          upload: vi.fn(),
        }),
      },
    });

    const formData = new FormData();
    formData.set("file", svgFile);

    const req = new NextRequest("http://localhost:3000/api/receipts", {
      method: "POST",
      body: formData,
    });

    const res = await receiptsPost(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/image|PDF/i);
  });

  it("returns 401 from GET /api/fx when unauthenticated", async () => {
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: null },
          error: null,
        }),
      },
    });

    const req = new NextRequest("http://localhost:3000/api/fx?from=USD&to=EUR");
    const res = await fxGet(req);
    expect(res.status).toBe(401);
  });

  it("throws in production getInviteSigningSecret() when INVITE_TOKEN_SECRET is unset even if SUPABASE_SERVICE_ROLE_KEY is set", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.INVITE_TOKEN_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "super-secret-service-role-key";

    expect(() => getInviteSigningSecret()).toThrow(
      "INVITE_TOKEN_SECRET must be configured in production.",
    );
  });

  it("rejects wrong bearer token with 401 and accepts exact CRON_SECRET in POST /api/cron/cycle-reset", async () => {
    process.env.CRON_SECRET = "exact-cron-secret-value";
    mockCreateAdminClient.mockReturnValue({});
    mockRunCycleResetAndReminders.mockResolvedValue({
      ok: true,
      summary: { closedCycles: 0, autoSettledCount: 0, remindersSent: 0 },
    });

    const badReq = new NextRequest("http://localhost:3000/api/cron/cycle-reset", {
      method: "POST",
      headers: {
        authorization: "Bearer wrong-cron-secret-value",
      },
    });
    const badRes = await cronCycleResetPost(badReq);
    expect(badRes.status).toBe(401);

    const goodReq = new NextRequest("http://localhost:3000/api/cron/cycle-reset", {
      method: "POST",
      headers: {
        authorization: "Bearer exact-cron-secret-value",
      },
    });
    const goodRes = await cronCycleResetPost(goodReq);
    expect(goodRes.status).toBe(200);
    expect(mockRunCycleResetAndReminders).toHaveBeenCalledTimes(1);
  });

  it("sanitizes external and protocol-relative redirect paths to /dashboard", () => {
    expect(sanitizeRedirectPath("https://evil.com", "/dashboard")).toBe(
      "/dashboard",
    );
    expect(sanitizeRedirectPath("//evil.com", "/dashboard")).toBe("/dashboard");
    expect(sanitizeRedirectPath("javascript:alert(1)", "/dashboard")).toBe(
      "/dashboard",
    );
    expect(sanitizeRedirectPath("/expenses?group=g1", "/dashboard")).toBe(
      "/expenses?group=g1",
    );
  });

  it("allows up to limit hits and blocks hit limit + 1 with retryAfterSeconds >= 1 in checkRateLimit", async () => {
    const key = "test-bucket:user-1";
    const first = await checkRateLimit({ key, limit: 2, windowSeconds: 60 });
    expect(first).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
      backend: "memory",
    });

    const second = await checkRateLimit({ key, limit: 2, windowSeconds: 60 });
    expect(second).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
      backend: "memory",
    });

    const third = await checkRateLimit({ key, limit: 2, windowSeconds: 60 });
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(third.backend).toBe("memory");
  });

  it("allows Supabase storage and Google OAuth avatars in Content-Security-Policy img-src", async () => {
    const headerGroups = await nextConfig.headers?.();
    const globalHeaders = headerGroups?.find((group) => group.source === "/(.*)");
    const cspHeader = globalHeaders?.headers.find(
      (header) => header.key === "Content-Security-Policy",
    );

    expect(cspHeader).toBeDefined();
    const imgSrcDirective = cspHeader?.value
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("img-src "));

    expect(imgSrcDirective).toBeDefined();
    expect(imgSrcDirective).toContain("https://*.supabase.co");
    expect(imgSrcDirective).toContain("https://*.googleusercontent.com");
  });
});
