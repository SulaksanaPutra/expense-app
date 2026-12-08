import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { listGroupAuditLogsController } from "@/controllers/audit-logs.controller";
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

const listAuditLogsRoute = createRoute({
  method: "get",
  path: "/audit-logs",
  tags: ["audit-logs"],
  summary: "List audit log entries for a split group",
  request: {
    query: z.object({
      groupId: z.string().uuid(),
      filter: z.enum(["ALL", "EXPENSES", "RULES", "SETTLEMENTS"]).optional(),
      searchQuery: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: "Audit log entries",
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(z.unknown()),
            meta: z.object({ groupId: z.string().uuid() }).optional(),
          }),
        },
      },
    },
  },
});

export const auditLogsRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

auditLogsRoutes.openapi(listAuditLogsRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await listGroupAuditLogsController(query));
  return c.json(payload, 200);
});
