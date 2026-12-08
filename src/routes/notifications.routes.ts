import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  listNotificationsController,
  markNotificationsReadController,
} from "@/controllers/notifications.controller";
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

const listNotificationsRoute = createRoute({
  method: "get",
  path: "/notifications",
  tags: ["notifications"],
  summary: "List user notifications",
  request: {
    query: z.object({
      limit: z.coerce.number().int().min(1).max(100).optional(),
      unreadOnly: z
        .enum(["true", "false"])
        .optional()
        .transform((v) => v === "true"),
    }),
  },
  responses: {
    200: {
      description: "Notifications list",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const markNotificationsReadRoute = createRoute({
  method: "patch",
  path: "/notifications",
  tags: ["notifications"],
  summary: "Mark notifications as read",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ids: z.array(z.string().uuid()).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Notifications marked read",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const notificationsRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

notificationsRoutes.openapi(listNotificationsRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await listNotificationsController(query));
  return c.json(payload, 200);
});

notificationsRoutes.openapi(markNotificationsReadRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await markNotificationsReadController(body));
  return c.json(payload, 200);
});
