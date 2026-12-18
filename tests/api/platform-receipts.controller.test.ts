import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DomainConflictError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupMember,
} from "@/types";

const {
  getClientMock,
  getUserIdMock,
  groupMembersGetByGroupAndUserMock,
  verifyReceiptUploadAccessMock,
} = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
  groupMembersGetByGroupAndUserMock: vi.fn(),
  verifyReceiptUploadAccessMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getClient: getClientMock, getUserId: getUserIdMock },
}));
vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { getByGroupAndUser: groupMembersGetByGroupAndUserMock },
}));
vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    verifyReceiptUploadAccess: verifyReceiptUploadAccessMock,
  },
}));

import { receiptsController } from "@/controllers/receipts.controller";

const BUILDER_METHODS = [
  "select",
  "insert",
  "update",
  "upsert",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createStorageMockClient(storage: Record<string, unknown>) {
  const builder: Record<string, unknown> = Object.fromEntries(
    BUILDER_METHODS.map((m) => [m, vi.fn(() => builder)]),
  );
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) =>
    Promise.resolve({ data: null, error: null }).then(onFulfilled, onRejected);

  return wrapSupabaseClient({
    from: vi.fn(() => builder),
    rpc: vi.fn(() => builder),
    auth: {},
    storage,
  });
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const TS = "2026-12-05T10:00:00.000Z";

const MOCK_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
]);

describe("receiptsController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    groupMembersGetByGroupAndUserMock.mockResolvedValue(MOCK_MEMBERSHIP);
    verifyReceiptUploadAccessMock.mockResolvedValue({
      groupStatus: GROUP_STATUS.ACTIVE,
      allowAnyMemberAddExpense: true,
    });
  });

  it("validates ownership or group membership before issuing signed download URLs", async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://cdn.test/signed" },
      error: null,
    });
    getClientMock.mockResolvedValue(
      createStorageMockClient({ from: () => ({ createSignedUrl }) }),
    );

    const ownRes = await receiptsController.getSignedUrl({
      path: `${USER_ID}/${GROUP_ID}/r.png`,
    });
    expect(ownRes.data.signedUrl).toBe("https://cdn.test/signed");

    groupMembersGetByGroupAndUserMock.mockRejectedValueOnce(
      new RecordNotFoundError(),
    );
    await expect(
      receiptsController.getSignedUrl({
        path: `${OTHER_USER_ID}/${GROUP_ID}/r.png`,
      }),
    ).rejects.toThrow(AccessDeniedError);
  });

  it("validates group status, membership, and non-empty magic bytes on upload", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const list = vi.fn().mockResolvedValue({ data: [], error: null });
    getClientMock.mockResolvedValue(
      createStorageMockClient({ from: () => ({ upload, list }) }),
    );

    const uploaded = await receiptsController.upload(
      {
        groupId: GROUP_ID,
        fileName: "receipt.png",
        mimeType: "image/png",
        sizeBytes: PNG_BYTES.length,
      },
      PNG_BYTES,
    );
    expect(uploaded.data.receiptUrl).toContain(
      `receipts://${USER_ID}/${GROUP_ID}/`,
    );

    verifyReceiptUploadAccessMock.mockResolvedValueOnce({
      groupStatus: GROUP_STATUS.ARCHIVED,
      allowAnyMemberAddExpense: true,
    });
    await expect(
      receiptsController.upload(
        {
          groupId: GROUP_ID,
          fileName: "r.png",
          mimeType: "image/png",
          sizeBytes: 9,
        },
        PNG_BYTES,
      ),
    ).rejects.toThrow(DomainConflictError);

    await expect(
      receiptsController.upload({
        fileName: "r.png",
        mimeType: "image/png",
        sizeBytes: 9,
      }),
    ).rejects.toThrow(ValidationDomainError);
  });
});
