import { z } from "zod";
import {
  AuthCallbackResource,
  AuthRedirectResource,
  type GoogleOAuthResponse,
  MagicLinkSentResource,
  type SendMagicLinkResponse,
  SignOutResource,
} from "@/dto/auth";
import { AppError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import {
  handleAuthCallback,
  handlePasskeyProxy,
  initiateGoogleOAuth,
  sendMagicLink,
  signOutUser,
} from "@/services/auth.service";

export async function sendMagicLinkController(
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
  const result = await sendMagicLink(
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

export async function initiateGoogleOAuthController(
  rawInput: unknown,
): Promise<GoogleOAuthResponse> {
  const input = parseInput(
    z.object({
      redirectTo: z.string().optional(),
      origin: z.string().min(1),
    }),
    rawInput,
  );
  const result = await initiateGoogleOAuth(
    {
      redirectTo: input.redirectTo,
    },
    input.origin,
  );

  return {
    data: AuthRedirectResource.from(result),
  };
}

export async function handleAuthCallbackController(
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
  const result = await handleAuthCallback(input);
  return AuthCallbackResource.from(result);
}

export async function signOutUserController(
  rawInput: unknown,
): Promise<SignOutResource> {
  const input = parseInput(
    z.object({
      redirectTo: z.string().nullable().optional(),
      origin: z.string().min(1),
    }),
    rawInput,
  );
  const result = await signOutUser(input);
  return SignOutResource.from(result);
}

export async function handlePasskeyProxyController(
  rawInput: unknown = {},
): Promise<never> {
  parseInput(
    z
      .object({
        action: z.string().min(1).optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  return handlePasskeyProxy();
}

export async function devDemoLoginController(): Promise<never> {
  throw new AppError(
    "Demo login is not enabled on this server.",
    501,
    "NOT_IMPLEMENTED",
  );
}
