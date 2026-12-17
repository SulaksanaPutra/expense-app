import { z } from "zod";
import {
  AccountStatusResource,
  type AccountGroupBalanceResource,
  type DeleteAccountResponse,
  type GetAccountStatusResponse,
} from "@/dto/account";
import { parseInput } from "@/lib/validation";
import { accountService } from "@/services/account.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";

async function getStatus(): Promise<GetAccountStatusResponse> {
  const userId = await sessionService.getUserId();
  const status = await accountService.getStatus(userId);

  const data = AccountStatusResource.from(status);
  const balances: AccountGroupBalanceResource[] = data.balances;

  return {
    data: {
      ...data,
      balances,
    },
  };
}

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

  const userId = await sessionService.getUserId();
  await transactionsService.deleteAccountAtomic(userId);
  await accountService.remove(userId);

  return {
    data: {
      deletedUserId: userId,
    },
  };
}

export const accountController = {
  getStatus,
  remove,
};
