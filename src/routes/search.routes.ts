import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { searchWorkspaceController } from "@/controllers/search.controller";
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

const searchRoute = createRoute({
  method: "get",
  path: "/search",
  tags: ["search"],
  summary: "Search groups and expenses in workspace",
  request: {
    query: z.object({
      q: z.string().max(100).optional(),
    }),
  },
  responses: {
    200: {
      description: "Search results",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              groups: z.array(z.unknown()),
              expenses: z.array(z.unknown()),
            }),
          }),
        },
      },
    },
  },
});

export const searchRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

searchRoutes.openapi(searchRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await searchWorkspaceController(query));
  return c.json(payload, 200);
});
