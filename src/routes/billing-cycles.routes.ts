import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { closeBillingCycleController } from "@/controllers/billing-cycles.controller";
import { jsonError, zodValidationDefaultHook } from "./middleware";

const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z.unknown().optional(),
});

const billingCycleResourceSchema = z.object({
  id: z.string(),
  groupId: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  status: z.enum(["OPEN", "CLOSED"]),
  closedBy: z.string().nullable().optional(),
  closedAt: z.string().nullable().optional(),
});

const closeBillingCycleRoute = createRoute({
  method: "post",
  path: "/billing-cycles/close",
  tags: ["billing-cycles"],
  summary: "Close a group's billing cycle and lock cycle expenses",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().min(1),
            cycleSlug: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Closed billing cycle resource and locked expense count",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              billingCycle: billingCycleResourceSchema,
              lockedExpenseCount: z.number().int(),
            }),
          }),
        },
      },
    },
    400: {
      description: "Validation error",
      content: { "application/json": { schema: errorSchema } },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: errorSchema } },
    },
    403: {
      description: "Forbidden",
      content: { "application/json": { schema: errorSchema } },
    },
    404: {
      description: "Not found",
      content: { "application/json": { schema: errorSchema } },
    },
    409: {
      description: "Already closed or group archived",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const billingCyclesRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

billingCyclesRoutes.openapi(closeBillingCycleRoute, async (c) => {
  const body = c.req.valid("json");
  const result = await closeBillingCycleController(body);

  if (!result.ok) {
    return jsonError(
      c,
      result.error,
      (result.status ?? 500) as ContentfulStatusCode,
      {
        code: result.code,
        details: result.details,
      },
    ) as never;
  }

  return c.json(result.data, 200) as never;
});
