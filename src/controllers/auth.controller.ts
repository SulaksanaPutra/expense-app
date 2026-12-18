import { z } from "zod";
import {
  AuthCallbackResource,
  AuthRedirectResource,
  type GoogleOAuthResponse,
  MagicLinkSentResource,
  type SendMagicLinkResponse,
  SignOutResource,
} from "@/dto/auth";
import { DomainConflictError, ERROR_DETAIL_CODES } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { authService } from "@/services/auth.service";
import { usersService } from "@/services/users.service";

async function sendMagicLink(
  rawInput: unknown,
): Promise<SendMagicLinkResponse> {
  const input = parseInput(
    z.object({
      email: z.string().email(),
      redirectTo: z.string().optional(),
      origin: z.string().min(1),
    }),
    rawInput,
  );
  const result = await authService.sendMagicLink(
    {
      email: input.email,
      redirectTo: input.redirectTo,
    },
    input.origin,
  );

  return {
    data: MagicLinkSentResource.from(result),
  };
}

async function initiateGoogleOAuth(
  rawInput: unknown,
): Promise<GoogleOAuthResponse> {
  const input = parseInput(
    z.object({
      redirectTo: z.string().optional(),
      origin: z.string().min(1),
    }),
    rawInput,
  );
  const result = await authService.initiateGoogleOAuth(
    {
      redirectTo: input.redirectTo,
    },
    input.origin,
  );

  return {
    data: AuthRedirectResource.from(result),
  };
}

async function handleCallback(
  rawInput: unknown,
): Promise<AuthCallbackResource> {
  const input = parseInput(
    z.object({
      code: z.string().nullable().optional(),
      oauthError: z.string().nullable().optional(),
      next: z.string().nullable().optional(),
      origin: z.string().min(1),
    }),
    rawInput,
  );
  const result = await authService.handleCallback(input);
  if (result.userProfile) {
    await usersService.ensureProfile(result.userProfile);
  }
  return AuthCallbackResource.from(result);
}

async function signOut(rawInput: unknown): Promise<SignOutResource> {
  const input = parseInput(
    z.object({
      redirectTo: z.string().nullable().optional(),
      origin: z.string().min(1),
    }),
    rawInput,
  );
  const result = await authService.signOut(input);
  return SignOutResource.from(result);
}

async function handlePasskeyProxy(rawInput: unknown = {}): Promise<never> {
  parseInput(
    z
      .object({
        action: z.string().min(1).optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  throw new DomainConflictError({
    code: ERROR_DETAIL_CODES.PASSKEY_UNSUPPORTED,
  });
}

async function devDemoLogin(rawInput: unknown): Promise<AuthCallbackResource> {
  const input = parseInput(
    z.object({
      next: z.string().nullable().optional(),
      origin: z.string().min(1),
    }),
    rawInput,
  );
  const result = await authService.devDemoLogin(input);
  if (result.userProfile) {
    await usersService.ensureProfile(result.userProfile);
  }
  return AuthCallbackResource.from(result);
}

export const authController = {
  sendMagicLink,
  initiateGoogleOAuth,
  handleCallback,
  signOut,
  handlePasskeyProxy,
  devDemoLogin,
};
