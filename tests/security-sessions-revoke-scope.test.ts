/**
 * Issue #134 (remaining) — Single-session tracking and `scope: "others"` remote revoke fallback.
 *
 * Problem:
 *   In `src/services/security-sessions.service.ts`, `listByUser()` only returns the current
 *   session (no multi-device tracking), and `revoke()` for a specific remote `sessionId`
 *   falls back to `supabase.auth.signOut({ scope: "others" })`, signing out all other devices.
 *
 * What this test proves:
 *   `listByUser()` returns only 1 session (`isCurrent: true`) and revoking a specific remote
 *   `sessionId` calls `signOut({ scope: "others" })`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { securitySessionsService } from "@/services/security-sessions.service";
import { sessionService } from "@/services/session.service";
import { SESSION_REVOKE_SCOPE } from "@/types";

afterEach(() => {
  vi.restoreAllMocks();
});

function buildFakeJwt(sessionId: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ session_id: sessionId })).toString("base64url");
  return `${header}.${payload}.sig`;
}

describe("Proof #134 (remaining): Single-session tracking and scope:'others' fallback on remote revoke", () => {
  it("proves listByUser only tracks the current session and revoking a specific sessionId falls back to scope:'others'", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: userId,
              email: "user@example.com",
              app_metadata: { provider: "email", providers: ["email"] },
              identities: [{ provider: "email" }],
            },
          },
          error: null,
        }),
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: buildFakeJwt("sess-current") } },
          error: null,
        }),
        signOut,
      },
    } as unknown as Awaited<ReturnType<typeof sessionService.getClient>>;

    vi.spyOn(sessionService, "getClient").mockResolvedValue(fakeClient);

    const listed = await securitySessionsService.listByUser(userId);
    // Defect #134: Multi-device sessions are never tracked; only the current session is returned.
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]?.isCurrent).toBe(true);

    // Revoking a specific remote sessionId still calls signOut({ scope: "others" }) (revoking all remote devices).
    await securitySessionsService.revoke(userId, {
      sessionId: "sess-other-device-1",
    });
    expect(signOut).toHaveBeenCalledWith({ scope: SESSION_REVOKE_SCOPE.OTHERS });
  });
});
