import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";

const { getUserIdMock, deleteAccountAtomicMock, removeAccountMock } =
  vi.hoisted(() => ({
    getUserIdMock: vi.fn(),
    deleteAccountAtomicMock: vi.fn(),
    removeAccountMock: vi.fn(),
  }));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    deleteAccountAtomic: deleteAccountAtomicMock,
  },
}));

vi.mock("@/services/account.service", () => ({
  accountService: {
    remove: removeAccountMock,
  },
}));

import { accountController } from "@/controllers/account.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("accountController.remove", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    deleteAccountAtomicMock.mockResolvedValue(undefined);
    removeAccountMock.mockResolvedValue(undefined);
  });

  it("deletes account atomically via transactionsService then removes auth user", async () => {
    const response = await accountController.remove({ confirm: true });

    expect(getUserIdMock).toHaveBeenCalledTimes(1);
    expect(deleteAccountAtomicMock).toHaveBeenCalledWith(USER_ID);
    expect(removeAccountMock).toHaveBeenCalledWith(USER_ID);
    expect(response).toEqual({
      data: {
        deletedUserId: USER_ID,
      },
    });
  });

  it("accepts empty input with default payload", async () => {
    const response = await accountController.remove();

    expect(deleteAccountAtomicMock).toHaveBeenCalledWith(USER_ID);
    expect(removeAccountMock).toHaveBeenCalledWith(USER_ID);
    expect(response).toEqual({
      data: {
        deletedUserId: USER_ID,
      },
    });
  });

  it("rejects non-boolean confirm values with ValidationError", async () => {
    await expect(
      accountController.remove({ confirm: "yes" }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(deleteAccountAtomicMock).not.toHaveBeenCalled();
    expect(removeAccountMock).not.toHaveBeenCalled();
  });
});
