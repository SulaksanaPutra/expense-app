import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  confirmSettlementController,
  createSettlementController,
  deleteSettlementController,
  listSettlementsController,
} from "@/controllers/settlements.controller";
import { jsonError, zodValidationDefaultHook } from "./middleware";

const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z.unknown().optional(),
});

const paymentRailSchema = z.enum([
  "VENMO",
  "ZELLE",
  "CASH_APP",
  "CASH",
  "BANK_SETTLEMENT",
  "AUTO_SETTLED",
  "APPLE_CARD",
  "OTHER",
]);

const settlementStatusSchema = z.enum(["PENDING_CONFIRMATION", "CONFIRMED"]);

const settlementResourceSchema = z.object({
  id: z.string(),
  groupId: z.string(),
  payerId: z.string(),
  recipientId: z.string(),
  amountCents: z.number().int(),
  currency: z.string(),
  paymentRail: paymentRailSchema.optional(),
  settlementHandleId: z.string().nullable().optional(),
  status: settlementStatusSchema,
  confirmedBy: z.string().nullable().optional(),
  confirmedAt: z.string().nullable().optional(),
  settledAt: z.string(),
});

const paginationMetaSchema = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  totalItems: z.number().int(),
  totalPages: z.number().int(),
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});

const listSettlementsRoute = createRoute({
  method: "get",
  path: "/settlements",
  tags: ["settlements"],
  summary: "List settlements for a group",
  request: {
    query: z.object({
      groupId: z.string().min(1),
      cycleSlug: z.string().optional(),
      cycle: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
  },
  responses: {
    200: {
      description: "Paginated settlement resources",
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(settlementResourceSchema),
            meta: z.object({
              pagination: paginationMetaSchema.optional(),
            }),
          }),
        },
      },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: errorSchema } },
    },
    403: {
      description: "Forbidden",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

const createSettlementRoute = createRoute({
  method: "post",
  path: "/settlements",
  tags: ["settlements"],
  summary: "Record a new settlement",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().min(1),
            payerId: z.string().min(1),
            recipientId: z.string().min(1),
            amountCents: z.number().int().positive(),
            paymentRail: paymentRailSchema.optional(),
            settlementHandleId: z.string().nullable().optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Created settlement resource",
      content: {
        "application/json": {
          schema: z.object({
            data: settlementResourceSchema,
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
    409: {
      description: "Conflict",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

const confirmSettlementRoute = createRoute({
  method: "patch",
  path: "/settlements/{settlementId}",
  tags: ["settlements"],
  summary: "Confirm a pending settlement",
  request: {
    params: z.object({
      settlementId: z.string().min(1),
    }),
    query: z.object({
      groupId: z.string().min(1).optional(),
      group: z.string().min(1).optional(),
    }),
    body: {
      required: false,
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().min(1).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Confirmed settlement resource",
      content: {
        "application/json": {
          schema: z.object({
            data: settlementResourceSchema,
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
      description: "Conflict",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

const deleteSettlementRoute = createRoute({
  method: "delete",
  path: "/settlements/{settlementId}",
  tags: ["settlements"],
  summary: "Cancel a pending settlement",
  request: {
    params: z.object({
      settlementId: z.string().min(1),
    }),
    query: z.object({
      groupId: z.string().min(1).optional(),
      group: z.string().min(1).optional(),
    }),
    body: {
      required: false,
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().min(1).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Cancelled settlement confirmation",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              settlementId: z.string(),
              deletedAt: z.string(),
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
      description: "Conflict",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const settlementsRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

settlementsRoutes.openapi(listSettlementsRoute, async (c) => {
  const query = c.req.valid("query");
  const result = await listSettlementsController({
    groupId: query.groupId,
    cycleSlug: query.cycleSlug ?? query.cycle,
    page: query.page,
    pageSize: query.pageSize,
  });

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

settlementsRoutes.openapi(createSettlementRoute, async (c) => {
  const body = c.req.valid("json");
  const result = await createSettlementController(body);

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

  return c.json(result.data, 201) as never;
});

settlementsRoutes.openapi(confirmSettlementRoute, async (c) => {
  const { settlementId } = c.req.valid("param");
  const query = c.req.valid("query");
  const body = c.req.valid("json") as { groupId?: string } | undefined;
  const groupId = body?.groupId ?? query.groupId ?? query.group;

  if (!groupId) {
    return jsonError(c, "groupId is required.", 400, {
      code: "VALIDATION_ERROR",
    }) as never;
  }

  const result = await confirmSettlementController({
    groupId,
    settlementId,
  });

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

settlementsRoutes.openapi(deleteSettlementRoute, async (c) => {
  const { settlementId } = c.req.valid("param");
  const query = c.req.valid("query");
  const body = c.req.valid("json") as { groupId?: string } | undefined;
  const groupId = body?.groupId ?? query.groupId ?? query.group;

  if (!groupId) {
    return jsonError(c, "groupId is required.", 400, {
      code: "VALIDATION_ERROR",
    }) as never;
  }

  const result = await deleteSettlementController({
    groupId,
    settlementId,
  });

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
