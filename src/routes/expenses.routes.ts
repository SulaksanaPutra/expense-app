import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  createExpenseController,
  deleteExpenseController,
  getExpensesReportController,
  listExpensesController,
  updateExpenseController,
} from "@/controllers/expenses.controller";
import { jsonError, zodValidationDefaultHook } from "./middleware";

const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z.unknown().optional(),
});

const splitMethodSchema = z.enum(["EQUAL", "PERCENTAGE", "EXACT", "SHARES"]);

const splitBreakdownItemSchema = z.object({
  userId: z.string().min(1),
  shareCents: z.number().int(),
  percentage: z.number().optional(),
  shares: z.number().optional(),
});

const expenseLockStatusSchema = z.object({
  isLocked: z.boolean(),
  isCycleClosed: z.boolean(),
  isSettledByWatermark: z.boolean(),
  isSettledForUser: z.boolean(),
});

const expenseResourceSchema = expenseLockStatusSchema.extend({
  id: z.string(),
  groupId: z.string(),
  groupName: z.string(),
  groupBaseCurrency: z.string(),
  groupBillingAnchorDay: z.number().int(),
  createdBy: z.string(),
  paidBy: z.string(),
  payerName: z.string(),
  description: z.string(),
  category: z.string(),
  expenseDate: z.string(),
  amountCents: z.number().int(),
  currency: z.string(),
  splitMethod: splitMethodSchema,
  splitBreakdown: z.array(splitBreakdownItemSchema),
  receiptUrl: z.string().nullable(),
  adjustmentForExpenseId: z.string().nullable(),
  lockStatus: expenseLockStatusSchema.optional(),
});

const paginationMetaSchema = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  totalItems: z.number().int(),
  totalPages: z.number().int(),
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});

const listExpensesQuerySchema = z.object({
  groupId: z.string().optional(),
  group: z.string().optional(),
  cycleSlug: z.string().optional(),
  cycle: z.string().optional(),
  category: z.string().optional(),
  cat: z.string().optional(),
  ownership: z.enum(["all", "paid-by-me", "split-with-me"]).optional(),
  status: z.enum(["all", "settled", "pending"]).optional(),
  searchQuery: z.string().optional(),
  q: z.string().optional(),
  sortBy: z
    .enum(["date-desc", "date-asc", "amount-desc", "amount-asc", "share-desc"])
    .optional(),
  sort: z
    .enum(["date-desc", "date-asc", "amount-desc", "amount-asc", "share-desc"])
    .optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
});

const createExpenseBodySchema = z.object({
  groupId: z.string().min(1),
  paidBy: z.string().min(1).optional(),
  description: z.string().min(1),
  category: z.string().min(1),
  amountCents: z.number().int(),
  expenseDate: z.string().optional(),
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(splitBreakdownItemSchema).optional(),
  receiptUrl: z.string().nullable().optional(),
  adjustmentForExpenseId: z.string().nullable().optional(),
});

const updateExpenseBodySchema = z.object({
  groupId: z.string().min(1).optional(),
  paidBy: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  amountCents: z.number().int().optional(),
  expenseDate: z.string().optional(),
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(splitBreakdownItemSchema).optional(),
  receiptUrl: z.string().nullable().optional(),
});

const groupQueryFallbackSchema = z.object({
  groupId: z.string().min(1).optional(),
  group: z.string().min(1).optional(),
});

const expenseIdParamSchema = z.object({
  expenseId: z.string().min(1),
});

const listExpensesRoute = createRoute({
  method: "get",
  path: "/expenses",
  tags: ["expenses"],
  summary: "List expenses with analytics and pagination",
  request: {
    query: listExpensesQuerySchema,
  },
  responses: {
    200: {
      description: "Paginated expense resources and analytics",
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(expenseResourceSchema),
            meta: z.object({
              summary: z.record(z.string(), z.unknown()),
              categoryBreakdown: z.array(z.record(z.string(), z.unknown())),
              peerBalances: z.array(z.record(z.string(), z.unknown())),
              simplifiedDebts: z.array(z.record(z.string(), z.unknown())),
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

const expensesReportRoute = createRoute({
  method: "get",
  path: "/expenses/report",
  tags: ["expenses"],
  summary: "Unpaginated JSON report for client-side CSV/JSON export",
  request: {
    query: listExpensesQuerySchema,
  },
  responses: {
    200: {
      description: "Filtered expenses report capped at 10,000 rows",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              scopeLabel: z.string(),
              cycleSlug: z.string(),
              expenses: z.array(expenseResourceSchema),
            }),
            meta: z.object({
              truncated: z.boolean(),
              totalCount: z.number().int(),
              limit: z.number().int(),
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

const createExpenseRoute = createRoute({
  method: "post",
  path: "/expenses",
  tags: ["expenses"],
  summary: "Create a new expense",
  request: {
    body: {
      content: {
        "application/json": {
          schema: createExpenseBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "Created expense resource",
      content: {
        "application/json": {
          schema: z.object({
            data: expenseResourceSchema,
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

const updateExpenseRoute = createRoute({
  method: "patch",
  path: "/expenses/{expenseId}",
  tags: ["expenses"],
  summary: "Update an expense",
  request: {
    params: expenseIdParamSchema,
    query: groupQueryFallbackSchema,
    body: {
      content: {
        "application/json": {
          schema: updateExpenseBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Updated expense resource",
      content: {
        "application/json": {
          schema: z.object({
            data: expenseResourceSchema,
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
      description: "Locked",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

const deleteExpenseRoute = createRoute({
  method: "delete",
  path: "/expenses/{expenseId}",
  tags: ["expenses"],
  summary: "Soft-delete an expense",
  request: {
    params: expenseIdParamSchema,
    query: groupQueryFallbackSchema,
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
      description: "Deleted expense confirmation",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              expenseId: z.string(),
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
      description: "Locked",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const expensesRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

expensesRoutes.openapi(expensesReportRoute, async (c) => {
  const query = c.req.valid("query");
  const result = await getExpensesReportController({
    groupId: query.groupId ?? query.group,
    cycleSlug: query.cycleSlug ?? query.cycle,
    category: query.category ?? query.cat,
    ownership: query.ownership,
    status: query.status,
    searchQuery: query.searchQuery ?? query.q,
    sortBy: query.sortBy ?? query.sort,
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

expensesRoutes.openapi(listExpensesRoute, async (c) => {
  const query = c.req.valid("query");
  const result = await listExpensesController({
    groupId: query.groupId ?? query.group,
    cycleSlug: query.cycleSlug ?? query.cycle,
    category: query.category ?? query.cat,
    ownership: query.ownership,
    status: query.status,
    searchQuery: query.searchQuery ?? query.q,
    sortBy: query.sortBy ?? query.sort,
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

expensesRoutes.openapi(createExpenseRoute, async (c) => {
  const body = c.req.valid("json");
  const result = await createExpenseController(body);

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

expensesRoutes.openapi(updateExpenseRoute, async (c) => {
  const { expenseId } = c.req.valid("param");
  const query = c.req.valid("query");
  const body = c.req.valid("json");
  const groupId = body.groupId ?? query.groupId ?? query.group;

  if (!groupId) {
    return jsonError(c, "groupId is required.", 400, {
      code: "VALIDATION_ERROR",
    }) as never;
  }

  const result = await updateExpenseController({
    ...body,
    groupId,
    expenseId,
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

expensesRoutes.openapi(deleteExpenseRoute, async (c) => {
  const { expenseId } = c.req.valid("param");
  const query = c.req.valid("query");
  const body = c.req.valid("json") as { groupId?: string } | undefined;
  const groupId = body?.groupId ?? query.groupId ?? query.group;

  if (!groupId) {
    return jsonError(c, "groupId is required.", 400, {
      code: "VALIDATION_ERROR",
    }) as never;
  }

  const result = await deleteExpenseController({
    groupId,
    expenseId,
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
