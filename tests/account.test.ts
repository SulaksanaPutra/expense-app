import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminServiceNotConfiguredError,
  DatabaseOperationError,
} from "@/lib/errors";

const {
  getUserIdMock,
  getAdminClientMock,
  deleteUserMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getAdminClientMock: vi.fn(),
  deleteUserMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
    getAdminClient: getAdminClientMock,
  },
}));

import { accountService } from "@/services/account.service";

const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("accountService", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    deleteUserMock.mockResolvedValue({ data: { user: null }, error: null });
    getAdminClientMock.mockResolvedValue({
      auth: {
        admin: {
          deleteUser: deleteUserMock,
        },
      },
    });
  });

  it("deletes auth user via admin client", async () => {
    await accountService.remove(USER_ID);

    expect(getAdminClientMock).toHaveBeenCalledTimes(1);
    expect(deleteUserMock).toHaveBeenCalledWith(USER_ID);
  });

  it("throws DatabaseOperationError when auth admin deleteUser returns an error", async () => {
    deleteUserMock.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Auth deletion failed" },
    });

    await expect(accountService.remove(USER_ID)).rejects.toThrow(
      DatabaseOperationError,
    );
  });

  it("propagates AdminServiceNotConfiguredError when admin client is unavailable", async () => {
    getAdminClientMock.mockRejectedValueOnce(
      new AdminServiceNotConfiguredError(),
    );

    await expect(accountService.remove(USER_ID)).rejects.toThrow(
      AdminServiceNotConfiguredError,
    );
  });
});
