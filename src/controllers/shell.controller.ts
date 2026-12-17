import { z } from "zod";
import {
  type GetShellContextResponse,
  type ShellMembershipResource,
  type ShellUserResource,
  ShellContextResource,
} from "@/dto/shell";
import { UserResource } from "@/dto/users";
import { authSession } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/errors";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { usersService } from "@/services/users.service";

async function getContext(
  rawInput: unknown = {},
): Promise<GetShellContextResponse> {
  let userId: string | null = null;
  try {
    userId = await authSession.getUserId();
  } catch (err) {
    if (!(err instanceof UnauthenticatedError)) throw err;
  }
  parseInput(z.object({}).optional().default({}), rawInput);
  if (!userId) {
    return {
      data: ShellContextResource.from({
        user: null,
        memberships: [],
      }),
    };
  }

  const authenticatedUserId = userId;
  const [user, membershipsResult] = await Promise.all([
    loadOptionalRecord(() => usersService.getById(authenticatedUserId)),
    loadOptionalRecord(() =>
      groupMembersService.listByUser(authenticatedUserId),
    ),
  ]);

  if (!user) {
    return {
      data: ShellContextResource.from({
        user: null,
        memberships: [],
      }),
    };
  }

  const memberships = membershipsResult ?? [];
  const baseUser = UserResource.from(user);
  const enrichedUser = {
    ...user,
    avatarUrl: baseUser.avatarUrl,
  };

  const data: GetShellContextResponse["data"] & {
    user: ShellUserResource | null;
    memberships: ShellMembershipResource[];
  } = ShellContextResource.from({
    user: enrichedUser,
    memberships,
  });
  return { data };
}

export const shellController = {
  getContext,
};
