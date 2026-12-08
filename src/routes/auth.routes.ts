import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  handlePasskeyProxyController,
  initiateGoogleOAuthController,
  sendMagicLinkController,
} from "@/controllers/auth.controller";
import type { ActionResult } from "@/dto/common";
import { ApiHttpError, zodValidationDefaultHook } from "./middleware";

function unwrap<T>(result: ActionResult<T>): T {
  if (!result.ok) {
    throw new ApiHttpError(
      result.error,
      (result.status ?? 500) as ContentfulStatusCode,
      result.code ?? "SERVER_ERROR",
      result.details,
    );
  }
  if (!("data" in result)) {
    throw new ApiHttpError("Missing response data.", 500, "INTERNAL_ERROR");
  }
  return result.data;
}

const genericEnvelopeSchema = z.object({
  data: z.unknown(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

const magicLinkRoute = createRoute({
  method: "post",
  path: "/auth/magic-link",
  tags: ["auth"],
  summary: "Send a Supabase magic link email",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            email: z.string().email(),
            redirectTo: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Magic link sent",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const googleOAuthRoute = createRoute({
  method: "post",
  path: "/auth/oauth/google",
  tags: ["auth"],
  summary: "Initiate Google OAuth sign-in flow",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            redirectTo: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "OAuth redirect URL",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const passkeyGetRoute = createRoute({
  method: "get",
  path: "/auth/passkey",
  tags: ["auth"],
  summary: "Passkey authentication status",
  responses: {
    501: {
      description: "Passkeys not enabled",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const passkeyPostRoute = createRoute({
  method: "post",
  path: "/auth/passkey",
  tags: ["auth"],
  summary: "Passkey authentication proxy",
  responses: {
    501: {
      description: "Passkeys not enabled",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const passkeyActionRoute = createRoute({
  method: "post",
  path: "/auth/passkey/{action}",
  tags: ["auth"],
  summary: "Passkey action proxy",
  request: {
    params: z.object({ action: z.string().min(1) }),
  },
  responses: {
    501: {
      description: "Passkeys not enabled",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const authRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

authRoutes.openapi(magicLinkRoute, async (c) => {
  const body = c.req.valid("json");
  const origin = new URL(c.req.url).origin;
  const payload = unwrap(await sendMagicLinkController(body, origin));
  return c.json(payload, 200);
});

authRoutes.openapi(googleOAuthRoute, async (c) => {
  const body = c.req.valid("json");
  const origin = new URL(c.req.url).origin;
  const payload = unwrap(await initiateGoogleOAuthController(body, origin));
  return c.json(payload, 200);
});

authRoutes.openapi(passkeyGetRoute, async (c) => {
  unwrap(await handlePasskeyProxyController());
  return c.json({ data: null }, 501);
});

authRoutes.openapi(passkeyPostRoute, async (c) => {
  unwrap(await handlePasskeyProxyController());
  return c.json({ data: null }, 501);
});

authRoutes.openapi(passkeyActionRoute, async (c) => {
  unwrap(await handlePasskeyProxyController());
  return c.json({ data: null }, 501);
});
