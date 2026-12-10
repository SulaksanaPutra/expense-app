import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DomainConflictError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupMember,
  type GroupSetting,
} from "@/types";

const {
  getClientMock,
  getUserIdMock,
  groupsGetByIdMock,
  groupMembersGetByGroupAndUserMock,
  groupSettingsGetByGroupMock,
} = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
  groupsGetByIdMock: vi.fn(),
  groupMembersGetByGroupAndUserMock: vi.fn(),
  groupSettingsGetByGroupMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: { getClient: getClientMock, getUserId: getUserIdMock },
}));
vi.mock("@/services/groups.service", () => ({
  groupsService: { getById: groupsGetByIdMock },
}));
vi.mock("@/services/group-members.service", () => ({
  groupMembersService: { getByGroupAndUser: groupMembersGetByGroupAndUserMock },
}));
vi.mock("@/services/group-settings.service", () => ({
  groupSettingsService: { getByGroup: groupSettingsGetByGroupMock },
}));

import { receiptsController } from "@/controllers/receipts.controller";

const BUILDER_METHODS = [
  "select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "is",
  "order", "limit", "range", "single", "maybeSingle",
] as const;

function createStorageMockClient(storage: Record<string, unknown>) {
  const builder: Record<string, unknown> = Object.fromEntries(
    BUILDER_METHODS.map((m) => [m, vi.fn(() => builder)]),
  );
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve({ data: null, error: null }).then(onFulfilled, onRejected);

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

const MOCK_GROUP: Group = {
  id: GROUP_ID, name: "House", slug: "house", group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME, status: GROUP_STATUS.ACTIVE, base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL, operational_budget_cents: null, billing_cycle_anchor_day: 1,
  cycle_reset_day: 1, trip_auto_archive_enabled: false, trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true, zero_balance_since: null,
  lease_prompt_snoozed_until: null, archived_at: null, archived_by: null,
  invite_token: "inv-1", invite_token_version: 1, created_by: USER_ID,
  created_at: TS, updated_at: TS,
};

const MOCK_MEMBERSHIP: GroupMember = {
  group_id: GROUP_ID, user_id: USER_ID, role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS,
};

const MOCK_SETTINGS: GroupSetting = {
  group_id: GROUP_ID, auto_settle_on_reset: false, allow_any_member_add_expense: true,
  require_receipt_over_100: false, send_cycle_close_reminders: true, updated_at: TS,
};

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe("receiptsController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    groupsGetByIdMock.mockResolvedValue(MOCK_GROUP);
    groupMembersGetByGroupAndUserMock.mockResolvedValue(MOCK_MEMBERSHIP);
    groupSettingsGetByGroupMock.mockResolvedValue(MOCK_SETTINGS);
  });

  it("validates ownership or group membership before issuing signed download URLs", async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({ data: { signedUrl: "https://cdn.test/signed" }, error: null });
    getClientMock.mockResolvedValue(createStorageMockClient({ from: () => ({ createSignedUrl }) }));

    const ownRes = await receiptsController.getSignedUrl({ path: `${USER_ID}/${GROUP_ID}/r.png` });
    expect(ownRes.data.signedUrl).toBe("https://cdn.test/signed");

    groupMembersGetByGroupAndUserMock.mockRejectedValueOnce(new RecordNotFoundError());
    await expect(
      receiptsController.getSignedUrl({ path: `${OTHER_USER_ID}/${GROUP_ID}/r.png` }),
    ).rejects.toThrow(AccessDeniedError);
  });

  it("validates group status, membership, and non-empty magic bytes on upload", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const list = vi.fn().mockResolvedValue({ data: [], error: null });
    getClientMock.mockResolvedValue(createStorageMockClient({ from: () => ({ upload, list }) }));

    const uploaded = await receiptsController.upload(
      { groupId: GROUP_ID, fileName: "receipt.png", mimeType: "image/png", sizeBytes: PNG_BYTES.length },
      PNG_BYTES,
    );
    expect(uploaded.data.receiptUrl).toContain(`receipts://${USER_ID}/${GROUP_ID}/`);

    groupsGetByIdMock.mockResolvedValueOnce({ ...MOCK_GROUP, status: GROUP_STATUS.ARCHIVED });
    await expect(
      receiptsController.upload({ groupId: GROUP_ID, fileName: "r.png", mimeType: "image/png", sizeBytes: 9 }, PNG_BYTES),
    ).rejects.toThrow(DomainConflictError);

    await expect(
      receiptsController.upload({ fileName: "r.png", mimeType: "image/png", sizeBytes: 9 }),
    ).rejects.toThrow(ValidationDomainError);
  });
});
