import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseOperationError } from "@/lib/errors";

const { getAdminClientMock, deleteUserMock } = vi.hoisted(() => ({
  getAdminClientMock: vi.fn(),
  deleteUserMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getAdminClient: getAdminClientMock,
  },
}));

import { accountService } from "@/services/account.service";

const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("accountService.remove", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAdminClientMock.mockResolvedValue({
      auth: {
        admin: {
          deleteUser: deleteUserMock,
        },
      },
    });
  });

  it("deletes the auth user via Supabase admin client", async () => {
    deleteUserMock.mockResolvedValueOnce({ error: null });

    await expect(accountService.remove(USER_ID)).resolves.toBeUndefined();
    expect(deleteUserMock).toHaveBeenCalledWith(USER_ID);
  });

  it("throws DatabaseOperationError when auth user deletion fails", async () => {
    deleteUserMock.mockResolvedValueOnce({ error: { message: "boom" } });

    await expect(accountService.remove(USER_ID)).rejects.toThrow(
      DatabaseOperationError,
    );
  });
});
