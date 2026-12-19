import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DatabaseOperationError,
  DomainConflictError,
  ERROR_DETAIL_CODES,
  UnauthenticatedError,
  ValidationDomainError,
} from "@/lib/errors";
import {
  COMMON_SESSION_BROWSER,
  COMMON_SESSION_DEVICE_LABEL,
  COMMON_SESSION_HARDWARE,
  COMMON_SESSION_ID,
  COMMON_SESSION_LOG_EVENT,
  COMMON_SESSION_OS,
  COMMON_SSO_LABEL,
  COMMON_SSO_STATUS_LABEL,
  DEVICE_TYPE,
  OAUTH_PROVIDER,
  RECEIPT_CONSTANTS,
  RECEIPT_ERROR_CODES,
  SESSION_REVOKE_SCOPE,
} from "@/types";

const { getClientMock, createReceiptSignedUrlMock, uploadReceiptObjectMock } =
  vi.hoisted(() => ({
    getClientMock: vi.fn(),
    createReceiptSignedUrlMock: vi.fn(),
    uploadReceiptObjectMock: vi.fn(),
  }));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
  },
}));

vi.mock("@/lib/supabase/storage", () => ({
  createReceiptSignedUrl: createReceiptSignedUrlMock,
  uploadReceiptObject: uploadReceiptObjectMock,
}));

import { receiptsService } from "@/services/receipts.service";
import { securitySessionsService } from "@/services/security-sessions.service";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString(
    "base64url",
  );
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function makeAuthSupabase(
  overrides: {
    getUser?: ReturnType<typeof vi.fn>;
    getSession?: ReturnType<typeof vi.fn>;
    signOut?: ReturnType<typeof vi.fn>;
  } = {},
) {
  return {
    auth: {
      getUser:
        overrides.getUser ??
        vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email: "alice@example.com",
              app_metadata: {},
              identities: [],
            },
          },
          error: null,
        }),
      getSession:
        overrides.getSession ??
        vi.fn().mockResolvedValue({
          data: { session: null },
          error: null,
        }),
      signOut: overrides.signOut ?? vi.fn().mockResolvedValue({ error: null }),
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("securitySessionsService mutation coverage", () => {
  it("enforces authentication and userId ownership on listByUser and revoke", async () => {
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getUser: vi
          .fn()
          .mockResolvedValue({ data: { user: null }, error: null }),
      }),
    );
    await expect(securitySessionsService.listByUser(USER_ID)).rejects.toThrow(
      UnauthenticatedError,
    );

    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: USER_ID } },
          error: { message: "expired" },
        }),
      }),
    );
    await expect(securitySessionsService.listByUser(USER_ID)).rejects.toThrow(
      UnauthenticatedError,
    );

    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: OTHER_USER_ID } },
          error: null,
        }),
      }),
    );
    await expect(
      securitySessionsService.listByUser(USER_ID),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.SESSION_ACCESS_DENIED },
    });
  });

  it("extracts session_id from valid JWT, falls back on malformed/blank tokens, and logs decode failure", async () => {
    const stderrSpy = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getSession: vi.fn().mockResolvedValue({
          data: {
            session: { access_token: makeJwt({ session_id: "  sess-42  " }) },
          },
        }),
      }),
    );
    const valid = await securitySessionsService.listByUser(USER_ID);
    expect(valid.sessions[0]?.id).toBe("sess-42");

    // 2-part JWT (header.payload without signature segment) still decodes session_id
    const twoPartToken = makeJwt({ session_id: "sess-2part" })
      .split(".")
      .slice(0, 2)
      .join(".");
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: twoPartToken } },
        }),
      }),
    );
    const twoPart = await securitySessionsService.listByUser(USER_ID);
    expect(twoPart.sessions[0]?.id).toBe("sess-2part");

    // Malformed JWT payload triggers catch + stderr log + fallback ID
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: "header.%%%not-json%%%.sig" } },
        }),
      }),
    );
    const badJson = await securitySessionsService.listByUser(USER_ID);
    expect(badJson.sessions[0]?.id).toBe(
      COMMON_SESSION_ID.CURRENT_PREFIX + USER_ID.slice(0, 8),
    );
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining(COMMON_SESSION_LOG_EVENT.DECODE_TOKEN_FAILED),
    );

    // Single-part token (no dot) and blank session_id both use fallback ID
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: "nodot" } },
        }),
      }),
    );
    const noDot = await securitySessionsService.listByUser(USER_ID);
    expect(noDot.sessions[0]?.id).toBe(
      COMMON_SESSION_ID.CURRENT_PREFIX + USER_ID.slice(0, 8),
    );

    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: makeJwt({ session_id: "   " }) } },
        }),
      }),
    );
    const blankSid = await securitySessionsService.listByUser(USER_ID);
    expect(blankSid.sessions[0]?.id).toBe(
      COMMON_SESSION_ID.CURRENT_PREFIX + USER_ID.slice(0, 8),
    );
  });

  it("parses all OS, hardware, browser, IP, and location combinations in buildCurrentDeviceSession", async () => {
    const cases: Array<{
      ua: string | null;
      ip?: string | null;
      loc?: string | null;
      expected: {
        os: string;
        browser: string;
        deviceType: string;
        deviceLabel: string;
        ipAddress: string;
        location: string;
      };
    }> = [
      {
        ua: "   ",
        ip: null,
        loc: null,
        expected: {
          os: COMMON_SESSION_OS.UNKNOWN,
          browser: COMMON_SESSION_BROWSER.DEFAULT,
          deviceType: DEVICE_TYPE.DESKTOP,
          deviceLabel: COMMON_SESSION_DEVICE_LABEL.DEFAULT_CURRENT,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
      {
        ua: null,
        ip: null,
        loc: null,
        expected: {
          os: COMMON_SESSION_OS.UNKNOWN,
          browser: COMMON_SESSION_BROWSER.DEFAULT,
          deviceType: DEVICE_TYPE.DESKTOP,
          deviceLabel: COMMON_SESSION_DEVICE_LABEL.DEFAULT_CURRENT,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
      {
        ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Safari/604.1",
        ip: " 203.0.113.10 , 10.0.0.1 ",
        loc: "  Tokyo, JP  ",
        expected: {
          os: COMMON_SESSION_OS.IOS,
          browser: COMMON_SESSION_BROWSER.SAFARI_MOBILE,
          deviceType: DEVICE_TYPE.MOBILE,
          deviceLabel: `${COMMON_SESSION_HARDWARE.IPHONE} · ${COMMON_SESSION_BROWSER.SAFARI_MOBILE}`,
          ipAddress: "203.0.113.10",
          location: "Tokyo, JP",
        },
      },
      {
        ua: "Mozilla/5.0 (iPad; CPU OS 17_0) CriOS/120.0",
        expected: {
          os: COMMON_SESSION_OS.IPADOS,
          browser: COMMON_SESSION_BROWSER.CHROME,
          deviceType: DEVICE_TYPE.MOBILE,
          deviceLabel: `${COMMON_SESSION_HARDWARE.IPAD} · ${COMMON_SESSION_BROWSER.CHROME}`,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
      {
        ua: "Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile",
        expected: {
          os: COMMON_SESSION_OS.ANDROID,
          browser: COMMON_SESSION_BROWSER.CHROME,
          deviceType: DEVICE_TYPE.MOBILE,
          deviceLabel: `${COMMON_SESSION_HARDWARE.ANDROID_DEVICE} · ${COMMON_SESSION_BROWSER.CHROME}`,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
      {
        ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1",
        expected: {
          os: COMMON_SESSION_OS.MACOS,
          browser: COMMON_SESSION_BROWSER.SAFARI,
          deviceType: DEVICE_TYPE.DESKTOP,
          deviceLabel: `${COMMON_SESSION_HARDWARE.MAC} · ${COMMON_SESSION_BROWSER.SAFARI} (${COMMON_SESSION_OS.MACOS})`,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
      {
        ua: "Mozilla/5.0 (Windows NT 10.0; Win64) Edg/120.0",
        expected: {
          os: COMMON_SESSION_OS.WINDOWS,
          browser: COMMON_SESSION_BROWSER.EDGE,
          deviceType: DEVICE_TYPE.DESKTOP,
          deviceLabel: `${COMMON_SESSION_HARDWARE.WINDOWS_PC} · ${COMMON_SESSION_BROWSER.EDGE} (${COMMON_SESSION_OS.WINDOWS})`,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
      {
        ua: "Mozilla/5.0 (X11; Linux x86_64) Firefox/122.0",
        expected: {
          os: COMMON_SESSION_OS.LINUX,
          browser: COMMON_SESSION_BROWSER.FIREFOX,
          deviceType: DEVICE_TYPE.DESKTOP,
          deviceLabel: `${COMMON_SESSION_HARDWARE.LINUX_WORKSTATION} · ${COMMON_SESSION_BROWSER.FIREFOX} (${COMMON_SESSION_OS.LINUX})`,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
      {
        ua: "CustomClient/1.0",
        expected: {
          os: COMMON_SESSION_OS.DESKTOP,
          browser: COMMON_SESSION_BROWSER.DEFAULT,
          deviceType: DEVICE_TYPE.DESKTOP,
          deviceLabel: `${COMMON_SESSION_HARDWARE.DESKTOP} · ${COMMON_SESSION_BROWSER.DEFAULT} (${COMMON_SESSION_OS.DESKTOP})`,
          ipAddress: COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP,
          location: COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION,
        },
      },
    ];

    for (const c of cases) {
      getClientMock.mockResolvedValueOnce(makeAuthSupabase());
      const out = await securitySessionsService.listByUser(USER_ID, {
        userAgent: c.ua,
        ipAddress: c.ip,
        location: c.loc,
      });
      expect(out.sessions[0]).toMatchObject({
        ...c.expected,
        isCurrent: true,
      });
    }
  });

  it("detects Google SSO via primary provider, providers array, and identities, or reports Available", async () => {
    const userVariants = [
      {
        email: "a@example.com",
        app_metadata: { provider: OAUTH_PROVIDER.GOOGLE },
        identities: [],
        expected: true,
      },
      {
        email: "b@example.com",
        app_metadata: { providers: [123, OAUTH_PROVIDER.GOOGLE] },
        identities: [],
        expected: true,
      },
      {
        email: "c@example.com",
        app_metadata: {},
        identities: [{ provider: OAUTH_PROVIDER.GOOGLE }],
        expected: true,
      },
      {
        email: undefined,
        app_metadata: {},
        identities: [],
        expected: false,
      },
    ];

    for (const v of userVariants) {
      getClientMock.mockResolvedValueOnce(
        makeAuthSupabase({
          getUser: vi.fn().mockResolvedValue({
            data: { user: { id: USER_ID, ...v } },
            error: null,
          }),
        }),
      );
      const out = await securitySessionsService.listByUser(USER_ID);
      expect(out.sso).toEqual({
        googleConnected: v.expected,
        email: v.email ?? "",
        providerLabel: COMMON_SSO_LABEL.GOOGLE_WORKSPACE,
        statusLabel: v.expected
          ? COMMON_SSO_STATUS_LABEL.ACTIVE
          : COMMON_SSO_STATUS_LABEL.AVAILABLE,
        twoFactorEnforced: v.expected,
      });
      expect(out.passkeys).toEqual([]);
    }
  });

  it("revoke and revokeAllOthers validate scope/sessionId, map legacy sessionId, and handle signOut errors", async () => {
    // Missing both scope and sessionId -> ValidationDomainError
    getClientMock.mockResolvedValueOnce(makeAuthSupabase());
    await expect(
      securitySessionsService.revoke(USER_ID, { sessionId: "   " }),
    ).rejects.toThrow(ValidationDomainError);

    // Explicit LOCAL scope
    const signOutLocal = vi.fn().mockResolvedValue({ error: null });
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({ signOut: signOutLocal }),
    );
    const localOut = await securitySessionsService.revoke(USER_ID, {
      scope: SESSION_REVOKE_SCOPE.LOCAL,
    });
    expect(signOutLocal).toHaveBeenCalledWith({
      scope: SESSION_REVOKE_SCOPE.LOCAL,
    });
    expect(localOut).toEqual({
      scope: SESSION_REVOKE_SCOPE.LOCAL,
      signedOutLocal: true,
      sessions: [],
    });

    // Legacy sessionId matching current JWT session_id -> LOCAL
    const signOutMatch = vi.fn().mockResolvedValue({ error: null });
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        getSession: vi.fn().mockResolvedValue({
          data: {
            session: { access_token: makeJwt({ session_id: "sess-9" }) },
          },
        }),
        signOut: signOutMatch,
      }),
    );
    const matchOut = await securitySessionsService.revoke(USER_ID, {
      sessionId: " sess-9 ",
    });
    expect(signOutMatch).toHaveBeenCalledWith({
      scope: SESSION_REVOKE_SCOPE.LOCAL,
    });
    expect(matchOut.signedOutLocal).toBe(true);

    // Legacy sessionId matching fallback ID when no JWT -> LOCAL
    const signOutFallback = vi.fn().mockResolvedValue({ error: null });
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({ signOut: signOutFallback }),
    );
    const fallbackOut = await securitySessionsService.revoke(USER_ID, {
      sessionId: COMMON_SESSION_ID.CURRENT_PREFIX + USER_ID.slice(0, 8),
    });
    expect(signOutFallback).toHaveBeenCalledWith({
      scope: SESSION_REVOKE_SCOPE.LOCAL,
    });
    expect(fallbackOut.signedOutLocal).toBe(true);

    // Legacy sessionId not matching -> OTHERS
    const signOutOther = vi.fn().mockResolvedValue({ error: null });
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({ signOut: signOutOther }),
    );
    const otherOut = await securitySessionsService.revoke(USER_ID, {
      sessionId: "different-session",
    });
    expect(signOutOther).toHaveBeenCalledWith({
      scope: SESSION_REVOKE_SCOPE.OTHERS,
    });
    expect(otherOut.signedOutLocal).toBe(false);
    expect(otherOut.sessions).toHaveLength(1);

    // revokeAllOthers delegates with OTHERS scope
    const signOutAll = vi.fn().mockResolvedValue({ error: null });
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({ signOut: signOutAll }),
    );
    const allOut = await securitySessionsService.revokeAllOthers(USER_ID);
    expect(signOutAll).toHaveBeenCalledWith({
      scope: SESSION_REVOKE_SCOPE.OTHERS,
    });
    expect(allOut.scope).toBe(SESSION_REVOKE_SCOPE.OTHERS);

    // signOut error -> DatabaseOperationError
    getClientMock.mockResolvedValueOnce(
      makeAuthSupabase({
        signOut: vi.fn().mockResolvedValue({ error: { message: "boom" } }),
      }),
    );
    await expect(
      securitySessionsService.revoke(USER_ID, {
        scope: SESSION_REVOKE_SCOPE.OTHERS,
      }),
    ).rejects.toMatchObject({
      details: {
        code: ERROR_DETAIL_CODES.SESSION_REVOKE_FAILED,
        supabaseMessage: "boom",
      },
    });
  });
});

describe("receiptsService mutation coverage", () => {
  const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  const PNG_BYTES = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const GIF87_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]);
  const GIF89_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  const WEBP_BYTES = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  const HEIF_BYTES = new Uint8Array([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
  ]);

  function makeStorageSupabase(listImpl?: ReturnType<typeof vi.fn>) {
    return {
      storage: {
        from: vi.fn(() => (listImpl ? { list: listImpl } : {})),
      },
    };
  }

  it("getSignedUrl delegates to createReceiptSignedUrl with 60s TTL", async () => {
    const supabase = makeStorageSupabase();
    getClientMock.mockResolvedValueOnce(supabase);
    createReceiptSignedUrlMock.mockResolvedValueOnce("https://signed.test/r");

    const out = await receiptsService.getSignedUrl("u/g/file.png");
    expect(createReceiptSignedUrlMock).toHaveBeenCalledWith(
      supabase,
      RECEIPT_CONSTANTS.BUCKET,
      "u/g/file.png",
      60,
    );
    expect(out).toEqual({
      signedUrl: "https://signed.test/r",
      storagePath: "u/g/file.png",
      expiresInSeconds: 60,
    });
  });

  it("validates fileBytes, sizeBytes bounds, mime/extension rules, and max single file size", async () => {
    getClientMock.mockResolvedValue(makeStorageSupabase());

    await expect(
      receiptsService.upload(
        USER_ID,
        { fileName: "a.png", mimeType: "image/png", sizeBytes: 10 },
        undefined,
      ),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_FILE },
    });

    await expect(
      receiptsService.upload(
        USER_ID,
        { fileName: "a.png", mimeType: "image/png", sizeBytes: 10 },
        new Uint8Array([]),
      ),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_FILE },
    });

    for (const badSize of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        receiptsService.upload(
          USER_ID,
          { fileName: "a.png", mimeType: "image/png", sizeBytes: badSize },
          PNG_BYTES,
        ),
      ).rejects.toMatchObject({
        details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_FILE },
      });
    }

    // Disallowed extension even with valid mime
    await expect(
      receiptsService.upload(
        USER_ID,
        { fileName: "evil.svg", mimeType: "image/png", sizeBytes: 10 },
        PNG_BYTES,
      ),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_TYPE },
    });

    // Disallowed mime with valid extension
    await expect(
      receiptsService.upload(
        USER_ID,
        { fileName: "a.png", mimeType: "image/svg+xml", sizeBytes: 10 },
        PNG_BYTES,
      ),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_TYPE },
    });

    // No extension and empty mime -> rejected
    await expect(
      receiptsService.upload(
        USER_ID,
        { fileName: "noext", mimeType: "   ", sizeBytes: 10 },
        PNG_BYTES,
      ),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_TYPE },
    });

    // Exactly 25MB passes, 25MB + 1 fails
    const maxSingle = 25 * 1024 * 1024;
    await expect(
      receiptsService.upload(
        USER_ID,
        {
          fileName: "big.png",
          mimeType: "image/png",
          sizeBytes: maxSingle + 1,
        },
        PNG_BYTES,
      ),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.RECEIPT_TOO_LARGE },
    });

    uploadReceiptObjectMock.mockResolvedValue(undefined);
    const exactMax = await receiptsService.upload(
      USER_ID,
      { fileName: "ok.png", mimeType: "", sizeBytes: maxSingle },
      PNG_BYTES,
    );
    expect(exactMax.sizeBytes).toBe(maxSingle);
    expect(uploadReceiptObjectMock).toHaveBeenLastCalledWith(
      expect.anything(),
      RECEIPT_CONSTANTS.BUCKET,
      expect.stringContaining(
        `${USER_ID}/${RECEIPT_CONSTANTS.DEFAULT_GROUP_FOLDER}/`,
      ),
      expect.any(Buffer),
      RECEIPT_CONSTANTS.DEFAULT_MIME_TYPE,
    );
  });

  it("verifies every magic byte signature and rejects truncated or single-byte-corrupted headers", async () => {
    getClientMock.mockResolvedValue(makeStorageSupabase());
    uploadReceiptObjectMock.mockResolvedValue(undefined);

    const validSpecs: Array<{
      name: string;
      mime: string;
      bytes: Uint8Array;
      checkedIndices: number[];
      minLen: number;
    }> = [
      {
        name: "a.pdf",
        mime: "application/pdf",
        bytes: PDF_BYTES,
        checkedIndices: [0, 1, 2, 3, 4],
        minLen: 5,
      },
      {
        name: "a.png",
        mime: "image/png",
        bytes: PNG_BYTES,
        checkedIndices: [0, 1, 2, 3, 4, 5, 6, 7],
        minLen: 8,
      },
      {
        name: "a.jpg",
        mime: "image/jpeg",
        bytes: JPEG_BYTES,
        checkedIndices: [0, 1, 2],
        minLen: 3,
      },
      {
        name: "a.gif",
        mime: "image/gif",
        bytes: GIF87_BYTES,
        checkedIndices: [0, 1, 2, 3, 4, 5],
        minLen: 6,
      },
      {
        name: "b.gif",
        mime: "image/gif",
        bytes: GIF89_BYTES,
        checkedIndices: [4],
        minLen: 6,
      },
      {
        name: "a.webp",
        mime: "image/webp",
        bytes: WEBP_BYTES,
        checkedIndices: [0, 1, 2, 3, 8, 9, 10, 11],
        minLen: 12,
      },
      {
        name: "a.heic",
        mime: "image/heic",
        bytes: HEIF_BYTES,
        checkedIndices: [4, 5, 6, 7, 8, 9, 10, 11],
        minLen: 12,
      },
    ];

    for (const spec of validSpecs) {
      const ok = await receiptsService.upload(
        USER_ID,
        {
          fileName: spec.name,
          mimeType: spec.mime,
          sizeBytes: spec.bytes.length,
        },
        spec.bytes,
      );
      expect(ok.receiptUrl).toBe(
        `${RECEIPT_CONSTANTS.URL_SCHEME}${ok.storagePath}`,
      );

      // Truncated by 1 byte below minLen fails
      const truncated = spec.bytes.slice(0, spec.minLen - 1);
      await expect(
        receiptsService.upload(
          USER_ID,
          { fileName: spec.name, mimeType: spec.mime, sizeBytes: 10 },
          truncated,
        ),
      ).rejects.toMatchObject({
        details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_MAGIC_BYTES },
      });

      // Corrupting each checked byte fails
      for (const idx of spec.checkedIndices) {
        const corrupted = new Uint8Array(spec.bytes);
        corrupted[idx] = (corrupted[idx]! + 1) & 0xff;
        await expect(
          receiptsService.upload(
            USER_ID,
            { fileName: spec.name, mimeType: spec.mime, sizeBytes: 10 },
            corrupted,
          ),
        ).rejects.toMatchObject({
          details: { code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_MAGIC_BYTES },
        });
      }
    }
  });

  it("enforces 250MB user storage quota across direct + nested folders and sanitizes filenames", async () => {
    const maxQuota = 250 * 1024 * 1024;
    const listMock = vi.fn();
    getClientMock.mockResolvedValue(makeStorageSupabase(listMock));
    uploadReceiptObjectMock.mockResolvedValue(undefined);

    // Top-level list error -> DatabaseOperationError
    listMock.mockResolvedValueOnce({ data: null, error: { message: "io" } });
    await expect(
      receiptsService.upload(
        USER_ID,
        { fileName: "a.png", mimeType: "image/png", sizeBytes: 100 },
        PNG_BYTES,
      ),
    ).rejects.toThrow(DatabaseOperationError);

    // Direct + nested sum exceeds 250MB -> DomainConflictError
    listMock
      .mockResolvedValueOnce({
        data: [
          { name: "f1.png", metadata: { size: 100 * 1024 * 1024 } },
          { name: "badsize", metadata: { size: Number.NaN } },
          { name: "folder1", metadata: null },
          { name: "folder2", metadata: null },
        ],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ name: "nested.png", metadata: { size: 150 * 1024 * 1024 } }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { message: "ignored nested err" },
      });

    await expect(
      receiptsService.upload(
        USER_ID,
        { fileName: "over.png", mimeType: "image/png", sizeBytes: 1 },
        PNG_BYTES,
      ),
    ).rejects.toThrow(DomainConflictError);
    expect(listMock).toHaveBeenCalledWith(USER_ID, { limit: 1000 });
    expect(listMock).toHaveBeenCalledWith(`${USER_ID}/folder1`, {
      limit: 1000,
    });

    // Exactly at quota passes + sanitizes long filename + trims groupId
    listMock.mockResolvedValueOnce({
      data: [{ name: "f1.png", metadata: { size: maxQuota - 10 } }],
      error: null,
    });
    const longName = "x".repeat(90) + " @#.png";
    const ok = await receiptsService.upload(
      USER_ID,
      {
        fileName: longName,
        mimeType: "image/png",
        sizeBytes: 10,
        groupId: `  ${GROUP_ID}  `,
      },
      PNG_BYTES,
    );
    expect(ok.storagePath.startsWith(`${USER_ID}/${GROUP_ID}/`)).toBe(true);
    const filenamePart = ok.storagePath.split("/").pop()!.replace(/^\d+-/, "");
    expect(filenamePart).toHaveLength(80);
    expect(filenamePart.endsWith("___.png")).toBe(true);
  });
});
