import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  assertActiveGroupAdmin,
  assertActiveGroupMember,
  hasSupabaseEnv,
} from "@/lib/auth/guards";
import {
  AccessDeniedError,
  DatabaseOperationError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import {
  createSignedInviteToken,
  verifySignedInviteToken,
} from "@/lib/security/invite-token";
import {
  checkRateLimit,
  MAX_IN_MEMORY_BUCKETS,
  resetInMemoryRateLimitsForTests,
} from "@/lib/security/rate-limit";

const TEST_SECRET = "wave28-test-invite-signing-secret";

function signRawPayload(payloadB64: string, secret = TEST_SECRET): string {
  const sig = createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

describe("invite-token security edge cases", () => {
  it("rejects non-canonical padded base64url payloads even with a valid HMAC", () => {
    const json = JSON.stringify({ g: "grp_1", s: "trip", v: 1, iat: 1_000 });
    const paddedB64 = `${Buffer.from(json, "utf8").toString("base64url")}=`;
    const token = signRawPayload(paddedB64);

    const result = verifySignedInviteToken({
      token,
      expectedSlug: "trip",
      nowMs: 1_500,
      secret: TEST_SECRET,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("MALFORMED_TOKEN");
    }
  });

  it("rejects base64url payloads with invalid mod-4 length 1", () => {
    const token = signRawPayload("abcde");
    const result = verifySignedInviteToken({
      token,
      expectedSlug: "trip",
      nowMs: 1_500,
      secret: TEST_SECRET,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("MALFORMED_TOKEN");
    }
  });

  it("rejects non-numeric or array payloads with valid HMAC", () => {
    const badExpB64 = Buffer.from(
      JSON.stringify({ g: "grp_1", s: "trip", v: 1, iat: 1_000, exp: "9999" }),
      "utf8",
    ).toString("base64url");
    const badExpResult = verifySignedInviteToken({
      token: signRawPayload(badExpB64),
      expectedSlug: "trip",
      nowMs: 1_500,
      secret: TEST_SECRET,
    });
    expect(badExpResult.ok).toBe(false);
    if (!badExpResult.ok) {
      expect(badExpResult.code).toBe("MALFORMED_TOKEN");
    }

    const arrayB64 = Buffer.from(JSON.stringify([]), "utf8").toString(
      "base64url",
    );
    const arrayResult = verifySignedInviteToken({
      token: signRawPayload(arrayB64),
      expectedSlug: "trip",
      nowMs: 1_500,
      secret: TEST_SECRET,
    });
    expect(arrayResult.ok).toBe(false);
    if (!arrayResult.ok) {
      expect(arrayResult.code).toBe("MALFORMED_TOKEN");
    }
  });

  it("enforces exact expiration boundary at nowMs === exp and maxAgeMs", () => {
    const tokenWithExp = createSignedInviteToken({
      groupId: "grp_1",
      slug: "trip",
      version: 1,
      issuedAtMs: 1_000,
      expiresInMs: 5_000,
      secret: TEST_SECRET,
    });

    expect(
      verifySignedInviteToken({
        token: tokenWithExp,
        expectedSlug: "trip",
        nowMs: 6_000,
        secret: TEST_SECRET,
      }).ok,
    ).toBe(true);

    const pastExp = verifySignedInviteToken({
      token: tokenWithExp,
      expectedSlug: "trip",
      nowMs: 6_001,
      secret: TEST_SECRET,
    });
    expect(pastExp.ok).toBe(false);
    if (!pastExp.ok) {
      expect(pastExp.code).toBe("EXPIRED");
    }

    const tokenWithoutExp = createSignedInviteToken({
      groupId: "grp_1",
      slug: "trip",
      version: 1,
      issuedAtMs: 1_000,
      secret: TEST_SECRET,
    });

    expect(
      verifySignedInviteToken({
        token: tokenWithoutExp,
        expectedSlug: "trip",
        nowMs: 6_000,
        maxAgeMs: 5_000,
        secret: TEST_SECRET,
      }).ok,
    ).toBe(true);

    const pastMaxAge = verifySignedInviteToken({
      token: tokenWithoutExp,
      expectedSlug: "trip",
      nowMs: 6_001,
      maxAgeMs: 5_000,
      secret: TEST_SECRET,
    });
    expect(pastMaxAge.ok).toBe(false);
    if (!pastMaxAge.ok) {
      expect(pastMaxAge.code).toBe("EXPIRED");
    }
  });

  it("does not fail open when nowMs is NaN and rejects NaN issuedAtMs on creation", () => {
    expect(() =>
      createSignedInviteToken({
        groupId: "grp_1",
        slug: "trip",
        version: 1,
        issuedAtMs: Number.NaN,
        secret: TEST_SECRET,
      }),
    ).toThrow(ValidationDomainError);

    const expiredToken = createSignedInviteToken({
      groupId: "grp_1",
      slug: "trip",
      version: 1,
      issuedAtMs: 1_000,
      expiresInMs: 1_000,
      secret: TEST_SECRET,
    });

    const result = verifySignedInviteToken({
      token: expiredToken,
      expectedSlug: "trip",
      nowMs: Number.NaN,
      secret: TEST_SECRET,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("EXPIRED");
    }
  });
});

describe("rate-limit security edge cases", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
  });

  it("normalizes key casing and surrounding whitespace into a single bucket", async () => {
    const first = await checkRateLimit({
      key: "  Auth:User@Example.com  ",
      limit: 2,
      windowSeconds: 60,
      nowMs: 10_000,
    });
    const second = await checkRateLimit({
      key: "auth:user@example.com",
      limit: 2,
      windowSeconds: 60,
      nowMs: 10_500,
    });
    const third = await checkRateLimit({
      key: "AUTH:USER@EXAMPLE.COM",
      limit: 2,
      windowSeconds: 60,
      nowMs: 11_000,
    });

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
  });

  it("truncates fractional windowSeconds consistently", async () => {
    await checkRateLimit({
      key: "frac-window",
      limit: 1,
      windowSeconds: 10.9,
      nowMs: 1_000,
    });

    const blocked = await checkRateLimit({
      key: "frac-window",
      limit: 1,
      windowSeconds: 10.9,
      nowMs: 10_999,
    });
    expect(blocked.allowed).toBe(false);

    const allowed = await checkRateLimit({
      key: "frac-window",
      limit: 1,
      windowSeconds: 10.9,
      nowMs: 11_000,
    });
    expect(allowed.allowed).toBe(true);
  });

  it("preserves actively rate-limited buckets during LRU eviction", async () => {
    const hotKey = "attacker:192.0.2.1";
    await checkRateLimit({
      key: hotKey,
      limit: 1,
      windowSeconds: 60,
      nowMs: 1_000,
    });

    for (let i = 0; i < MAX_IN_MEMORY_BUCKETS - 1; i += 1) {
      await checkRateLimit({
        key: `filler:${i}`,
        limit: 5,
        windowSeconds: 60,
        nowMs: 1_000,
      });
    }

    const blockedBeforeFlood = await checkRateLimit({
      key: hotKey,
      limit: 1,
      windowSeconds: 60,
      nowMs: 2_000,
    });
    expect(blockedBeforeFlood.allowed).toBe(false);

    await checkRateLimit({
      key: "overflow-key",
      limit: 5,
      windowSeconds: 60,
      nowMs: 2_000,
    });

    const stillBlocked = await checkRateLimit({
      key: hotKey,
      limit: 1,
      windowSeconds: 60,
      nowMs: 2_500,
    });
    expect(stillBlocked.allowed).toBe(false);
  });
});

describe("auth guards edge cases", () => {
  it("treats whitespace-only Supabase env vars as unconfigured", () => {
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    try {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "   ";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      expect(hasSupabaseEnv()).toBe(false);

      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "  ";
      expect(hasSupabaseEnv()).toBe(false);

      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      expect(hasSupabaseEnv()).toBe(true);
    } finally {
      if (prevUrl === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      } else {
        process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      }
      if (prevKey === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      } else {
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevKey;
      }
    }
  });

  it("propagates RecordNotFoundError in assertActiveGroupMember", async () => {
    await expect(
      assertActiveGroupMember(
        async () => "user_1",
        async () => {
          throw new RecordNotFoundError({ resource: "group_member" });
        },
        "GROUP_MEMBER_REQUIRED",
      ),
    ).rejects.toThrow(RecordNotFoundError);
  });

  it("rejects blank userId before loading membership and propagates unexpected errors", async () => {
    let called = false;
    await expect(
      assertActiveGroupMember(
        async () => "   ",
        async () => {
          called = true;
          return { status: "ACTIVE" };
        },
      ),
    ).rejects.toThrow(AccessDeniedError);
    expect(called).toBe(false);

    await expect(
      assertActiveGroupMember(
        async () => "user_1",
        async () => {
          throw new DatabaseOperationError({ operation: "select" });
        },
      ),
    ).rejects.toThrow(DatabaseOperationError);
  });

  it("enforces ACTIVE ADMIN membership in assertActiveGroupAdmin", async () => {
    await expect(
      assertActiveGroupAdmin(async () => ({ status: "ACTIVE", role: "ADMIN" })),
    ).resolves.toBeUndefined();

    await expect(
      assertActiveGroupAdmin(async () => ({
        status: "ACTIVE",
        role: "MEMBER",
      })),
    ).rejects.toThrow(AccessDeniedError);

    await expect(
      assertActiveGroupAdmin(async () => {
        throw new RecordNotFoundError();
      }),
    ).rejects.toThrow(AccessDeniedError);
  });
});
