import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();
const getSessionMock = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: getUserMock,
      getSession: getSessionMock,
    },
  })),
}));

import { DELETE as sessionsDelete } from "@/app/api/settings/sessions/route";
import { app } from "@/routes";
import { resetReadyProbeCacheForTests } from "@/routes/health.routes";

describe("Observability & Hardening", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    getUserMock.mockReset();
    getSessionMock.mockReset();
    resetReadyProbeCacheForTests();
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
    globalThis.fetch = originalFetch;
  });

  it("GET /api/health returns 200 with status ok and Cache-Control: no-store", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as {
      ok: boolean;
      status: string;
      timestamp: string;
      uptimeSeconds: number;
    };
    expect(body.ok).toBe(true);
    expect(body.status).toBe("ok");
    expect(typeof body.timestamp).toBe("string");
    expect(typeof body.uptimeSeconds).toBe("number");
  });

  it("GET /api/ready returns 503 when Supabase env is missing and 200 when healthy", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const missingRes = await app.request("/api/ready");
    expect(missingRes.status).toBe(503);
    expect(missingRes.headers.get("cache-control")).toBe("no-store");
    const missingBody = (await missingRes.json()) as {
      ok: boolean;
      status: string;
      checks: { env: string; supabase: string };
    };
    expect(missingBody).toEqual({
      ok: false,
      status: "degraded",
      checks: { env: "missing", supabase: "skipped" },
    });

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const readyRes = await app.request("/api/ready");
    expect(readyRes.status).toBe(200);
    expect(readyRes.headers.get("cache-control")).toBe("no-store");
    const readyBody = (await readyRes.json()) as {
      ok: boolean;
      status: string;
      checks: { env: string; supabase: string };
    };
    expect(readyBody).toEqual({
      ok: true,
      status: "ready",
      checks: { env: "ok", supabase: "ok" },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.supabase.co/auth/v1/health",
      expect.objectContaining({
        method: "GET",
        headers: { apikey: "anon-key" },
        cache: "no-store",
      }),
    );
  });

  it("DELETE /api/settings/sessions with malformed JSON returns 401 when unauthenticated", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    getSessionMock.mockResolvedValueOnce({ data: { session: null } });

    const res = await sessionsDelete(
      new NextRequest("http://localhost:3000/api/settings/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }),
    );
    expect(res.status).toBe(401);
  });
});
