import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getUserMock, createServerClientMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  createServerClientMock: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

import { updateSession } from "@/lib/supabase/middleware";

describe("supabase middleware mutation coverage", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalMock = process.env.E2E_MOCK_SUPABASE;

  beforeEach(() => {
    delete process.env.E2E_MOCK_SUPABASE;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    getUserMock.mockReset();
    createServerClientMock.mockReset();
    createServerClientMock.mockImplementation(() => ({
      auth: { getUser: getUserMock },
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    }
    if (originalKey === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    }
    if (originalMock === undefined) {
      delete process.env.E2E_MOCK_SUPABASE;
    } else {
      process.env.E2E_MOCK_SUPABASE = originalMock;
    }
  });

  it("bypasses auth lookup completely for /api/health and /api/ready", async () => {
    const healthRes = await updateSession(
      new NextRequest("http://localhost:3000/api/health"),
    );
    expect(healthRes.status).toBe(200);
    expect(createServerClientMock).not.toHaveBeenCalled();

    const readyRes = await updateSession(
      new NextRequest("http://localhost:3000/api/ready"),
    );
    expect(readyRes.status).toBe(200);
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("handles missing Supabase env vars without calling createServerClient", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const protectedMissingUrl = await updateSession(
      new NextRequest("http://localhost:3000/dashboard?tab=overview"),
    );
    expect(protectedMissingUrl.status).toBe(307);
    const urlTarget = new URL(protectedMissingUrl.headers.get("location")!);
    expect(urlTarget.pathname).toBe("/login");
    expect(urlTarget.searchParams.get("next")).toBe("/dashboard?tab=overview");
    expect(createServerClientMock).not.toHaveBeenCalled();

    const publicMissingUrl = await updateSession(
      new NextRequest("http://localhost:3000/"),
    );
    expect(publicMissingUrl.status).toBe(200);
    expect(createServerClientMock).not.toHaveBeenCalled();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const protectedMissingKey = await updateSession(
      new NextRequest("http://localhost:3000/expenses"),
    );
    expect(protectedMissingKey.status).toBe(307);
    const keyTarget = new URL(protectedMissingKey.headers.get("location")!);
    expect(keyTarget.pathname).toBe("/login");
    expect(keyTarget.searchParams.get("next")).toBe("/expenses");
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("uses in-memory mock Supabase when E2E_MOCK_SUPABASE is enabled without env vars", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.E2E_MOCK_SUPABASE = "true";

    const res = await updateSession(
      new NextRequest("http://localhost:3000/dashboard"),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("propagates refreshed cookies from setAll onto redirect responses and request cookies", async () => {
    let capturedCookies:
      | {
          getAll: () => unknown[];
          setAll: (
            cookies: Array<{
              name: string;
              value: string;
              options?: Record<string, unknown>;
            }>,
          ) => void;
        }
      | undefined;

    createServerClientMock.mockImplementation(
      (
        _url: string,
        _key: string,
        opts: { cookies: typeof capturedCookies },
      ) => {
        capturedCookies = opts.cookies;
        return {
          auth: {
            getUser: async () => {
              capturedCookies?.getAll();
              capturedCookies?.setAll([
                {
                  name: "sb-access-token",
                  value: "refreshed-tok",
                  options: { path: "/" },
                },
              ]);
              return getUserMock();
            },
          },
        };
      },
    );

    // Unauthenticated protected route redirect preserves refreshed cookies
    getUserMock.mockResolvedValueOnce({ data: { user: null } });
    const req1 = new NextRequest("http://localhost:3000/dashboard");
    const res1 = await updateSession(req1);
    expect(res1.status).toBe(307);
    expect(req1.cookies.get("sb-access-token")?.value).toBe("refreshed-tok");
    expect(res1.cookies.get("sb-access-token")?.value).toBe("refreshed-tok");

    // Authenticated /login redirect also preserves refreshed cookies
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "u1", email: "u1@example.com" } },
    });
    const req2 = new NextRequest("http://localhost:3000/login");
    const res2 = await updateSession(req2);
    expect(res2.status).toBe(307);
    expect(res2.cookies.get("sb-access-token")?.value).toBe("refreshed-tok");
  });

  it("handles undefined data and warns when auth.getUser throws", async () => {
    getUserMock.mockResolvedValueOnce({ data: undefined });
    const resUndefined = await updateSession(
      new NextRequest("http://localhost:3000/settings"),
    );
    expect(resUndefined.status).toBe(307);
    expect(new URL(resUndefined.headers.get("location")!).pathname).toBe(
      "/login",
    );

    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const boom = new Error("auth timeout");
    getUserMock.mockRejectedValueOnce(boom);

    const resThrown = await updateSession(
      new NextRequest("http://localhost:3000/expenses"),
    );
    expect(resThrown.status).toBe(307);
    expect(warnSpy).toHaveBeenCalledWith(
      "[supabase/middleware] Auth lookup failed:",
      boom,
    );
  });
});
