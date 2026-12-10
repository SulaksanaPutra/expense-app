import { z } from "zod";
import {
  RevokeSessionsResource,
  SecuritySessionsResource,
  type GetSecuritySessionsResponse,
  type SecuritySessionDeviceResource,
  type SecuritySessionPasskeyResource,
  type SsoProviderStatusResource,
  type RevokeSessionsResponse,
} from "@/dto/security-sessions";
import { parseInput } from "@/lib/validation";
import { securitySessionsService } from "@/services/security-sessions.service";
import { sessionService } from "@/services/session.service";
import { SESSION_REVOKE_SCOPE } from "@/types";

async function list(
  rawInput: unknown = {},
): Promise<GetSecuritySessionsResponse> {
  const meta = parseInput(
    z
      .object({
        userAgent: z.string().nullable().optional(),
        ipAddress: z.string().nullable().optional(),
        location: z.string().nullable().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const output = await securitySessionsService.listByUser(userId, meta);
  const data: GetSecuritySessionsResponse["data"] & {
    sso: SsoProviderStatusResource;
    passkeys: SecuritySessionPasskeyResource[];
    sessions: SecuritySessionDeviceResource[];
  } = SecuritySessionsResource.from(output);
  return { data };
}

async function revoke(rawInput: unknown): Promise<RevokeSessionsResponse> {
  const input = parseInput(
    z.object({
      scope: z
        .enum([SESSION_REVOKE_SCOPE.OTHERS, SESSION_REVOKE_SCOPE.LOCAL])
        .optional(),
      sessionId: z.string().optional(),
      userAgent: z.string().nullable().optional(),
      ipAddress: z.string().nullable().optional(),
      location: z.string().nullable().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const output = await securitySessionsService.revoke(
    userId,
    {
      scope: input.scope,
      sessionId: input.sessionId,
    },
    {
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      location: input.location,
    },
  );

  return {
    data: RevokeSessionsResource.from(output),
  };
}

async function revokeOthers(
  rawInput: unknown = {},
): Promise<RevokeSessionsResponse> {
  const meta = parseInput(
    z
      .object({
        userAgent: z.string().nullable().optional(),
        ipAddress: z.string().nullable().optional(),
        location: z.string().nullable().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const output = await securitySessionsService.revokeAllOthers(userId, meta);

  return {
    data: RevokeSessionsResource.from(output),
  };
}

export const securitySessionsController = {
  list,
  revoke,
  revokeOthers,
};
