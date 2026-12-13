/**
 * Issue #136 (remaining) — Reminder creation skips positive-debt check and 24h cooldown.
 *
 * Problem:
 *   In `src/controllers/reminders.controller.ts`, `create()` inserts a reminder log without
 *   verifying that the debtor actually owes the creditor a positive balance and without
 *   enforcing a 24-hour per-pair cooldown.
 *
 * What this test proves:
 *   Two immediate back-to-back calls to `remindersController.create()` for the same
 *   `(groupId, debtorId)` both succeed with zero debt or cooldown rejection.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { remindersController } from "@/controllers/reminders.controller";
import { groupMembersService } from "@/services/group-members.service";
import { remindersService } from "@/services/reminders.service";
import { sessionService } from "@/services/session.service";
import { MEMBER_ROLE, MEMBER_STATUS, REMINDER_CHANNEL } from "@/types";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Proof #136 (remaining): Reminder endpoint skips positive-debt check and 24h cooldown", () => {
  it("proves remindersController.create allows back-to-back reminders with no debt or cooldown check", async () => {
    const groupId = "11111111-1111-4111-8111-111111111111";
    const creditorId = "22222222-2222-4222-8222-222222222222";
    const debtorId = "33333333-3333-4333-8333-333333333333";

    vi.spyOn(sessionService, "getUserId").mockResolvedValue(creditorId);
    vi.spyOn(groupMembersService, "getByGroupAndUser").mockResolvedValue({
      group_id: groupId,
      user_id: creditorId,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: "2026-11-01T00:00:00Z",
    });

    let seq = 0;
    const createSpy = vi
      .spyOn(remindersService, "create")
      .mockImplementation(async (input) => {
        seq += 1;
        return {
          id: `55555555-5555-4555-8555-55555555555${seq}`,
          group_id: input.group_id,
          creditor_id: input.creditor_id,
          debtor_id: input.debtor_id,
          channel: input.channel,
          sent_at: "2026-11-15T10:00:00Z",
        };
      });

    // Two immediate back-to-back reminders for the same (groupId, debtorId) with zero debt check.
    const first = await remindersController.create({
      groupId,
      debtorId,
      channel: REMINDER_CHANNEL.PUSH,
    });
    const second = await remindersController.create({
      groupId,
      debtorId,
      channel: REMINDER_CHANNEL.PUSH,
    });

    expect(first.data.reminderId).not.toBe(second.data.reminderId);
    expect(createSpy).toHaveBeenCalledTimes(2);
  });
});
