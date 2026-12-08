import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getDashboardController } from "@/controllers/dashboard.controller";
import { jsonError, zodValidationDefaultHook } from "./middleware";

const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z.unknown().optional(),
});

const paginationMetaSchema = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  totalItems: z.number().int(),
  totalPages: z.number().int(),
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});

const getDashboardRoute = createRoute({
  method: "get",
  path: "/dashboard",
  tags: ["dashboard"],
  summary: "Get dashboard summary, analytics, and recent expenses",
  request: {
    query: z.object({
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
    }),
  },
  responses: {
    200: {
      description: "Dashboard summary and recent ledger items",
      content: {
        "application/json": {
          schema: z.object({
            data: z.object({
              summary: z.record(z.string(), z.unknown()),
              categoryBreakdown: z.array(z.record(z.string(), z.unknown())),
              peerBalances: z.array(z.record(z.string(), z.unknown())),
              simplifiedDebts: z.array(z.record(z.string(), z.unknown())),
              recentExpenses: z.array(z.record(z.string(), z.unknown())),
              settlements: z.array(z.record(z.string(), z.unknown())),
              billingCycles: z.array(z.record(z.string(), z.unknown())),
            }),
            meta: z.object({
              groupId: z.string(),
              cycleSlug: z.string(),
              totalExpenseCount: z.number().int(),
              pagination: paginationMetaSchema.optional(),
            }),
          }),
        },
      },
    },
    400: {
      description: "Invalid query parameters",
      content: { "application/json": { schema: errorSchema } },
    },
    401: {
      description: "Unauthorized",
      content: { "application/json": { schema: errorSchema } },
    },
    429: {
      description: "Rate limited",
      content: { "application/json": { schema: errorSchema } },
    },
  },
});

export const dashboardRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

dashboardRoutes.openapi(getDashboardRoute, async (c) => {
  const query = c.req.valid("query");
  const result = await getDashboardController({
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
