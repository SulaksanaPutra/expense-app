/**
 * Issue #135 — Atomic leave_group_atomic RPC & base_currency ledger guard.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainConflictError } from "@/lib/errors";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  TRANSACTION_RPC_NAME,
  type Group,
  type GroupMember,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111101";
const USER_ID = "22222222-2222-4222-8222-222222222201";

const {
  getUserIdMock,
  getByGroupAndUserMock,
  leaveGroupAtomicMock,
  removeMemberMock,
  getGroupByIdMock,
  hasLedgerEntriesMock,
  updateGroupMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  leaveGroupAtomicMock: vi.fn(),
  removeMemberMock: vi.fn(),
  getGroupByIdMock: vi.fn(),
  hasLedgerEntriesMock: vi.fn(),
  updateGroupMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    getByGroupAndUser: getByGroupAndUserMock,
    remove: removeMemberMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    leaveGroupAtomic: leaveGroupAtomicMock,
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    getById: getGroupByIdMock,
    hasLedgerEntries: hasLedgerEntriesMock,
    update: updateGroupMock,
  },
}));

import { groupMembersController } from "@/controllers/group-members.controller";
import { groupsController } from "@/controllers/groups.controller";

const ACTIVE_ADMIN: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: "2026-11-01T00:00:00.000Z",
};

const ACTIVE_GROUP: Group = {
  id: GROUP_ID,
  name: "Apartment 4B",
  slug: "apt-4b",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  status: GROUP_STATUS.ACTIVE,
  cycle_reset_day: 1,
  created_by: USER_ID,
  allow_any_member_add_expense: true,
  require_receipt_over_100: false,
  trip_auto_archive_enabled: true,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  created_at: "2026-11-01T00:00:00.000Z",
  updated_at: "2026-11-01T00:00:00.000Z",
};

describe("Issue #135: atomic leave_group_atomic RPC & base_currency guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue(ACTIVE_ADMIN);
    leaveGroupAtomicMock.mockResolvedValue({ groupId: GROUP_ID, userId: USER_ID });
    getGroupByIdMock.mockResolvedValue(ACTIVE_GROUP);
  });

  it("delegates self-leave in groupMembersController.remove to transactionsService.leaveGroupAtomic", async () => {
    expect(TRANSACTION_RPC_NAME.LEAVE_GROUP_ATOMIC).toBe("leave_group_atomic");

    const res = await groupMembersController.remove({ groupId: GROUP_ID, userId: USER_ID });
    expect(res.data).toEqual({ groupId: GROUP_ID, userId: USER_ID });
    expect(leaveGroupAtomicMock).toHaveBeenCalledWith(GROUP_ID);
    expect(removeMemberMock).not.toHaveBeenCalled();
  });

  it("rejects base_currency change with DomainConflictError when ledger entries exist", async () => {
    hasLedgerEntriesMock.mockResolvedValue(true);

    await expect(
      groupsController.update({ groupId: GROUP_ID, baseCurrency: "EUR" }),
    ).rejects.toBeInstanceOf(DomainConflictError);
    expect(updateGroupMock).not.toHaveBeenCalled();
  });

  it("allows base_currency change when no ledger entries exist", async () => {
    hasLedgerEntriesMock.mockResolvedValue(false);
    updateGroupMock.mockResolvedValue({ ...ACTIVE_GROUP, base_currency: "EUR" });

    const res = await groupsController.update({ groupId: GROUP_ID, baseCurrency: "EUR" });
    expect(res.data.baseCurrency).toBe("EUR");
    expect(updateGroupMock).toHaveBeenCalledTimes(1);
  });

  it("defines leave_group_atomic RPC and base_currency trigger in SQL migration", () => {
    const sql = readFileSync(
      resolve(
        process.cwd(),
        "supabase/migrations/20261214000004_leave_group_atomic_and_currency_guard.sql",
      ),
      "utf-8",
    );
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.leave_group_atomic");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("'MEMBER_LEFT'");
    expect(sql).toContain("trg_groups_reject_base_currency_change_with_ledger");
  });
});
