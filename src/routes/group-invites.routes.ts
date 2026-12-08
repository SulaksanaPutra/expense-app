import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  joinGroupController,
  regenerateGroupInviteController,
  sendGroupInviteController,
} from "@/controllers/group-invites.controller";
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

const sendInviteRoute = createRoute({
  method: "post",
  path: "/group-invites",
  tags: ["group-invites"],
  summary: "Send an email invite for a split group",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().uuid(),
            email: z.string().email(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Invite sent",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const regenerateInviteRoute = createRoute({
  method: "post",
  path: "/group-invites/regenerate",
  tags: ["group-invites"],
  summary: "Regenerate a group's signed invite link",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().uuid(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Invite link regenerated",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const joinGroupRoute = createRoute({
  method: "post",
  path: "/group-invites/join",
  tags: ["group-invites"],
  summary: "Join a split group using a signed invite token",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            slug: z.string().min(1),
            token: z.string().min(1),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Joined group",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const groupInvitesRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

groupInvitesRoutes.openapi(sendInviteRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await sendGroupInviteController(body));
  return c.json(payload, 201);
});

groupInvitesRoutes.openapi(regenerateInviteRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await regenerateGroupInviteController(body));
  return c.json(payload, 200);
});

groupInvitesRoutes.openapi(joinGroupRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await joinGroupController(body));
  return c.json(payload, 200);
});
