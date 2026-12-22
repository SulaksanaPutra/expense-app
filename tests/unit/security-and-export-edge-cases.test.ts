import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ReportExecutionDataResource } from "@/dto/reports";
import { ValidationDomainError } from "@/lib/errors";
import {
  createSignedInviteToken,
  verifySignedInviteToken,
} from "@/lib/security/invite-token";
import {
  checkRateLimit,
  resetInMemoryRateLimitsForTests,
} from "@/lib/security/rate-limit";
import {
  serializeDynamicReportCsv,
  serializeExpensesReportCsv,
  type ReportExportRowInput,
} from "@/utils/export";
import { DEFAULT_AUTH_REDIRECT, sanitizeRedirectPath } from "@/utils/url-state";

const TEST_SIGNING_SECRET = "unit-test-invite-secret-do-not-use-in-prod";
const BASE_NOW_MS = 1_765_790_000_000;

function signRawPayload(payloadB64: string, secret: string): string {
  const sig = createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

function flipChar(input: string, index: number): string {
  const original = input[index];
  const replacement = original === "A" ? "B" : "A";
  return `${input.slice(0, index)}${replacement}${input.slice(index + 1)}`;
}

function makeExpenseRow(
  overrides: Partial<ReportExportRowInput> = {},
): ReportExportRowInput {
  return {
    id: "exp-1",
    groupName: "Apartment 4B",
    expenseDate: "2026-12-15T08:00:00.000Z",
    description: "Groceries",
    category: "Food",
    payer: { fullName: "Alice" },
    amountCents: 2550,
    currency: "USD",
    splitMethod: "EQUAL",
    isLocked: false,
    ...overrides,
  };
}

describe("invite-token security edge cases", () => {
  it("verifies a valid signed token and enforces exact expiration boundary", () => {
    const expiresInMs = 60_000;
    const token = createSignedInviteToken({
      groupId: "grp-123",
      slug: "apartment-4b",
      version: 2,
      issuedAtMs: BASE_NOW_MS,
      expiresInMs,
      secret: TEST_SIGNING_SECRET,
    });

    const atExactBoundary = verifySignedInviteToken({
      token,
      expectedSlug: "apartment-4b",
      currentVersion: 2,
      nowMs: BASE_NOW_MS + expiresInMs,
      secret: TEST_SIGNING_SECRET,
    });
    expect(atExactBoundary).toEqual({
      ok: true,
      payload: {
        g: "grp-123",
        s: "apartment-4b",
        v: 2,
        iat: BASE_NOW_MS,
        exp: BASE_NOW_MS + expiresInMs,
      },
    });

    const oneMsPastExpiry = verifySignedInviteToken({
      token,
      expectedSlug: "apartment-4b",
      currentVersion: 2,
      nowMs: BASE_NOW_MS + expiresInMs + 1,
      secret: TEST_SIGNING_SECRET,
    });
    expect(oneMsPastExpiry.ok).toBe(false);
    if (!oneMsPastExpiry.ok) {
      expect(oneMsPastExpiry.code).toBe("EXPIRED");
    }
  });

  it("enforces maxAgeMs fallback when token has no explicit exp claim", () => {
    const token = createSignedInviteToken({
      groupId: "grp-123",
      slug: "apartment-4b",
      version: 1,
      issuedAtMs: BASE_NOW_MS,
      secret: TEST_SIGNING_SECRET,
    });

    const maxAgeMs = 14 * 24 * 60 * 60 * 1000;
    const stillValid = verifySignedInviteToken({
      token,
      expectedSlug: "apartment-4b",
      currentVersion: 1,
      nowMs: BASE_NOW_MS + maxAgeMs,
      maxAgeMs,
      secret: TEST_SIGNING_SECRET,
    });
    expect(stillValid.ok).toBe(true);

    const expired = verifySignedInviteToken({
      token,
      expectedSlug: "apartment-4b",
      currentVersion: 1,
      nowMs: BASE_NOW_MS + maxAgeMs + 1,
      maxAgeMs,
      secret: TEST_SIGNING_SECRET,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.code).toBe("EXPIRED");
    }
  });

  it("rejects invalid creation parameters with ValidationDomainError", () => {
    expect(() =>
      createSignedInviteToken({
        groupId: "",
        slug: "apartment-4b",
        version: 1,
        secret: TEST_SIGNING_SECRET,
      }),
    ).toThrow(ValidationDomainError);

    expect(() =>
      createSignedInviteToken({
        groupId: "grp-1",
        slug: "",
        version: 1,
        secret: TEST_SIGNING_SECRET,
      }),
    ).toThrow(ValidationDomainError);

    expect(() =>
      createSignedInviteToken({
        groupId: "grp-1",
        slug: "apartment-4b",
        version: 0,
        secret: TEST_SIGNING_SECRET,
      }),
    ).toThrow(ValidationDomainError);

    expect(() =>
      createSignedInviteToken({
        groupId: "grp-1",
        slug: "apartment-4b",
        version: Number.NaN,
        secret: TEST_SIGNING_SECRET,
      }),
    ).toThrow(ValidationDomainError);
  });

  it("rejects missing, blank, and malformed dot-segment tokens", () => {
    for (const missing of [null, undefined, "", "   "]) {
      const result = verifySignedInviteToken({
        token: missing,
        expectedSlug: "apartment-4b",
        secret: TEST_SIGNING_SECRET,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("MISSING_TOKEN");
      }
    }

    for (const malformed of [
      "nodotatall",
      ".leadingdot",
      "trailingdot.",
      "a.b.c",
      "..",
    ]) {
      const result = verifySignedInviteToken({
        token: malformed,
        expectedSlug: "apartment-4b",
        secret: TEST_SIGNING_SECRET,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("MALFORMED_TOKEN");
      }
    }
  });

  it("detects signature tampering (flipped bytes, truncation, extension, wrong secret)", () => {
    const token = createSignedInviteToken({
      groupId: "grp-123",
      slug: "apartment-4b",
      version: 1,
      issuedAtMs: BASE_NOW_MS,
      expiresInMs: 60_000,
      secret: TEST_SIGNING_SECRET,
    });
    const [payloadB64, sigB64] = token.split(".");

    const tamperedTokens = [
      `${payloadB64}.${flipChar(sigB64, 0)}`,
      `${payloadB64}.${flipChar(sigB64, Math.floor(sigB64.length / 2))}`,
      `${payloadB64}.${flipChar(sigB64, sigB64.length - 1)}`,
      `${payloadB64}.${sigB64.slice(0, -1)}`,
      `${payloadB64}.${sigB64}A`,
    ];

    for (const tampered of tamperedTokens) {
      const result = verifySignedInviteToken({
        token: tampered,
        expectedSlug: "apartment-4b",
        nowMs: BASE_NOW_MS,
        secret: TEST_SIGNING_SECRET,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("INVALID_SIGNATURE");
      }
    }

    const wrongSecret = verifySignedInviteToken({
      token,
      expectedSlug: "apartment-4b",
      nowMs: BASE_NOW_MS,
      secret: "different-signing-secret",
    });
    expect(wrongSecret.ok).toBe(false);
    if (!wrongSecret.ok) {
      expect(wrongSecret.code).toBe("INVALID_SIGNATURE");
    }
  });

  it("detects altered payload bytes and swapped payloads reusing an old signature", () => {
    const token = createSignedInviteToken({
      groupId: "grp-123",
      slug: "apartment-4b",
      version: 1,
      issuedAtMs: BASE_NOW_MS,
      expiresInMs: 60_000,
      secret: TEST_SIGNING_SECRET,
    });
    const [payloadB64, sigB64] = token.split(".");

    const mutatedPayload = `${flipChar(payloadB64, 4)}.${sigB64}`;
    const mutatedRes = verifySignedInviteToken({
      token: mutatedPayload,
      expectedSlug: "apartment-4b",
      nowMs: BASE_NOW_MS,
      secret: TEST_SIGNING_SECRET,
    });
    expect(mutatedRes.ok).toBe(false);
    if (!mutatedRes.ok) {
      expect(mutatedRes.code).toBe("INVALID_SIGNATURE");
    }

    const forgedPayloadB64 = Buffer.from(
      JSON.stringify({
        g: "grp-admin",
        s: "apartment-4b",
        v: 99,
        iat: BASE_NOW_MS,
      }),
      "utf8",
    ).toString("base64url");
    const forgedRes = verifySignedInviteToken({
      token: `${forgedPayloadB64}.${sigB64}`,
      expectedSlug: "apartment-4b",
      nowMs: BASE_NOW_MS,
      secret: TEST_SIGNING_SECRET,
    });
    expect(forgedRes.ok).toBe(false);
    if (!forgedRes.ok) {
      expect(forgedRes.code).toBe("INVALID_SIGNATURE");
    }
  });

  it("rejects signed tokens with malformed base64/JSON or missing claims", () => {
    const badPayloads = [
      "not-valid-json-bytes",
      Buffer.from("null", "utf8").toString("base64url"),
      Buffer.from("42", "utf8").toString("base64url"),
      Buffer.from(JSON.stringify({ g: "grp-1", s: "slug" }), "utf8").toString(
        "base64url",
      ),
      Buffer.from(
        JSON.stringify({ g: "grp-1", s: "slug", v: 0, iat: BASE_NOW_MS }),
        "utf8",
      ).toString("base64url"),
    ];

    for (const payloadB64 of badPayloads) {
      const signed = signRawPayload(payloadB64, TEST_SIGNING_SECRET);
      const res = verifySignedInviteToken({
        token: signed,
        expectedSlug: "slug",
        nowMs: BASE_NOW_MS,
        secret: TEST_SIGNING_SECRET,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("MALFORMED_TOKEN");
      }
    }
  });

  it("rejects slug mismatches and revoked version mismatches", () => {
    const token = createSignedInviteToken({
      groupId: "grp-123",
      slug: "apartment-4b",
      version: 2,
      issuedAtMs: BASE_NOW_MS,
      expiresInMs: 60_000,
      secret: TEST_SIGNING_SECRET,
    });

    const wrongSlug = verifySignedInviteToken({
      token,
      expectedSlug: "other-group",
      currentVersion: 2,
      nowMs: BASE_NOW_MS,
      secret: TEST_SIGNING_SECRET,
    });
    expect(wrongSlug.ok).toBe(false);
    if (!wrongSlug.ok) {
      expect(wrongSlug.code).toBe("MISMATCHED_SLUG");
    }

    const revoked = verifySignedInviteToken({
      token,
      expectedSlug: "apartment-4b",
      currentVersion: 3,
      nowMs: BASE_NOW_MS,
      secret: TEST_SIGNING_SECRET,
    });
    expect(revoked.ok).toBe(false);
    if (!revoked.ok) {
      expect(revoked.code).toBe("REVOKED");
    }
  });
});

describe("rate-limit boundary conditions", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
  });

  afterEach(() => {
    resetInMemoryRateLimitsForTests();
  });

  it("enforces exact limit threshold and blocks on limit + 1", async () => {
    const key = "unit:threshold";
    const first = await checkRateLimit({
      key,
      limit: 3,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });
    const second = await checkRateLimit({
      key,
      limit: 3,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });
    const third = await checkRateLimit({
      key,
      limit: 3,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });
    const fourth = await checkRateLimit({
      key,
      limit: 3,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });

    expect(first).toEqual({
      allowed: true,
      remaining: 2,
      retryAfterSeconds: 0,
      backend: "memory",
      degraded: false,
    });
    expect(second).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
      backend: "memory",
      degraded: false,
    });
    expect(third).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
      backend: "memory",
      degraded: false,
    });
    expect(fourth).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 60,
      backend: "memory",
      degraded: false,
    });
  });

  it("resets sliding window at exact expiration boundary", async () => {
    const key = "unit:sliding-window";
    await checkRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });
    await checkRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS + 10_000,
    });

    const blockedMidWindow = await checkRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS + 20_000,
    });
    expect(blockedMidWindow).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 40,
      backend: "memory",
      degraded: false,
    });

    const blockedOneMsEarly = await checkRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS + 59_999,
    });
    expect(blockedOneMsEarly).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 1,
      backend: "memory",
      degraded: false,
    });

    const allowedAtExactExpiry = await checkRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS + 60_000,
    });
    expect(allowedAtExactExpiry).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
      backend: "memory",
      degraded: false,
    });

    const blockedAgainUntilSecondHitExpires = await checkRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS + 60_500,
    });
    expect(blockedAgainUntilSecondHitExpires).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 10,
      backend: "memory",
      degraded: false,
    });
  });

  it("isolates distinct keys and clears state via resetInMemoryRateLimitsForTests", async () => {
    await checkRateLimit({
      key: "unit:key-a",
      limit: 1,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });

    const keyABlocked = await checkRateLimit({
      key: "unit:key-a",
      limit: 1,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });
    expect(keyABlocked.allowed).toBe(false);

    const keyBAllowed = await checkRateLimit({
      key: "unit:key-b",
      limit: 1,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });
    expect(keyBAllowed).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
      backend: "memory",
      degraded: false,
    });

    resetInMemoryRateLimitsForTests();

    const keyAAfterReset = await checkRateLimit({
      key: "unit:key-a",
      limit: 1,
      windowSeconds: 60,
      nowMs: BASE_NOW_MS,
    });
    expect(keyAAfterReset).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
      backend: "memory",
      degraded: false,
    });
  });

  it("fails closed with safe floor of 1 for non-positive or NaN limit/window values", async () => {
    const first = await checkRateLimit({
      key: "unit:nan-params",
      limit: Number.NaN,
      windowSeconds: Number.NaN,
      nowMs: BASE_NOW_MS,
    });
    expect(first).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
      backend: "memory",
      degraded: false,
    });

    const second = await checkRateLimit({
      key: "unit:nan-params",
      limit: Number.NaN,
      windowSeconds: Number.NaN,
      nowMs: BASE_NOW_MS,
    });
    expect(second).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 1,
      backend: "memory",
      degraded: false,
    });
  });
});

describe("CSV export formula-injection protection and sanitization helpers", () => {
  it("neutralizes all formula-injection trigger prefixes in serializeExpensesReportCsv", () => {
    const payloads: Array<{ input: string; expectedCell: string }> = [
      { input: "=SUM(A1:A2)", expectedCell: "'=SUM(A1:A2)" },
      { input: "+1+1", expectedCell: "'+1+1" },
      { input: "-2+3", expectedCell: "'-2+3" },
      { input: "@SUM(1+1)", expectedCell: "'@SUM(1+1)" },
      { input: "|calc", expectedCell: "'|calc" },
      { input: "\t=1+1", expectedCell: "'\t=1+1" },
      { input: "\r=1+1", expectedCell: '"\'\r=1+1"' },
      { input: "\n=1+1", expectedCell: '"\'\n=1+1"' },
      { input: "  =1+1", expectedCell: "'  =1+1" },
    ];

    for (const { input, expectedCell } of payloads) {
      const csv = serializeExpensesReportCsv([
        makeExpenseRow({ description: input }),
      ]);
      const expectedRow = `exp-1,Apartment 4B,2026-12-15,${expectedCell},Food,Alice,25.50,USD,EQUAL,No`;
      expect(csv).toBe(
        `ID,Group,Date,Description,Category,Paid By,Amount,Currency,Split Method,Locked\n${expectedRow}\n`,
      );
    }
  });

  it("escapes embedded quotes, commas, and newlines while neutralizing combined formula payloads", () => {
    const csv = serializeExpensesReportCsv([
      makeExpenseRow({
        description: '=HYPERLINK("http://evil.example","Click")',
        category: 'Food, "Organic"\nLocal',
        payer: { fullName: 'Bob "The Builder"' },
      }),
    ]);

    expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"",""Click"")"`);
    expect(csv).toContain(`"Food, ""Organic""\nLocal"`);
    expect(csv).toContain(`"Bob ""The Builder"""`);
  });

  it("neutralizes formula injection in dynamic report headers, cells, and resolved entity labels", () => {
    const columns: ReportExecutionDataResource["columns"] = [
      {
        key: "paidById",
        label: "=HeaderFormula()",
        type: "STRING",
        sortable: false,
        entityType: "USER",
      },
      {
        key: "description",
        label: "Description",
        type: "STRING",
        sortable: true,
      },
      {
        key: "amountCents",
        label: "Amount",
        type: "MONEY",
        sortable: true,
      },
      {
        key: "lockState",
        label: "Lock",
        type: "BADGE",
        sortable: false,
      },
    ];

    const rows: ReportExecutionDataResource["rows"] = [
      {
        rowKey: "r-1",
        paidById: "usr-1",
        description: "@CMD|' /C calc'!A0",
        amountCents: 1250,
        currency: "USD",
        lockState: "ALL_LOCKED",
      },
    ];

    const entities: ReportExecutionDataResource["entities"] = [
      {
        entityType: "USER",
        id: "usr-1",
        label: '+Evil, "User"',
        secondaryLabel: null,
        avatarUrl: null,
      },
    ];

    const csv = serializeDynamicReportCsv({ columns, rows, entities });
    expect(csv).toBe(
      `'=HeaderFormula(),Description,Amount,Lock\n"'+Evil, ""User""",'@CMD|' /C calc'!A0,12.50 USD,Locked\n`,
    );
  });

  it("blocks open-redirect payloads including dot-segment protocol-relative bypasses in sanitizeRedirectPath", () => {
    expect(sanitizeRedirectPath("/dashboard?group=grp-1#top")).toBe(
      "/dashboard?group=grp-1#top",
    );
    expect(sanitizeRedirectPath("/groups/apartment-4b")).toBe(
      "/groups/apartment-4b",
    );

    const maliciousPaths: Array<string | null | undefined> = [
      null,
      undefined,
      "",
      "   ",
      "https://evil.example/phish",
      "javascript:alert(1)",
      "//evil.example/phish",
      "/\\evil.example/phish",
      "/..//evil.example/phish",
      "/.//evil.example/phish",
      "/dashboard\r\nSet-Cookie: session=evil",
      "/dashboard\u0000",
      "/login",
      "/login?next=/dashboard",
      "/auth/callback?code=123",
    ];

    for (const candidate of maliciousPaths) {
      expect(sanitizeRedirectPath(candidate)).toBe(DEFAULT_AUTH_REDIRECT);
    }
  });
});
