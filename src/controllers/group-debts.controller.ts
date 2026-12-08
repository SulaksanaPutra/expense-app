import { z } from "zod";
import {
  GroupDebtResource,
  type ListGroupDebtsResponse,
} from "@/dto/group-debts";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupDebtsService } from "@/services/group-debts.service";
import { usersService } from "@/services/users.service";
import type { GroupDebt, User } from "@/types";

function buildFallbackUserResource(userId: string): UserResource {
  return {
    id: userId,
    fullName: "Unknown User",
    email: "",
    avatarUrl: null,
  };
}

async function list(rawInput: unknown): Promise<ListGroupDebtsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
    }),
    rawInput,
  );

  let debts: GroupDebt[];
  try {
    debts = await groupDebtsService.listByGroup(request.groupId);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          groupId: request.groupId,
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  let users: User[];
  try {
    users = await usersService.listByIds(
      debts.flatMap((debt) => [debt.payer_id, debt.recipient_id]),
    );
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      users = [];
    } else {
      throw err;
    }
  }

  const userById = new Map<string, UserResource>(
    users.map((user) => [user.id, UserResource.from(user)]),
  );

  const data = GroupDebtResource.fromMany(
    debts.map((debt) => ({
      ...debt,
      payer:
        userById.get(debt.payer_id) ??
        buildFallbackUserResource(debt.payer_id),
      recipient:
        userById.get(debt.recipient_id) ??
        buildFallbackUserResource(debt.recipient_id),
    })),
  );

  return {
    data,
    meta: {
      groupId: request.groupId,
      totalCount: data.length,
    },
  };
}

export const groupDebtsController = {
  list,
};
