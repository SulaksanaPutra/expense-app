import { z } from "zod";
import type { DeleteAccountResponse } from "@/dto/account";
import { authSession } from "@/lib/auth/session";
import { parseInput } from "@/lib/validation";
import { accountService } from "@/services/account.service";
import { transactionsService } from "@/services/transactions.service";

async function remove(
  rawInput: unknown = {},
): Promise<DeleteAccountResponse> {
  parseInput(
    z
      .object({
        confirm: z.boolean().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await authSession.getUserId();
  await transactionsService.deleteAccountAtomic(userId);
  await accountService.remove(userId);

  return {
    data: {
      deletedUserId: userId,
    },
  };
}

export const accountController = {
  remove,
};
