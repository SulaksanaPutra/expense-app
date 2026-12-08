import { z } from "zod";
import {
  RevokeSessionsResource,
  SecuritySessionsResource,
  type GetSecuritySessionsResponse,
  type RevokeSessionsResponse,
} from "@/dto/security-sessions";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { securitySessionsService } from "@/services/security-sessions.service";
import { sessionService } from "@/services/session.service";

async function list(rawInput: unknown = {}): Promise<GetSecuritySessionsResponse> {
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

  try {
    const output = await securitySessionsService.listByUser(userId, meta);
    return {
      data: SecuritySessionsResource.from(output),
    };
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: SecuritySessionsResource.from({
          sso: {
            googleConnected: false,
            email: "",
            providerLabel: "Google Workspace SSO",
            statusLabel: "Available",
            twoFactorEnforced: false,
          },
          passkeys: [],
          sessions: [],
        }),
      };
    }
    throw err;
  }
}

async function revoke(rawInput: unknown): Promise<RevokeSessionsResponse> {
  const input = parseInput(
    z.object({
      scope: z.enum(["others", "local"]).optional(),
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

async function revokeOthers(rawInput: unknown = {}): Promise<RevokeSessionsResponse> {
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
