/**
 * Issue #130 — Deleting the default settlement handle promotes the next remaining handle.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SETTLEMENT_HANDLE_PROVIDER, type SettlementHandle } from "@/types";

const USER_ID = "11111111-1111-4111-8111-111111111101";
const HANDLE_DEFAULT_ID = "22222222-2222-4222-8222-222222222201";
const HANDLE_NEXT_ID = "22222222-2222-4222-8222-222222222202";

const {
  getUserIdMock,
  removeMock,
  findFirstByUserMock,
  setDefaultSettlementHandleMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  removeMock: vi.fn(),
  findFirstByUserMock: vi.fn(),
  setDefaultSettlementHandleMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/settlement-handles.service", () => ({
  settlementHandlesService: {
    remove: removeMock,
    findFirstByUser: findFirstByUserMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    setDefaultSettlementHandle: setDefaultSettlementHandleMock,
  },
}));

import { settlementHandlesController } from "@/controllers/settlement-handles.controller";

const makeHandle = (overrides: Partial<SettlementHandle> = {}): SettlementHandle => ({
  id: HANDLE_DEFAULT_ID,
  user_id: USER_ID,
  provider: SETTLEMENT_HANDLE_PROVIDER.VENMO,
  handle: "@alex",
  display_note: null,
  is_default: true,
  created_at: "2026-11-01T00:00:00.000Z",
  updated_at: "2026-11-01T00:00:00.000Z",
  ...overrides,
});

describe("Issue #130: default settlement handle promotion on delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    setDefaultSettlementHandleMock.mockResolvedValue({ handleId: HANDLE_NEXT_ID });
  });

  it("promotes the next remaining handle when deleting the default handle", async () => {
    removeMock.mockResolvedValue(makeHandle({ id: HANDLE_DEFAULT_ID, is_default: true }));
    findFirstByUserMock.mockResolvedValue(
      makeHandle({
        id: HANDLE_NEXT_ID,
        provider: SETTLEMENT_HANDLE_PROVIDER.ZELLE,
        handle: "qa-zelle@example.com",
        is_default: false,
      }),
    );

    const res = await settlementHandlesController.remove({ handleId: HANDLE_DEFAULT_ID });
    expect(res.data.deletedHandleId).toBe(HANDLE_DEFAULT_ID);
    expect(setDefaultSettlementHandleMock).toHaveBeenCalledWith({ handleId: HANDLE_NEXT_ID });
  });

  it("does not promote when deleting a non-default handle", async () => {
    removeMock.mockResolvedValue(makeHandle({ id: HANDLE_NEXT_ID, is_default: false }));

    const res = await settlementHandlesController.remove({ handleId: HANDLE_NEXT_ID });
    expect(res.data.deletedHandleId).toBe(HANDLE_NEXT_ID);
    expect(findFirstByUserMock).not.toHaveBeenCalled();
    expect(setDefaultSettlementHandleMock).not.toHaveBeenCalled();
  });

  it("handles deleting the last remaining default handle cleanly", async () => {
    removeMock.mockResolvedValue(makeHandle({ id: HANDLE_DEFAULT_ID, is_default: true }));
    findFirstByUserMock.mockResolvedValue(null);

    const res = await settlementHandlesController.remove({ handleId: HANDLE_DEFAULT_ID });
    expect(res.data.deletedHandleId).toBe(HANDLE_DEFAULT_ID);
    expect(setDefaultSettlementHandleMock).not.toHaveBeenCalled();
  });

  it("defines AFTER DELETE promotion trigger in SQL migration", () => {
    const sql = readFileSync(
      resolve(
        process.cwd(),
        "supabase/migrations/20261214000001_settlement_handle_delete_promote_default.sql",
      ),
      "utf-8",
    );
    expect(sql).toContain("promote_remaining_default_settlement_handle");
    expect(sql).toContain("AFTER DELETE ON public.settlement_handles");
    expect(sql).toContain("trg_settlement_handles_promote_default");
  });
});
