import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { pollRealtimeEventsController } from "@/controllers/realtime.controller";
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

const realtimeEventsRoute = createRoute({
  method: "get",
  path: "/realtime/events",
  tags: ["realtime"],
  summary: "Poll or stream realtime workspace notifications and ledger cursor",
  request: {
    query: z.object({
      groupId: z.string().optional(),
      since: z.string().optional(),
      stream: z
        .enum(["true", "false"])
        .optional()
        .transform((v) => v === "true"),
    }),
  },
  responses: {
    200: {
      description: "Realtime events snapshot or SSE stream",
      content: {
        "application/json": {
          schema: z.object({
            data: z.unknown(),
          }),
        },
      },
    },
  },
});

export const realtimeRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

realtimeRoutes.openapi(realtimeEventsRoute, async (c) => {
  const query = c.req.valid("query");
  const acceptHeader = c.req.header("accept") ?? "";
  const wantsSse = query.stream || acceptHeader.includes("text/event-stream");

  const payload = unwrap(
    await pollRealtimeEventsController({
      groupId: query.groupId,
      since: query.since ?? null,
    }),
  );

  if (wantsSse) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: "ledger_update",
        id: payload.data.cursor,
        data: JSON.stringify(payload.data),
      });
    }) as never;
  }

  c.header("Cache-Control", "no-store");
  return c.json(payload, 200);
});
