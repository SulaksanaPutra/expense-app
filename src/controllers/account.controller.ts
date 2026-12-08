import { z } from "zod";
import type {
  DeleteAccountResponse,
  GetAccountStatusResponse,
} from "@/dto/account";
import type { UserGroupBalanceResource } from "@/dto/group-members";
import { ValidationError } from "@/lib/errors";
import { deleteAccount, getAccountStatus } from "@/services/account.service";

const deleteAccountSchema = z
  .object({
    confirm: z.boolean().optional(),
  })
  .optional()
  .default({});

function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message || "Request validation failed.";
    throw new ValidationError(firstMessage, parsed.error.flatten());
  }
  return parsed.data;
}

export async function getAccountStatusController(): Promise<GetAccountStatusResponse> {
  const result = await getAccountStatus();

  const balances: UserGroupBalanceResource[] = result.balances.map((b) => ({
    groupId: b.groupId,
    groupName: b.groupName,
    groupStatus: b.groupStatus,
    baseCurrency: b.baseCurrency,
    memberStatus: b.memberStatus,
    role: b.role,
    netBalanceCents: b.netBalanceCents,
    formattedBalance: b.formattedBalance,
  }));

  const unsettledGroups = balances.filter((b) => b.netBalanceCents !== 0);

  return {
    data: {
      canDelete: result.canDelete,
      balances,
      unsettledGroups,
    },
  };
}

export async function deleteAccountController(
  rawInput: unknown = {},
): Promise<DeleteAccountResponse> {
  const request = parseInput(deleteAccountSchema, rawInput);
  const result = await deleteAccount(request);

  return {
    data: {
      deletedUserId: result.deletedUserId,
    },
  };
}
