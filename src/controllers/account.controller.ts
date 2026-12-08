import { z } from "zod";
import {
  AccountStatusResource,
  type DeleteAccountResponse,
  type GetAccountStatusResponse,
} from "@/dto/account";
import { parseInput } from "@/lib/validation";
import { deleteAccount, getAccountStatus } from "@/services/account.service";

export async function getAccountStatusController(): Promise<GetAccountStatusResponse> {
  const result = await getAccountStatus();

  return {
    data: AccountStatusResource.from(result),
  };
}

export async function deleteAccountController(
  rawInput: unknown = {},
): Promise<DeleteAccountResponse> {
  const request = parseInput(
    z
      .object({
        confirm: z.boolean().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await deleteAccount(request);

  return {
    data: {
      deletedUserId: result.deletedUserId,
    },
  };
}
