import { z } from "zod";
import {
  type GetShellContextResponse,
  type ShellGroupResource,
  type ShellUserResource,
  ShellContextResource,
} from "@/dto/shell";
import { UserResource } from "@/dto/users";
import { UnauthenticatedError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { sessionService } from "@/services/session.service";
import { shellService } from "@/services/shell.service";

async function getContext(
  rawInput: unknown = {},
): Promise<GetShellContextResponse> {
  let userId: string | null = null;
  try {
    userId = await sessionService.getUserId();
  } catch (err) {
    if (!(err instanceof UnauthenticatedError)) throw err;
  }
  const request = parseInput(
    z
      .object({
        includeNotifications: z.boolean().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  if (!userId) {
    return {
      data: ShellContextResource.from({
        user: null,
        groups: [],
        notifications: [],
      }),
    };
  }

  const context = await shellService.getContext(userId, {
    includeNotifications: request.includeNotifications,
  });

  const data: GetShellContextResponse["data"] & {
    user: ShellUserResource | null;
    groups: ShellGroupResource[];
  } = ShellContextResource.from({
    ...context,
    user: context.user
      ? {
          ...context.user,
          avatarUrl: UserResource.from(context.user).avatarUrl,
        }
      : null,
  });
  return { data };
}

export const shellController = {
  getContext,
};
