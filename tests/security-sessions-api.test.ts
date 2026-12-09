import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { groupInvitesService } from "@/services/group-invites.service";

const INVITE_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const getUserMock = vi.fn();
const getSessionMock = vi.fn();
const updateUserMock = vi.fn();
const signOutMock = vi.fn();
const passkeyListMock = vi.fn();
const passkeyDeleteMock = vi.fn();

const mockSupabaseClient = {
  from: vi.fn(),
  rpc: vi.fn(),
  auth: {
    getUser: getUserMock,
    getSession: getSessionMock,
    updateUser: updateUserMock,
    signOut: signOutMock,
    passkey: {
      list: passkeyListMock,
      delete: passkeyDeleteMock,
    },
  },
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => mockSupabaseClient),
  createWrappedClient: vi.fn(async () => mockSupabaseClient),
}));

import { app } from "@/app/api/[[...route]]/route";

function makeJwtWithSessionId(sessionId: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ sub: "usr-1", session_id: sessionId }),
  ).toString("base64url");
  return `${header}.${payload}.sig`;
}

describe("Issue #113 — Active Devices Session Revocation, Passkeys & 14-Day Invite APIs", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    getUserMock.mockReset();
    getSessionMock.mockReset();
    updateUserMock.mockReset();
    signOutMock.mockReset();
    passkeyListMock.mockReset();
    passkeyDeleteMock.mockReset();
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
  });

  it("GET /api/settings/sessions lists only the live current session and DELETE revokes by explicit scope without metadata writes", async () => {
    const mockUser = {
      id: "usr-1",
      email: "jordan.davis@fastmail.com",
      app_metadata: { provider: "google", providers: ["google"] },
      identities: [{ provider: "google" }],
      user_metadata: {
        active_sessions: [
          {
            id: "sess-iphone-16",
            deviceLabel: "iPhone 16 Pro · Safari Mobile",
          },
        ],
        passkeys: [{ id: "fake-pk", credentialId: "fake", name: "Fake" }],
      },
    };

    getUserMock.mockResolvedValue({ data: { user: mockUser }, error: null });
    getSessionMock.mockResolvedValue({
      data: { session: { access_token: makeJwtWithSessionId("sess-mac-1") } },
    });
    signOutMock.mockResolvedValue({ error: null });

    const getRes = await app.request("http://localhost:3000/api/settings/sessions", {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
        "x-forwarded-for": "73.189.24.12",
      },
    });
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      data: {
        sso: { googleConnected: boolean; statusLabel: string };
        passkeys: unknown[];
        sessions: Array<{ id: string; isCurrent: boolean; deviceLabel: string }>;
      };
    };
    expect(getBody.data.sso.googleConnected).toBe(true);
    expect(getBody.data.sso.statusLabel).toBe("Active");
    expect(getBody.data.passkeys).toEqual([]);
    expect(getBody.data.sessions).toHaveLength(1);
    expect(getBody.data.sessions[0]).toMatchObject({
      id: "sess-mac-1",
      isCurrent: true,
    });

    const delOthersRes = await app.request(
      "http://localhost:3000/api/settings/sessions/revoke",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "others" }),
      },
    );
    expect(delOthersRes.status).toBe(200);
    const delOthersBody = (await delOthersRes.json()) as {
      data: {
        scope: string;
        signedOutLocal: boolean;
        sessions: Array<{ id: string }>;
      };
    };
    expect(delOthersBody.data).toMatchObject({
      scope: "others",
      signedOutLocal: false,
    });
    expect(delOthersBody.data.sessions).toHaveLength(1);
    expect(signOutMock).toHaveBeenCalledWith({ scope: "others" });
    expect(updateUserMock).not.toHaveBeenCalled();

    const delLocalRes = await app.request(
      "http://localhost:3000/api/settings/sessions/revoke",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "local" }),
      },
    );
    expect(delLocalRes.status).toBe(200);
    const delLocalBody = (await delLocalRes.json()) as {
      data: {
        scope: string;
        signedOutLocal: boolean;
        sessions: Array<{ id: string }>;
      };
    };
    expect(delLocalBody.data).toMatchObject({
      scope: "local",
      signedOutLocal: true,
      sessions: [],
    });
    expect(signOutMock).toHaveBeenCalledWith({ scope: "local" });
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("maps legacy sessionId payloads honestly and returns 400/401 on invalid or unauthenticated DELETE /api/settings/sessions", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "usr-1",
          email: "alex@example.com",
          app_metadata: {},
          user_metadata: {},
        },
      },
      error: null,
    });
    getSessionMock.mockResolvedValue({ data: { session: null } });

    const badReqRes = await app.request(
      "http://localhost:3000/api/settings/sessions/revoke",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "invalid" }),
      },
    );
    expect(badReqRes.status).toBe(400);

    getUserMock.mockResolvedValue({ data: { user: null }, error: null });

    const unauthRes = await app.request(
      "http://localhost:3000/api/settings/sessions/revoke",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "others" }),
      },
    );
    expect(unauthRes.status).toBe(401);

    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "usr-1",
          email: "alex@example.com",
          app_metadata: {},
          user_metadata: {},
        },
      },
      error: null,
    });
    getSessionMock.mockResolvedValue({
      data: { session: { access_token: makeJwtWithSessionId("sess-current") } },
    });
    signOutMock.mockResolvedValue({ error: null });

    const legacyLocalRes = await app.request(
      "http://localhost:3000/api/settings/sessions/revoke",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "sess-current" }),
      },
    );
    expect(legacyLocalRes.status).toBe(200);
    expect(signOutMock).toHaveBeenCalledWith({ scope: "local" });
  });

  it("ignores spoofed metadata passkeys in GET /api/settings/sessions and rejects passkey proxy with 409 PASSKEY_UNSUPPORTED", async () => {
    const userState = {
      id: "usr-1",
      email: "jordan@example.com",
      user_metadata: {
        full_name: "Jordan Doe",
        passkeys: [{ id: "spoofed", credentialId: "spoofed", name: "Fake" }],
      },
    };

    getUserMock.mockImplementation(async () => ({
      data: { user: userState },
      error: null,
    }));
    getSessionMock.mockResolvedValue({ data: { session: null } });

    const getRes = await app.request("http://localhost:3000/api/settings/sessions");
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      data: { passkeys: unknown[] };
    };
    expect(getBody.data.passkeys).toEqual([]);

    const postRes = await app.request("http://localhost:3000/api/auth/passkey", {
      method: "POST",
    });
    expect(postRes.status).toBe(409);
    expect(await postRes.json()).toEqual({
      error: "Operation conflicts with current domain state.",
      code: "DOMAIN_CONFLICT",
      details: { code: "PASSKEY_UNSUPPORTED" },
    });
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("enforces 14-day invite token expiry and verifies valid tokens", async () => {
    const nowMs = Date.now();
    const expiredToken = groupInvitesService.createSignedInviteToken({
      groupId: "grp-pct",
      slug: "apt-pct",
      version: 1,
      issuedAtMs: nowMs - INVITE_TOKEN_TTL_MS - 60_000,
      secret: "test-secret",
    });

    const expiredCheck = groupInvitesService.verifySignedInviteToken({
      token: expiredToken,
      expectedSlug: "apt-pct",
      nowMs,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
      secret: "test-secret",
    });
    expect(expiredCheck).toMatchObject({ ok: false, code: "EXPIRED" });

    const validToken = groupInvitesService.createSignedInviteToken({
      groupId: "grp-pct",
      slug: "apt-pct",
      version: 1,
      expiresInMs: INVITE_TOKEN_TTL_MS,
      secret: "test-secret",
    });
    const validCheck = groupInvitesService.verifySignedInviteToken({
      token: validToken,
      expectedSlug: "apt-pct",
      currentVersion: 1,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
      secret: "test-secret",
    });
    expect(validCheck.ok).toBe(true);
    expect(typeof groupInvitesService.accept).toBe("function");
  });
});
