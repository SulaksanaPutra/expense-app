/**
 * Issue #135 (remaining) — Direct RLS group leave & unchecked `base_currency` mutation.
 *
 * Problem:
 *   1. `groupMembersController.remove()` still performs a direct RLS `DELETE` via
 *      `groupMembersService.remove()` with no atomic `leave_group` RPC in `TRANSACTION_RPC_NAME`.
 *   2. `groupsController.update()` allows mutating `base_currency` on an active group without
 *      checking whether ledger rows (expenses/settlements) already exist.
 *
 * What this test proves:
 *   Verifies no `leave_group_atomic` RPC exists, `groupMembersController.remove()` calls direct
 *   `remove()`, and `groupsController.update()` mutates `base_currency` without ledger checks.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { groupMembersController } from "@/controllers/group-members.controller";
import { groupsController } from "@/controllers/groups.controller";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import type { Group, GroupMember } from "@/types";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  TRANSACTION_RPC_NAME,
} from "@/types";

afterEach(() => {
  vi.restoreAllMocks();
});

function buildGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Apt 4B",
    slug: "apt-4b",
    group_type: GROUP_TYPE.RESIDENTIAL,
    category: GROUP_CATEGORY.HOME,
    status: GROUP_STATUS.ACTIVE,
    base_currency: "USD",
    split_mode: SPLIT_MODE.EQUAL,
    operational_budget_cents: null,
    billing_cycle_anchor_day: 1,
    cycle_reset_day: 1,
    trip_auto_archive_enabled: false,
    trip_auto_archive_days: 30,
    residential_lease_prompt_enabled: false,
    zero_balance_since: null,
    lease_prompt_snoozed_until: null,
    archived_at: null,
    archived_by: null,
    invite_token: "tok-1",
    invite_token_version: 1,
    created_by: "22222222-2222-4222-8222-222222222222",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

describe("Proof #135 (remaining): Direct RLS group leave & unchecked base_currency mutation", () => {
  it("proves groupMembersController.remove uses direct DELETE (no leave_group RPC) and groupsController.update allows base_currency change without ledger checks", async () => {
    const groupId = "11111111-1111-4111-8111-111111111111";
    const actorId = "22222222-2222-4222-8222-222222222222";

    // 1. No atomic leave_group RPC exists in TRANSACTION_RPC_NAME.
    expect(Object.values(TRANSACTION_RPC_NAME)).not.toContain("leave_group_atomic");

    const memberRow: GroupMember = {
      group_id: groupId,
      user_id: actorId,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 100,
      share_units: 1,
      joined_at: "2026-11-01T00:00:00Z",
    };

    vi.spyOn(sessionService, "getUserId").mockResolvedValue(actorId);
    vi.spyOn(groupMembersService, "getByGroupAndUser").mockResolvedValue(memberRow);
    const removeSpy = vi
      .spyOn(groupMembersService, "remove")
      .mockResolvedValue(memberRow);
    vi.spyOn(groupsService, "getById").mockResolvedValue(buildGroup());
    const updateSpy = vi
      .spyOn(groupsService, "update")
      .mockResolvedValue(buildGroup({ base_currency: "EUR" }));

    const leaveRes = await groupMembersController.remove({ groupId, userId: actorId });
    expect(leaveRes.data).toEqual({ groupId, userId: actorId });
    expect(removeSpy).toHaveBeenCalledWith(groupId, actorId);

    const updateRes = await groupsController.update({ groupId, baseCurrency: "EUR" });
    expect(updateRes.data.baseCurrency).toBe("EUR");
    expect(updateSpy).toHaveBeenCalledWith(groupId, { base_currency: "EUR" });
  });
});
