import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSignedInviteToken,
  INVITE_TOKEN_TTL_MS,
  verifySignedInviteToken,
} from "@/lib/groups/invite-token";
import { acceptGroupInvite } from "@/lib/groups/onboarding";

const getUserMock = vi.fn();
const getSessionMock = vi.fn();
const updateUserMock = vi.fn();
const signOutMock = vi.fn();
const passkeyListMock = vi.fn();
const passkeyDeleteMock = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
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
  })),
}));

import {
  DELETE as sessionsDelete,
  GET as sessionsGet,
} from "@/app/api/settings/sessions/route";
import {
  DELETE as passkeysDelete,
  GET as passkeysGet,
  POST as passkeysPost,
} from "@/app/api/settings/passkeys/route";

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

    const getReq = new NextRequest("http://localhost:3000/api/settings/sessions", {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
        "x-forwarded-for": "73.189.24.12",
      },
    });

    const getRes = await sessionsGet(getReq);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      ok: boolean;
      sso: { googleConnected: boolean; statusLabel: string };
      passkeys: unknown[];
      sessions: Array<{ id: string; isCurrent: boolean; deviceLabel: string }>;
    };
    expect(getBody.ok).toBe(true);
    expect(getBody.sso.googleConnected).toBe(true);
    expect(getBody.sso.statusLabel).toBe("Active");
    expect(getBody.passkeys).toEqual([]);
    expect(getBody.sessions).toHaveLength(1);
    expect(getBody.sessions[0]).toMatchObject({
      id: "sess-mac-1",
      isCurrent: true,
    });

    const delOthersRes = await sessionsDelete(
      new NextRequest("http://localhost:3000/api/settings/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "others" }),
      }),
    );
    expect(delOthersRes.status).toBe(200);
    const delOthersBody = (await delOthersRes.json()) as {
      ok: boolean;
      scope: string;
      revokedCurrentSession: boolean;
      message: string;
      sessions: Array<{ id: string }>;
    };
    expect(delOthersBody).toMatchObject({
      ok: true,
      scope: "others",
      revokedCurrentSession: false,
      message: "Signed out all other devices.",
    });
    expect(delOthersBody.sessions.map((s) => s.id)).toEqual(["sess-mac-1"]);
    expect(signOutMock).toHaveBeenCalledWith({ scope: "others" });
    expect(updateUserMock).not.toHaveBeenCalled();

    const delLocalRes = await sessionsDelete(
      new NextRequest("http://localhost:3000/api/settings/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "local" }),
      }),
    );
    expect(delLocalRes.status).toBe(200);
    const delLocalBody = (await delLocalRes.json()) as {
      ok: boolean;
      scope: string;
      revokedCurrentSession: boolean;
      message: string;
      sessions: Array<{ id: string }>;
    };
    expect(delLocalBody).toMatchObject({
      ok: true,
      scope: "local",
      revokedCurrentSession: true,
      message: "Signed out current device.",
      sessions: [],
    });
    expect(signOutMock).toHaveBeenCalledWith({ scope: "local" });
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("maps legacy sessionId payloads honestly and returns 400/401 on invalid or unauthenticated DELETE /api/settings/sessions", async () => {
    getUserMock.mockResolvedValueOnce({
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
    getSessionMock.mockResolvedValueOnce({ data: { session: null } });

    const badReqRes = await sessionsDelete(
      new NextRequest("http://localhost:3000/api/settings/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(badReqRes.status).toBe(400);

    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    getSessionMock.mockResolvedValueOnce({ data: { session: null } });

    const unauthRes = await sessionsDelete(
      new NextRequest("http://localhost:3000/api/settings/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "others" }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    getUserMock.mockResolvedValueOnce({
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
    getSessionMock.mockResolvedValueOnce({
      data: { session: { access_token: makeJwtWithSessionId("sess-current") } },
    });
    signOutMock.mockResolvedValueOnce({ error: null });

    const legacyLocalRes = await sessionsDelete(
      new NextRequest("http://localhost:3000/api/settings/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "sess-current" }),
      }),
    );
    expect(legacyLocalRes.status).toBe(200);
    expect(signOutMock).toHaveBeenCalledWith({ scope: "local" });
  });

  it("rejects unverified metadata passkey enrollment with 501 and keeps GET/DELETE honest via /api/settings/passkeys", async () => {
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
    passkeyListMock.mockResolvedValue({ data: [], error: null });
    passkeyDeleteMock.mockResolvedValue({ data: null, error: null });

    const getRes = await passkeysGet();
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      ok: boolean;
      passkeys: unknown[];
      managedBy: string;
    };
    expect(getBody).toEqual({
      ok: true,
      passkeys: [],
      managedBy: "supabase_auth",
    });

    const postRes = await passkeysPost();
    expect(postRes.status).toBe(501);
    const postBody = (await postRes.json()) as { error: string };
    expect(postBody.error).toContain("Direct metadata passkey enrollment is disabled");
    expect(updateUserMock).not.toHaveBeenCalled();

    const delRes = await passkeysDelete(
      new NextRequest("http://localhost:3000/api/settings/passkeys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passkeyId: "pk-sb-1" }),
      }),
    );
    expect(delRes.status).toBe(200);
    expect(passkeyDeleteMock).toHaveBeenCalledWith({ passkeyId: "pk-sb-1" });
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  it("enforces 14-day invite token expiry and binds PERCENTAGE/CUSTOM to NEEDS_RATIO_UPDATE while SHARES auto-joins ACTIVE", async () => {
    const nowMs = Date.now();
    const expiredToken = createSignedInviteToken({
      groupId: "grp-pct",
      slug: "apt-pct",
      version: 1,
      issuedAtMs: nowMs - INVITE_TOKEN_TTL_MS - 60_000,
      secret: "test-secret",
    });

    const expiredCheck = verifySignedInviteToken({
      token: expiredToken,
      expectedSlug: "apt-pct",
      nowMs,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
      secret: "test-secret",
    });
    expect(expiredCheck).toMatchObject({ ok: false, code: "EXPIRED" });

    // In-memory mock for acceptGroupInvite in PERCENTAGE and SHARES modes
    const makeMockAdmin = (
      mode: "PERCENTAGE" | "CUSTOM" | "SHARES",
      groupId: string,
      slug: string,
    ) => {
      const groupRow = {
        id: groupId,
        name: `Group ${mode}`,
        slug,
        status: "ACTIVE",
        default_split_mode: mode,
        invite_token_version: 1,
      };
      const members = [
        {
          group_id: groupId,
          user_id: "usr-owner",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 100,
          joined_at: "2026-11-01T00:00:00.000Z",
        },
      ];
      return {
        groupRow,
        members,
        client: {
          from: (table: string) => {
            if (table === "groups") {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: { ...groupRow }, error: null }),
                  }),
                }),
                update: (patch: Partial<typeof groupRow>) => ({
                  eq: async () => {
                    Object.assign(groupRow, patch);
                    return { error: null };
                  },
                }),
              };
            }
            if (table === "users") {
              return { upsert: async () => ({ error: null }) };
            }
            if (table === "group_members") {
              return {
                select: () => ({
                  eq: () => ({
                    order: async () => ({ data: members.map((m) => ({ ...m })), error: null }),
                  }),
                }),
                insert: async (row: (typeof members)[number]) => {
                  members.push({ ...row, joined_at: new Date().toISOString() });
                  return { error: null };
                },
                update: (patch: Partial<(typeof members)[number]>) => {
                  const filters: Record<string, unknown> = {};
                  const builder = {
                    eq: (col: string, val: unknown) => {
                      filters[col] = val;
                      return builder;
                    },
                    then: (cb: (res: { error: null }) => unknown) => {
                      for (const m of members) {
                        if (m.user_id === filters.user_id) {
                          Object.assign(m, patch);
                        }
                      }
                      return Promise.resolve({ error: null }).then(cb);
                    },
                  };
                  return builder;
                },
              };
            }
            if (table === "group_audit_logs") {
              return { insert: async () => ({ error: null }) };
            }
            return {
              update: () => ({ eq: async () => ({ error: null }) }),
            };
          },
        },
      };
    };

    const pctMock = makeMockAdmin("PERCENTAGE", "grp-pct", "apt-pct");
    const pctToken = createSignedInviteToken({
      groupId: "grp-pct",
      slug: "apt-pct",
      version: 1,
      expiresInMs: INVITE_TOKEN_TTL_MS,
    });
    const pctResult = await acceptGroupInvite(pctMock.client as never, {
      slug: "apt-pct",
      token: pctToken,
      authUser: { id: "usr-new", email: "new@example.com", fullName: "New Member" },
    });
    expect(pctResult).toMatchObject({
      ok: true,
      groupStatus: "NEEDS_RATIO_UPDATE",
      defaultSplitMode: "PERCENTAGE",
      sharePercentage: 0,
    });

    const sharesMock = makeMockAdmin("SHARES", "grp-shares", "apt-shares");
    const sharesToken = createSignedInviteToken({
      groupId: "grp-shares",
      slug: "apt-shares",
      version: 1,
      expiresInMs: INVITE_TOKEN_TTL_MS,
    });
    const sharesResult = await acceptGroupInvite(sharesMock.client as never, {
      slug: "apt-shares",
      token: sharesToken,
      authUser: { id: "usr-new", email: "new@example.com", fullName: "New Member" },
    });
    expect(sharesResult).toMatchObject({
      ok: true,
      groupStatus: "ACTIVE",
      defaultSplitMode: "SHARES",
      sharePercentage: 50,
    });
  });
});
