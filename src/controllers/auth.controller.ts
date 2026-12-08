import { z } from "zod";
import type { GoogleOAuthResponse, SendMagicLinkResponse } from "@/dto/auth";
import { AppError, ValidationError } from "@/lib/errors";
import {
  type AuthCallbackOutput,
  type SignOutOutput,
  handleAuthCallback,
  handlePasskeyProxy,
  initiateGoogleOAuth,
  sendMagicLink,
  signOutUser,
} from "@/services/auth.service";

const magicLinkSchema = z.object({
  email: z.string().email(),
  redirectTo: z.string().optional(),
  next: z.string().optional(),
  origin: z.string().min(1),
});

const googleOAuthSchema = z.object({
  redirectTo: z.string().optional(),
  next: z.string().optional(),
  origin: z.string().min(1),
});

const authCallbackSchema = z.object({
  code: z.string().nullable().optional(),
  oauthError: z.string().nullable().optional(),
  next: z.string().nullable().optional(),
  origin: z.string().min(1),
});

const signOutSchema = z.object({
  redirectTo: z.string().nullable().optional(),
  origin: z.string().min(1),
});

const passkeyActionSchema = z
  .object({
    action: z.string().min(1).optional(),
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

export async function sendMagicLinkController(
  rawInput: unknown,
): Promise<SendMagicLinkResponse> {
  const input = parseInput(magicLinkSchema, rawInput);
  const result = await sendMagicLink(
    {
      email: input.email,
      redirectTo: input.redirectTo ?? input.next,
    },
    input.origin,
  );

  return {
    data: {
      sent: result.sent,
    },
  };
}

export async function initiateGoogleOAuthController(
  rawInput: unknown,
): Promise<GoogleOAuthResponse> {
  const input = parseInput(googleOAuthSchema, rawInput);
  const result = await initiateGoogleOAuth(
    {
      redirectTo: input.redirectTo ?? input.next,
    },
    input.origin,
  );

  return {
    data: {
      url: result.url,
    },
  };
}

export async function handleAuthCallbackController(
  rawInput: unknown,
): Promise<AuthCallbackOutput> {
  const input = parseInput(authCallbackSchema, rawInput);
  return handleAuthCallback(input);
}

export async function signOutUserController(
  rawInput: unknown,
): Promise<SignOutOutput> {
  const input = parseInput(signOutSchema, rawInput);
  return signOutUser(input);
}

export async function handlePasskeyProxyController(
  rawInput: unknown = {},
): Promise<never> {
  parseInput(passkeyActionSchema, rawInput);
  return handlePasskeyProxy();
}

export async function devDemoLoginController(): Promise<never> {
  throw new AppError(
    "Demo login is not enabled on this server.",
    501,
    "NOT_IMPLEMENTED",
  );
}
