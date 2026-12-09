import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeRedirectPath } from "@/lib/auth/redirects";
import { ServiceNotConfiguredError } from "@/lib/errors";
import { groupInvitesService } from "@/services/group-invites.service";
import { receiptsService } from "@/services/receipts.service";
import {
  checkRateLimit,
  resetInMemoryRateLimitsForTests,
} from "@/lib/security/rate-limit";

const mockCreateClient = vi.fn();
const mockHasSupabaseEnv = vi.fn(() => true);

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
  createWrappedClient: async () => mockCreateClient(),
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => mockHasSupabaseEnv(),
}));

import { app } from "@/app/api/[[...route]]/route";
import nextConfig from "../next.config";

describe("Security Hardening Verification", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetInMemoryRateLimitsForTests();
    mockHasSupabaseEnv.mockReturnValue(true);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("rejects image/svg+xml in isAllowedReceiptMetadata and POST /api/receipts with 400", async () => {
    const svgFile = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      "evil.svg",
      { type: "image/svg+xml" },
    );
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], "ok.png", {
      type: "image/png",
    });

    expect(receiptsService.isAllowedReceiptMetadata(svgFile.name, svgFile.type)).toBe(false);
    expect(receiptsService.isAllowedReceiptMetadata(pngFile.name, pngFile.type)).toBe(true);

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

    const res = await app.request("http://localhost:3000/api/receipts", {
      method: "POST",
      body: formData,
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      code: string;
      details?: { code?: string };
    };
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.details?.code).toBe("INVALID_RECEIPT_TYPE");
    expect(body.error).toBe("Validation failed.");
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

    const res = await app.request("http://localhost:3000/api/fx?from=USD&to=EUR");
    expect(res.status).toBe(401);
  });

  it("throws in production createSignedInviteToken() when INVITE_TOKEN_SECRET is unset even if SUPABASE_SERVICE_ROLE_KEY is set", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.INVITE_TOKEN_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "super-secret-service-role-key";

    expect(() =>
      groupInvitesService.createSignedInviteToken({
        groupId: "11111111-1111-4111-8111-111111111111",
        slug: "apt-4b",
        version: 1,
      }),
    ).toThrow(ServiceNotConfiguredError);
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
