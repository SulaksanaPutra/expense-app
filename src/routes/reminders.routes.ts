import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  listRemindersController,
  sendBatchRemindersController,
  sendReminderController,
} from "@/controllers/reminders.controller";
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

const listRemindersRoute = createRoute({
  method: "get",
  path: "/reminders",
  tags: ["reminders"],
  summary: "List active 24h reminder cooldowns",
  request: {
    query: z.object({
      groupId: z.string().uuid().optional(),
    }),
  },
  responses: {
    200: {
      description: "Active reminder cooldowns",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const singleTargetSchema = z.object({
  groupId: z.string().uuid(),
  debtorId: z.string().uuid(),
  amountCents: z.number().int().positive().nullable().optional(),
});

const batchTargetsSchema = z.object({
  targets: z.array(singleTargetSchema).min(1),
});

const sendReminderRoute = createRoute({
  method: "post",
  path: "/reminders",
  tags: ["reminders"],
  summary: "Send a single or batch settlement reminder",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.union([singleTargetSchema, batchTargetsSchema]),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Reminder(s) dispatched",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const remindersRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

remindersRoutes.openapi(listRemindersRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await listRemindersController(query));
  return c.json(payload, 200);
});

remindersRoutes.openapi(sendReminderRoute, async (c) => {
  const body = c.req.valid("json");
  if ("targets" in body) {
    const payload = unwrap(await sendBatchRemindersController(body));
    return c.json(payload, 200);
  }
  const payload = unwrap(await sendReminderController(body));
  return c.json(payload, 200);
});
