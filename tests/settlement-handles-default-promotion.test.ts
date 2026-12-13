/**
 * Issue #130 — Deleting a default settlement handle leaves the user with no default handle.
 *
 * Problem:
 *   In `src/controllers/settlement-handles.controller.ts`, `remove()` deletes the target
 *   settlement handle even when `is_default === true`, without promoting any remaining handle
 *   to default.
 *
 * What this test proves:
 *   Calling `settlementHandlesController.remove()` on a default handle succeeds without
 *   calling `setDefault()` or promoting another handle.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { settlementHandlesController } from "@/controllers/settlement-handles.controller";
import { sessionService } from "@/services/session.service";
import { settlementHandlesService } from "@/services/settlement-handles.service";
import { transactionsService } from "@/services/transactions.service";
import { SETTLEMENT_HANDLE_PROVIDER } from "@/types";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Proof #130: Deleting the default settlement handle does not promote a remaining handle", () => {
  it("proves settlementHandlesController.remove deletes the default handle without promoting another", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const defaultHandleId = "22222222-2222-4222-8222-222222222222";

    vi.spyOn(sessionService, "getUserId").mockResolvedValue(userId);
    const removeSpy = vi
      .spyOn(settlementHandlesService, "remove")
      .mockResolvedValue({
        id: defaultHandleId,
        user_id: userId,
        provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
        handle: "@default-venmo",
        display_note: null,
        is_default: true,
        created_at: "2026-11-01T00:00:00Z",
        updated_at: "2026-11-01T00:00:00Z",
      });
    const listSpy = vi.spyOn(settlementHandlesService, "listByUser");
    const setDefaultSpy = vi.spyOn(
      transactionsService,
      "setDefaultSettlementHandle",
    );

    const res = await settlementHandlesController.remove({
      handleId: defaultHandleId,
    });

    expect(res.data.deletedHandleId).toBe(defaultHandleId);
    expect(removeSpy).toHaveBeenCalledWith(defaultHandleId, userId);

    // Defect #130: Neither listByUser nor setDefaultSettlementHandle is called
    // after deleting a handle where is_default === true, leaving remaining handles with no default.
    expect(listSpy).not.toHaveBeenCalled();
    expect(setDefaultSpy).not.toHaveBeenCalled();
  });
});
