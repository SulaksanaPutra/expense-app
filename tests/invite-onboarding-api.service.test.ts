import { describe, expect, it } from "vitest";
import {
  createSignedInviteToken,
  verifySignedInviteToken,
} from "@/lib/security/invite-token";

const INVITE_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const GRP_REV = "11111111-1111-4111-8111-111111111101";

describe("Signed Invite Token Service", () => {
  it("signs and verifies invite tokens with HMAC-SHA256 and detects tampering", () => {
    const token = createSignedInviteToken({
      groupId: GRP_REV,
      slug: "tahoe-rev",
      version: 1,
      expiresInMs: INVITE_TOKEN_TTL_MS,
      secret: "unit-secret",
    });

    const ok = verifySignedInviteToken({
      token,
      expectedSlug: "tahoe-rev",
      currentVersion: 1,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
      secret: "unit-secret",
    });
    expect(ok.ok).toBe(true);

    const tampered = verifySignedInviteToken({
      token: `${token}x`,
      expectedSlug: "tahoe-rev",
      currentVersion: 1,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
      secret: "unit-secret",
    });
    expect(tampered.ok).toBe(false);
  });
});
