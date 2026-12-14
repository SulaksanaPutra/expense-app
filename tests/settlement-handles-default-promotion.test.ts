/**
 * Issue #130 — Atomic settlement handle default promotion on DELETE via Postgres trigger.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const HANDLE_ID = "11111111-1111-4111-8111-111111111101";
const USER_ID = "22222222-2222-4222-8222-222222222201";

const { getUserIdMock, removeMock } = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  removeMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/settlement-handles.service", () => ({
  settlementHandlesService: {
    remove: removeMock,
  },
}));

import { settlementHandlesController } from "@/controllers/settlement-handles.controller";

describe("Issue #130: atomic settlement handle default promotion on delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    removeMock.mockResolvedValue({
      id: HANDLE_ID,
      user_id: USER_ID,
      provider: "VENMO",
      handle: "@alice",
      display_note: null,
      is_default: true,
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
    });
  });

  it("performs a single atomic delete in settlementHandlesController.remove", async () => {
    const res = await settlementHandlesController.remove({ handleId: HANDLE_ID });
    expect(res.data).toEqual({ deletedHandleId: HANDLE_ID });
    expect(removeMock).toHaveBeenCalledWith(HANDLE_ID, USER_ID);
  });

  it("defines AFTER DELETE default-promotion trigger in SQL migration", () => {
    const sql = readFileSync(
      resolve(
        process.cwd(),
        "supabase/migrations/20261214000001_settlement_handle_delete_promote_default.sql",
      ),
      "utf-8",
    );
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.promote_default_settlement_handle_after_delete");
    expect(sql).toContain("trg_settlement_handles_promote_default");
    expect(sql).toContain("AFTER DELETE ON public.user_settlement_handles");
  });
});
