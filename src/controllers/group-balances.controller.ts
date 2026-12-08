import { z } from "zod";
import {
  GroupBalanceResource,
  type ListGroupBalancesResponse,
} from "@/dto/group-balances";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupBalancesService } from "@/services/group-balances.service";
import { usersService } from "@/services/users.service";
import type { GroupBalance, User } from "@/types";

function buildFallbackUserResource(userId: string): UserResource {
  return {
    id: userId,
    fullName: "Unknown User",
    email: "",
    avatarUrl: null,
  };
}

async function list(rawInput: unknown): Promise<ListGroupBalancesResponse> {
  const request = parseInput(
    z
      .object({
        groupId: z.uuid().optional(),
        userId: z.uuid().optional(),
      })
      .refine((val) => Boolean(val.groupId || val.userId), {
        message: "Either groupId or userId is required",
      }),
    rawInput,
  );

  let balances: GroupBalance[];
  try {
    balances = request.groupId
      ? await groupBalancesService.listByGroup(request.groupId)
      : await groupBalancesService.listByUser(request.userId as string);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          ...(request.groupId ? { groupId: request.groupId } : {}),
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  let users: User[];
  try {
    users = await usersService.listByIds(
      balances.map((balance) => balance.user_id),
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

  const data = GroupBalanceResource.fromMany(
    balances.map((balance) => ({
      ...balance,
      user:
        userById.get(balance.user_id) ??
        buildFallbackUserResource(balance.user_id),
    })),
  );

  return {
    data,
    meta: {
      ...(request.groupId ? { groupId: request.groupId } : {}),
      totalCount: data.length,
    },
  };
}

export const groupBalancesController = {
  list,
};
