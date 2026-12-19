import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DomainConflictError,
  RecordNotFoundError,
  ValidationError,
} from "@/lib/errors";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  RECEIPT_CONSTANTS,
  RECEIPT_ERROR_CODES,
  RESPONSE_FORMAT,
  type GroupMember,
} from "@/types";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  getSignedUrlMock,
  uploadMock,
  verifyReceiptUploadAccessMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  getSignedUrlMock: vi.fn(),
  uploadMock: vi.fn(),
  verifyReceiptUploadAccessMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { getByGroupAndUser: getByGroupAndUserMock },
}));

vi.mock("@/services/receipts.service", () => ({
  receiptsService: {
    getSignedUrl: getSignedUrlMock,
    upload: uploadMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    verifyReceiptUploadAccess: verifyReceiptUploadAccessMock,
  },
}));

import { receiptsController } from "@/controllers/receipts.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const TS = "2026-12-05T10:00:00.000Z";

function makeMember(overrides: Partial<GroupMember> = {}): GroupMember {
  return {
    group_id: GROUP_ID,
    user_id: USER_ID,
    role: MEMBER_ROLE.MEMBER,
    status: MEMBER_STATUS.ACTIVE,
    share_percentage: 50,
    share_units: 1,
    joined_at: TS,
    ...overrides,
  };
}

describe("receiptsController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue(makeMember());
    verifyReceiptUploadAccessMock.mockResolvedValue({
      groupStatus: GROUP_STATUS.ACTIVE,
      allowAnyMemberAddExpense: true,
    });
    getSignedUrlMock.mockResolvedValue({
      signedUrl: "https://storage.example.com/signed",
      storagePath: `${USER_ID}/${GROUP_ID}/bill.png`,
      expiresInSeconds: 300,
    });
    uploadMock.mockResolvedValue({
      receiptUrl: `${RECEIPT_CONSTANTS.URL_SCHEME}${USER_ID}/${GROUP_ID}/receipt.png`,
      storagePath: `${USER_ID}/${GROUP_ID}/receipt.png`,
      signedUrl: "https://storage.example.com/signed",
      mimeType: "image/png",
      sizeBytes: 9,
    });
  });

  it("fresh module import enforces strict UUID_REGEX anchors, lengths, and hex character classes", async () => {
    vi.resetModules();
    const { receiptsController: freshController } = await import(
      "@/controllers/receipts.controller"
    );

    // Valid hex UUID succeeds for non-owner active member
    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ status: MEMBER_STATUS.ACTIVE }),
    );
    await expect(
      freshController.getSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/bill.png`,
      }),
    ).resolves.toMatchObject({
      data: { signedUrl: "https://storage.example.com/signed" },
    });

    // Rejects leading/trailing junk and single-char segments
    for (const badGroupId of [
      `x${GROUP_ID}`,
      `${GROUP_ID}x`,
      "3-3333-4333-8333-333333333333",
      "33333333-3-4333-8333-333333333333",
      "33333333-3333-4-8333-333333333333",
      "33333333-3333-4333-8-333333333333",
      "33333333-3333-4333-8333-3",
    ]) {
      await expect(
        freshController.getSignedUrl({
          path: `${OTHER_USER_ID}/${badGroupId}/bill.png`,
        }),
      ).rejects.toMatchObject({
        details: { code: RECEIPT_ERROR_CODES.FORBIDDEN },
      });
    }
  });

  it("getSignedUrl() normalizes URL scheme and leading slashes and skips membership check for own receipt", async () => {
    const res = await receiptsController.getSignedUrl({
      path: `  ${RECEIPT_CONSTANTS.URL_SCHEME}///${USER_ID}/${GROUP_ID}/bill.png  `,
      format: RESPONSE_FORMAT.JSON,
    });

    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(getSignedUrlMock).toHaveBeenCalledWith(
      `${USER_ID}/${GROUP_ID}/bill.png`,
    );
    expect(res.data.signedUrl).toBe("https://storage.example.com/signed");

    await receiptsController.getSignedUrl({
      path: `/${USER_ID}/${GROUP_ID}/bill2.png`,
      format: RESPONSE_FORMAT.REDIRECT,
    });
    expect(getSignedUrlMock).toHaveBeenLastCalledWith(
      `${USER_ID}/${GROUP_ID}/bill2.png`,
    );
  });

  it("getSignedUrl() rejects traversal, backslash, short paths, empty paths, and invalid format with INVALID_RECEIPT_PATH", async () => {
    for (const bad of [
      { path: `${RECEIPT_CONSTANTS.URL_SCHEME}///` },
      { path: `${USER_ID}/${GROUP_ID}/../secret.png` },
      { path: `${USER_ID}\\${GROUP_ID}\\secret.png` },
      { path: `${USER_ID}/${GROUP_ID}` },
    ]) {
      try {
        await receiptsController.getSignedUrl(bad);
        expect.fail("expected ValidationError");
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        expect(JSON.stringify((err as ValidationError).details)).toContain(
          RECEIPT_ERROR_CODES.INVALID_RECEIPT_PATH,
        );
      }
    }

    for (const bad of [
      { path: "" },
      { path: "   " },
      { path: `${USER_ID}/${GROUP_ID}/ok.png`, format: "xml" },
    ]) {
      await expect(receiptsController.getSignedUrl(bad)).rejects.toThrow(
        ValidationError,
      );
    }
  });

  it("getSignedUrl() enforces group membership rules for another user's receipt", async () => {
    await expect(
      receiptsController.getSignedUrl({
        path: `${OTHER_USER_ID}/not-a-uuid/bill.png`,
      }),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.FORBIDDEN },
    });
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();

    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ status: MEMBER_STATUS.ACTIVE }),
    );
    await expect(
      receiptsController.getSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/bill.png`,
      }),
    ).resolves.toMatchObject({
      data: { signedUrl: "https://storage.example.com/signed" },
    });

    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ status: MEMBER_STATUS.FORMER_MEMBER }),
    );
    await expect(
      receiptsController.getSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/bill.png`,
      }),
    ).resolves.toMatchObject({
      data: { signedUrl: "https://storage.example.com/signed" },
    });

    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ status: "REVOKED" as unknown as GroupMember["status"] }),
    );
    await expect(
      receiptsController.getSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/bill.png`,
      }),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.FORBIDDEN },
    });

    getByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(
      receiptsController.getSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/bill.png`,
      }),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.FORBIDDEN },
    });

    getByGroupAndUserMock.mockRejectedValueOnce(new Error("db failure"));
    await expect(
      receiptsController.getSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/bill.png`,
      }),
    ).rejects.toThrow("db failure");
  });

  it("upload() applies default mimeType/sizeBytes, prefers explicit fileBytes arg, and skips group check without groupId", async () => {
    const parsedBytes = new Uint8Array([1, 2, 3]);
    const explicitBytes = new Uint8Array([9, 8, 7]);

    await receiptsController.upload({
      fileName: "lunch.png",
      fileBytes: parsedBytes,
    });
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(uploadMock).toHaveBeenLastCalledWith(
      USER_ID,
      {
        groupId: undefined,
        fileName: "lunch.png",
        mimeType: RECEIPT_CONSTANTS.DEFAULT_MIME_TYPE,
        sizeBytes: 0,
      },
      parsedBytes,
    );

    await receiptsController.upload(
      { fileName: "dinner.png", fileBytes: parsedBytes, sizeBytes: "42" },
      explicitBytes,
    );
    expect(uploadMock).toHaveBeenLastCalledWith(
      USER_ID,
      {
        groupId: undefined,
        fileName: "dinner.png",
        mimeType: RECEIPT_CONSTANTS.DEFAULT_MIME_TYPE,
        sizeBytes: 42,
      },
      explicitBytes,
    );
  });

  it("upload() enforces active membership, archived group conflict, and admin-only expense restriction", async () => {
    getByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(
      receiptsController.upload({ groupId: GROUP_ID, fileName: "a.png" }),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.FORBIDDEN },
    });

    getByGroupAndUserMock.mockRejectedValueOnce(new Error("db timeout"));
    await expect(
      receiptsController.upload({ groupId: GROUP_ID, fileName: "a.png" }),
    ).rejects.toThrow("db timeout");

    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ status: MEMBER_STATUS.FORMER_MEMBER }),
    );
    await expect(
      receiptsController.upload({ groupId: GROUP_ID, fileName: "a.png" }),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.FORBIDDEN },
    });

    getByGroupAndUserMock.mockResolvedValueOnce(makeMember());
    verifyReceiptUploadAccessMock.mockResolvedValueOnce({
      groupStatus: GROUP_STATUS.ARCHIVED,
      allowAnyMemberAddExpense: true,
    });
    await expect(
      receiptsController.upload({ groupId: GROUP_ID, fileName: "a.png" }),
    ).rejects.toMatchObject({
      details: { code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED },
    });

    // Regular MEMBER succeeds when allowAnyMemberAddExpense is true
    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ role: MEMBER_ROLE.MEMBER }),
    );
    verifyReceiptUploadAccessMock.mockResolvedValueOnce({
      groupStatus: GROUP_STATUS.ACTIVE,
      allowAnyMemberAddExpense: true,
    });
    const memberOk = await receiptsController.upload({
      groupId: GROUP_ID,
      fileName: "member.png",
    });
    expect(memberOk.data.storagePath).toContain(GROUP_ID);

    // Regular MEMBER is rejected when allowAnyMemberAddExpense is false
    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ role: MEMBER_ROLE.MEMBER }),
    );
    verifyReceiptUploadAccessMock.mockResolvedValueOnce({
      groupStatus: GROUP_STATUS.ACTIVE,
      allowAnyMemberAddExpense: false,
    });
    await expect(
      receiptsController.upload({ groupId: GROUP_ID, fileName: "a.png" }),
    ).rejects.toMatchObject({
      details: { code: RECEIPT_ERROR_CODES.EXPENSE_CREATION_RESTRICTED },
    });

    // ADMIN succeeds when allowAnyMemberAddExpense is false
    getByGroupAndUserMock.mockResolvedValueOnce(
      makeMember({ role: MEMBER_ROLE.ADMIN }),
    );
    verifyReceiptUploadAccessMock.mockResolvedValueOnce({
      groupStatus: GROUP_STATUS.ACTIVE,
      allowAnyMemberAddExpense: false,
    });
    const okRes = await receiptsController.upload({
      groupId: GROUP_ID,
      fileName: "admin.png",
    });
    expect(okRes.data.storagePath).toContain(GROUP_ID);
    expect(AccessDeniedError).toBeDefined();
    expect(DomainConflictError).toBeDefined();
  });

  it("upload() rejects empty fileName and negative or fractional sizeBytes", async () => {
    for (const bad of [
      { fileName: "" },
      { fileName: "ok.png", sizeBytes: -1 },
      { fileName: "ok.png", sizeBytes: 1.5 },
      { fileName: "ok.png", groupId: "bad-uuid" },
    ]) {
      await expect(receiptsController.upload(bad)).rejects.toThrow(
        ValidationError,
      );
    }
  });
});
