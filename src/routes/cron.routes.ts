import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { runCycleResetCronController } from "@/controllers/cron.controller";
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

const cycleResetCronRoute = createRoute({
  method: "post",
  path: "/cron/cycle-reset",
  tags: ["cron"],
  summary: "Execute billing cycle close reminders and automatic cycle reset",
  request: {
    query: z.object({
      date: z.string().optional(),
      groupId: z.string().uuid().optional(),
    }),
  },
  responses: {
    200: {
      description: "Cycle reset execution summary",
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

export const cronRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

cronRoutes.openapi(cycleResetCronRoute, async (c) => {
  const query = c.req.valid("query");
  const authHeader = c.req.header("authorization") ?? "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : null;

  const payload = unwrap(
    await runCycleResetCronController({
      bearerToken,
      runDate: query.date,
      groupId: query.groupId,
    }),
  );

  return c.json(payload, 200);
});
