import { describe, expect, it } from "vitest";
import { groupInvitesService } from "@/services/group-invites.service";

const INVITE_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

describe("Issue #113 — 14-Day Invite Token Service", () => {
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
