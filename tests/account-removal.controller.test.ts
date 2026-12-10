import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainConflictError, ValidationError } from "@/lib/errors";

const {
  getUserIdMock,
  removeAccountMock,
  deleteAccountAtomicMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  removeAccountMock: vi.fn(),
  deleteAccountAtomicMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/account.service", () => ({
  accountService: {
    remove: removeAccountMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    deleteAccountAtomic: deleteAccountAtomicMock,
  },
}));

import { accountController } from "@/controllers/account.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("accountController.remove", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    removeAccountMock.mockResolvedValue(undefined);
    deleteAccountAtomicMock.mockResolvedValue({
      deleted_user_id: USER_ID,
      anonymized: false,
    });
  });

  it("blocks auth user deletion when deleteAccountAtomic fails with DomainConflictError", async () => {
    deleteAccountAtomicMock.mockRejectedValueOnce(
      new DomainConflictError({ code: "UNSETTLED_BALANCES" }),
    );

    await expect(
      accountController.remove({ confirm: true }),
    ).rejects.toThrow(DomainConflictError);

    expect(deleteAccountAtomicMock).toHaveBeenCalledWith(USER_ID);
    expect(removeAccountMock).not.toHaveBeenCalled();
  });

  it("executes atomic DB deletion before auth user deletion on success", async () => {
    const callOrder: string[] = [];
    deleteAccountAtomicMock.mockImplementationOnce(async () => {
      callOrder.push("atomic");
      return { deleted_user_id: USER_ID, anonymized: true };
    });
    removeAccountMock.mockImplementationOnce(async () => {
      callOrder.push("auth");
    });

    const response = await accountController.remove({ confirm: true });

    expect(callOrder).toEqual(["atomic", "auth"]);
    expect(deleteAccountAtomicMock).toHaveBeenCalledWith(USER_ID);
    expect(removeAccountMock).toHaveBeenCalledWith(USER_ID);
    expect(response).toEqual({
      data: {
        deletedUserId: USER_ID,
      },
    });
  });

  it("validates deleteAccount input with Zod", async () => {
    await expect(
      accountController.remove({ confirm: "yes" }),
    ).rejects.toThrow(ValidationError);

    expect(deleteAccountAtomicMock).not.toHaveBeenCalled();
    expect(removeAccountMock).not.toHaveBeenCalled();
  });
});
