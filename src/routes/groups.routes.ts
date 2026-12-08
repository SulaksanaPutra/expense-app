import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { leaveGroupController } from "@/controllers/group-members.controller";
import {
  archiveGroupController,
  createGroupController,
  deleteGroupController,
  getGroupController,
  listGroupsController,
  restoreGroupController,
  updateGroupController,
  updateGroupRatiosController,
} from "@/controllers/groups.controller";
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

const groupIdParamSchema = z.object({
  groupId: z.string().uuid(),
});

const groupCategorySchema = z.enum([
  "HOME",
  "TRIP",
  "DINING",
  "UTILITIES",
  "OTHER",
]);

const groupTypeSchema = z.enum(["RESIDENTIAL", "TRIP", "RECURRING"]);
const splitModeSchema = z.enum([
  "EQUAL",
  "PERCENTAGE",
  "SHARES",
  "CUSTOM",
  "CUSTOM_RATIOS",
]);

const ratioAllocationSchema = z.object({
  userId: z.string().uuid(),
  sharePercentage: z.number().min(0).max(100).optional(),
  shareUnits: z.number().int().min(1).optional(),
});

const genericEnvelopeSchema = z.object({
  data: z.unknown(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

const listGroupsRoute = createRoute({
  method: "get",
  path: "/groups",
  tags: ["groups"],
  summary: "List split groups for the authenticated user",
  request: {
    query: z.object({
      cycleSlug: z.string().optional(),
      includeArchived: z
        .enum(["true", "false"])
        .optional()
        .transform((v) => v === "true"),
    }),
  },
  responses: {
    200: {
      description: "Groups list",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const createGroupRoute = createRoute({
  method: "post",
  path: "/groups",
  tags: ["groups"],
  summary: "Create a new split group",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1).max(120),
            category: groupCategorySchema,
            groupType: groupTypeSchema.optional(),
            baseCurrency: z.string().min(3).max(3),
            defaultSplitMode: splitModeSchema,
            operationalBudgetCents: z.number().int().min(0).nullable(),
            billingCycleAnchorDay: z.number().int().min(1).max(28),
            memberEmails: z.array(z.string().email()).default([]),
            guestNames: z.array(z.string().min(1)).optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Group created",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const getGroupRoute = createRoute({
  method: "get",
  path: "/groups/{groupId}",
  tags: ["groups"],
  summary: "Get a single split group by ID",
  request: {
    params: groupIdParamSchema,
    query: z.object({
      cycleSlug: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: "Group detail",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const updateGroupRoute = createRoute({
  method: "patch",
  path: "/groups/{groupId}",
  tags: ["groups"],
  summary: "Update group settings",
  request: {
    params: groupIdParamSchema,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1).max(120).optional(),
            category: groupCategorySchema.optional(),
            baseCurrency: z.string().min(3).max(3).optional(),
            defaultSplitMode: splitModeSchema.optional(),
            cycleResetDay: z.number().int().min(1).max(28).optional(),
            autoSettleOnReset: z.boolean().optional(),
            allowAnyMemberAddExpense: z.boolean().optional(),
            requireReceiptOver100: z.boolean().optional(),
            sendCycleCloseReminders: z.boolean().optional(),
            allocations: z.array(ratioAllocationSchema).optional(),
            addMemberEmails: z.array(z.string().email()).optional(),
            removeMemberIds: z.array(z.string().uuid()).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Group updated",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const deleteGroupRoute = createRoute({
  method: "delete",
  path: "/groups/{groupId}",
  tags: ["groups"],
  summary: "Permanently delete an archived split group",
  request: {
    params: groupIdParamSchema,
  },
  responses: {
    200: {
      description: "Group deleted",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const archiveGroupRoute = createRoute({
  method: "post",
  path: "/groups/{groupId}/archive",
  tags: ["groups"],
  summary: "Archive a split group or update archive rules",
  request: {
    params: groupIdParamSchema,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            tripAutoArchiveEnabled: z.boolean().optional(),
            tripAutoArchiveDays: z.number().int().min(1).max(365).optional(),
            residentialLeasePromptEnabled: z.boolean().optional(),
            snoozeLeasePromptDays: z.number().int().min(1).max(365).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Group archived or archive rules updated",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const restoreGroupRoute = createRoute({
  method: "post",
  path: "/groups/{groupId}/restore",
  tags: ["groups"],
  summary: "Restore an archived split group",
  request: {
    params: groupIdParamSchema,
  },
  responses: {
    200: {
      description: "Group restored",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const leaveGroupRoute = createRoute({
  method: "post",
  path: "/groups/{groupId}/leave",
  tags: ["groups"],
  summary: "Leave a split group",
  request: {
    params: groupIdParamSchema,
  },
  responses: {
    200: {
      description: "Left group",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const updateGroupRatiosRoute = createRoute({
  method: "patch",
  path: "/groups/{groupId}/ratios",
  tags: ["groups"],
  summary: "Update group split ratios and default split mode",
  request: {
    params: groupIdParamSchema,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            defaultSplitMode: splitModeSchema,
            allocations: z.array(ratioAllocationSchema),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Ratios updated",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const groupsRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

groupsRoutes.openapi(listGroupsRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await listGroupsController(query));
  return c.json(payload, 200);
});

groupsRoutes.openapi(createGroupRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await createGroupController(body));
  return c.json(payload, 201);
});

groupsRoutes.openapi(getGroupRoute, async (c) => {
  const { groupId } = c.req.valid("param");
  const { cycleSlug } = c.req.valid("query");
  const payload = unwrap(await getGroupController(groupId, cycleSlug));
  return c.json(payload, 200);
});

groupsRoutes.openapi(updateGroupRoute, async (c) => {
  const { groupId } = c.req.valid("param");
  const body = c.req.valid("json");
  const payload = unwrap(await updateGroupController({ groupId, ...body }));
  return c.json(payload, 200);
});

groupsRoutes.openapi(deleteGroupRoute, async (c) => {
  const { groupId } = c.req.valid("param");
  const payload = unwrap(await deleteGroupController({ groupId }));
  return c.json(payload, 200);
});

groupsRoutes.openapi(archiveGroupRoute, async (c) => {
  const { groupId } = c.req.valid("param");
  const body = c.req.valid("json");
  const payload = unwrap(await archiveGroupController({ groupId, ...body }));
  return c.json(payload, 200);
});

groupsRoutes.openapi(restoreGroupRoute, async (c) => {
  const { groupId } = c.req.valid("param");
  const payload = unwrap(await restoreGroupController({ groupId }));
  return c.json(payload, 200);
});

groupsRoutes.openapi(leaveGroupRoute, async (c) => {
  const { groupId } = c.req.valid("param");
  const payload = unwrap(await leaveGroupController({ groupId }));
  return c.json(payload, 200);
});

groupsRoutes.openapi(updateGroupRatiosRoute, async (c) => {
  const { groupId } = c.req.valid("param");
  const body = c.req.valid("json");
  const payload = unwrap(
    await updateGroupRatiosController({ groupId, ...body }),
  );
  return c.json(payload, 200);
});
