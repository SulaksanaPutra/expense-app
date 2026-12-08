import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getFxRateController } from "@/controllers/fx.controller";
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

const getFxRateRoute = createRoute({
  method: "get",
  path: "/fx",
  tags: ["fx"],
  summary: "Get live or cached FX conversion rate",
  request: {
    query: z.object({
      from: z.string().min(3).max(3).default("USD"),
      to: z.string().min(3).max(3).default("USD"),
    }),
  },
  responses: {
    200: {
      description: "FX conversion rate",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              from: z.string(),
              to: z.string(),
              rate: z.number(),
              source: z.string(),
              isFallback: z.boolean(),
            }),
          }),
        },
      },
    },
  },
});

export const fxRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

fxRoutes.openapi(getFxRateRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await getFxRateController(query));
  return c.json(payload, 200);
});
