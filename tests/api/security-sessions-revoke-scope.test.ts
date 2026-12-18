/**
 * Issue #134 — Security sessions revoke scope & malformed JWT resilience.
 *
 * Verifies that:
 * 1. `POST /api/settings/sessions/revoke` rejects empty payloads that provide
 *    neither `scope` nor a non-empty `sessionId` with HTTP 400 instead of
 *    silently revoking other sessions.
 * 2. Malformed access tokens do not throw uncaught JSON parse errors (HTTP 500)
 *    during session listing or revocation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();
const getSessionMock = vi.fn();
const signOutMock = vi.fn();

const mockSupabaseClient = {
  from: vi.fn(),
  rpc: vi.fn(),
  auth: {
    getUser: getUserMock,
    getSession: getSessionMock,
    signOut: signOutMock,
  },
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => mockSupabaseClient),
  createWrappedClient: vi.fn(async () => mockSupabaseClient),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Issue #134: security sessions revoke scope validation & JWT parsing guard", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    getUserMock.mockReset();
    getSessionMock.mockReset();
    signOutMock.mockReset();
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "usr-134",
          email: "alex@example.com",
          app_metadata: {},
          user_metadata: {},
        },
      },
      error: null,
    });
    signOutMock.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
  });

  it("rejects revoke requests missing both scope and non-empty sessionId with 400", async () => {
    getSessionMock.mockResolvedValue({ data: { session: null } });

    const res = await app.request(
      "http://localhost:3000/api/settings/sessions/revoke",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "   " }),
      },
    );

    expect(res.status).toBe(400);
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it("handles malformed access token payloads gracefully without throwing 500", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    getSessionMock.mockResolvedValue({
      data: { session: { access_token: "header.%%%not-json%%%.sig" } },
    });

    const res = await app.request(
      "http://localhost:3000/api/settings/sessions",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { sessions: Array<{ id: string; isCurrent: boolean }> };
    };
    expect(body.data.sessions).toHaveLength(1);
    expect(body.data.sessions[0].id).toBe("session-current-usr-134");
    expect(body.data.sessions[0].isCurrent).toBe(true);
    warnSpy.mockRestore();
  });
});
