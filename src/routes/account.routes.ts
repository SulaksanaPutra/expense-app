import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { deleteAccountController } from "@/controllers/account.controller";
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

const deleteAccountRoute = createRoute({
  method: "delete",
  path: "/account",
  tags: ["account"],
  summary: "Delete or anonymize the authenticated user account",
  responses: {
    200: {
      description: "Account deleted",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({ deletedUserId: z.string().uuid() }),
          }),
        },
      },
    },
  },
});

export const accountRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

accountRoutes.openapi(deleteAccountRoute, async (c) => {
  const payload = unwrap(await deleteAccountController({ confirm: true }));
  return c.json(payload, 200);
});
