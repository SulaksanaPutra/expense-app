import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const exchangeCodeForSessionMock = vi.fn();
const signOutMock = vi.fn();
const signInWithOtpMock = vi.fn();
const signInWithOAuthMock = vi.fn();
const upsertMock = vi.fn();
const fromMock = vi.fn(() => ({ upsert: upsertMock }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: exchangeCodeForSessionMock,
      signOut: signOutMock,
      signInWithOtp: signInWithOtpMock,
      signInWithOAuth: signInWithOAuthMock,
    },
    from: fromMock,
  })),
}));

import { GET as authCallbackGet } from "@/app/auth/callback/route";
import { POST as authSignoutPost } from "@/app/auth/signout/route";
import { POST as magicLinkPost } from "@/app/api/auth/magic-link/route";
import { POST as googleOAuthPost } from "@/app/api/auth/oauth/google/route";
import { POST as passkeyRootPost } from "@/app/api/auth/passkey/route";
import { POST as passkeyActionPost } from "@/app/api/auth/passkey/[...action]/route";

describe("Auth Callback, Sign-Out & BFF Auth Route Handlers", () => {
  const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalSupabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
    exchangeCodeForSessionMock.mockReset();
    signOutMock.mockReset();
    signInWithOtpMock.mockReset();
    signInWithOAuthMock.mockReset();
    upsertMock.mockReset();
    fromMock.mockClear();
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalSupabaseKey;
  });

  it("exchanges code for session, syncs profile, and redirects to default /dashboard", async () => {
    exchangeCodeForSessionMock.mockResolvedValueOnce({
      data: {
        user: {
          id: "usr-1",
          email: "samira@example.com",
          user_metadata: { full_name: "Samira Patel" },
        },
      },
      error: null,
    });
    upsertMock.mockResolvedValueOnce({ error: null });

    const req = new NextRequest(
      "http://localhost:3000/auth/callback?code=oauth-code-123",
    );
    const res = await authCallbackGet(req);

    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("oauth-code-123");
    expect(fromMock).toHaveBeenCalledWith("users");
    expect(upsertMock).toHaveBeenCalledWith(
      {
        id: "usr-1",
        email: "samira@example.com",
        full_name: "Samira Patel",
      },
      { onConflict: "id", ignoreDuplicates: true },
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/dashboard");
  });

  it("preserves safe relative next redirect and rejects unsafe external next on callback", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({
      data: { user: { id: "usr-1", email: "samira@example.com" } },
      error: null,
    });
    upsertMock.mockResolvedValue({ error: null });

    const safeReq = new NextRequest(
      "http://localhost:3000/auth/callback?code=c1&next=%2Fsplit-groups%3Fgroup%3Dapt4b",
    );
    const safeRes = await authCallbackGet(safeReq);
    expect(safeRes.headers.get("location")).toBe(
      "http://localhost:3000/split-groups?group=apt4b",
    );

    const unsafeReq = new NextRequest(
      "http://localhost:3000/auth/callback?code=c2&next=//evil.com/steal",
    );
    const unsafeRes = await authCallbackGet(unsafeReq);
    expect(unsafeRes.headers.get("location")).toBe(
      "http://localhost:3000/dashboard",
    );
  });

  it("redirects to /login with error when code is missing or exchange fails", async () => {
    const missingCodeReq = new NextRequest(
      "http://localhost:3000/auth/callback?next=/expenses",
    );
    const missingCodeRes = await authCallbackGet(missingCodeReq);
    expect(missingCodeRes.status).toBe(307);
    const missingLoc = new URL(missingCodeRes.headers.get("location")!);
    expect(missingLoc.pathname).toBe("/login");
    expect(missingLoc.searchParams.get("error")).toBeTruthy();
    expect(missingLoc.searchParams.get("next")).toBe("/expenses");

    exchangeCodeForSessionMock.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Invalid auth code" },
    });
    const failedReq = new NextRequest(
      "http://localhost:3000/auth/callback?code=expired-code",
    );
    const failedRes = await authCallbackGet(failedReq);
    expect(failedRes.status).toBe(307);
    const failedLoc = new URL(failedRes.headers.get("location")!);
    expect(failedLoc.pathname).toBe("/login");
    expect(failedLoc.searchParams.get("error")).toContain("invalid or has expired");
  });

  it("signs out user via POST /auth/signout and redirects 303 to /login", async () => {
    signOutMock.mockResolvedValueOnce({ error: null });

    const req = new NextRequest("http://localhost:3000/auth/signout", {
      method: "POST",
    });
    const res = await authSignoutPost(req);

    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("POST /api/auth/magic-link validates email, sanitizes next, and returns { data: { sent: true } }", async () => {
    const invalidReq = new NextRequest("http://localhost:3000/api/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "not-an-email" }),
    });
    const invalidRes = await magicLinkPost(invalidReq);
    expect(invalidRes.status).toBe(400);
    const invalidBody = await invalidRes.json();
    expect(invalidBody).toEqual({
      error: "Enter an email address in the format you@example.com.",
      code: "INVALID_EMAIL",
    });
    expect(signInWithOtpMock).not.toHaveBeenCalled();

    signInWithOtpMock.mockResolvedValueOnce({ error: null });
    const validReq = new NextRequest("http://localhost:3000/api/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "  alex@example.com ",
        next: "/split-groups?group=apt4b",
      }),
    });
    const validRes = await magicLinkPost(validReq);
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toEqual({ data: { sent: true } });
    expect(signInWithOtpMock).toHaveBeenCalledWith({
      email: "alex@example.com",
      options: {
        emailRedirectTo:
          "http://localhost:3000/auth/callback?next=%2Fsplit-groups%3Fgroup%3Dapt4b",
      },
    });
  });

  it("POST /api/auth/oauth/google initiates OAuth on server, sanitizes open redirects, and returns { data: { redirectUrl } }", async () => {
    signInWithOAuthMock.mockResolvedValueOnce({
      data: { url: "https://accounts.google.com/o/oauth2/v2/auth?state=pkce-1" },
      error: null,
    });

    const safeReq = new NextRequest("http://localhost:3000/api/auth/oauth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ next: "/expenses" }),
    });
    const safeRes = await googleOAuthPost(safeReq);
    expect(safeRes.status).toBe(200);
    expect(await safeRes.json()).toEqual({
      data: {
        redirectUrl:
          "https://accounts.google.com/o/oauth2/v2/auth?state=pkce-1",
      },
    });
    expect(signInWithOAuthMock).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: "http://localhost:3000/auth/callback?next=%2Fexpenses",
        skipBrowserRedirect: true,
      },
    });

    signInWithOAuthMock.mockResolvedValueOnce({
      data: { url: "https://accounts.google.com/o/oauth2/v2/auth?state=pkce-2" },
      error: null,
    });
    const unsafeReq = new NextRequest("http://localhost:3000/api/auth/oauth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ next: "//evil.com/steal" }),
    });
    const unsafeRes = await googleOAuthPost(unsafeReq);
    expect(unsafeRes.status).toBe(200);
    expect(signInWithOAuthMock).toHaveBeenLastCalledWith({
      provider: "google",
      options: {
        redirectTo: "http://localhost:3000/auth/callback?next=%2Fdashboard",
        skipBrowserRedirect: true,
      },
    });
  });

  it("POST /api/auth/passkey and /api/auth/passkey/* return 501 PASSKEY_UNSUPPORTED fallback", async () => {
    const rootRes = await passkeyRootPost();
    expect(rootRes.status).toBe(501);
    expect(await rootRes.json()).toEqual({
      error:
        "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.",
      code: "PASSKEY_UNSUPPORTED",
    });

    const actionRes = await passkeyActionPost();
    expect(actionRes.status).toBe(501);
    expect(await actionRes.json()).toEqual({
      error:
        "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.",
      code: "PASSKEY_UNSUPPORTED",
    });
  });
});
