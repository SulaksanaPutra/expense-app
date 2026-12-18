import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getUserMock, createServerClientMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  createServerClientMock: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

import { updateSession } from "@/lib/supabase/middleware";
import * as mockSupabase from "@/lib/supabase/mock";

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

  it("bypasses auth lookup completely for /api/health and /api/ready and forwards request to NextResponse.next", async () => {
    const nextSpy = vi.spyOn(NextResponse, "next");
    const healthReq = new NextRequest("http://localhost:3000/api/health");
    const healthRes = await updateSession(healthReq);
    expect(healthRes.status).toBe(200);
    expect(nextSpy).toHaveBeenCalledWith({ request: healthReq });
    expect(createServerClientMock).not.toHaveBeenCalled();

    const readyReq = new NextRequest("http://localhost:3000/api/ready");
    const readyRes = await updateSession(readyReq);
    expect(readyRes.status).toBe(200);
    expect(nextSpy).toHaveBeenCalledWith({ request: readyReq });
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

  it("uses in-memory mock Supabase when E2E_MOCK_SUPABASE is enabled and propagates mock cookie writes", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.E2E_MOCK_SUPABASE = "true";

    const origCreateInMemory = mockSupabase.createInMemorySupabaseClient;
    vi.spyOn(mockSupabase, "createInMemorySupabaseClient").mockImplementation(
      (cookieStore) => {
        cookieStore?.set?.("e2e-session", "mock-cookie-val", { path: "/" });
        return origCreateInMemory(cookieStore);
      },
    );

    const res = await updateSession(
      new NextRequest("http://localhost:3000/dashboard"),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    expect(res.cookies.get("e2e-session")?.value).toBe("mock-cookie-val");
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("propagates refreshed cookies from setAll onto redirect responses and request cookies", async () => {
    const nextSpy = vi.spyOn(NextResponse, "next");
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
    expect(nextSpy).toHaveBeenCalledTimes(2);
    expect(nextSpy).toHaveBeenNthCalledWith(1, { request: req1 });
    expect(nextSpy).toHaveBeenNthCalledWith(2, { request: req1 });

    // Authenticated /login redirect also preserves refreshed cookies
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "u1", email: "u1@example.com" } },
    });
    const req2 = new NextRequest("http://localhost:3000/login");
    const res2 = await updateSession(req2);
    expect(res2.status).toBe(307);
    expect(res2.cookies.get("sb-access-token")?.value).toBe("refreshed-tok");
  });

  it("handles undefined data cleanly without warning and warns when auth.getUser throws", async () => {
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    getUserMock.mockResolvedValueOnce({ data: undefined });
    const resUndefined = await updateSession(
      new NextRequest("http://localhost:3000/settings"),
    );
    expect(resUndefined.status).toBe(307);
    expect(new URL(resUndefined.headers.get("location")!).pathname).toBe(
      "/login",
    );
    expect(warnSpy).not.toHaveBeenCalled();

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
