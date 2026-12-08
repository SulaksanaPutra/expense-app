import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  claimGroupGuestController,
  createGroupGuestController,
  removeGroupMemberController,
} from "@/controllers/group-members.controller";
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

const genericEnvelopeSchema = z.object({
  data: z.unknown(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

const patchGroupMemberRoute = createRoute({
  method: "patch",
  path: "/group-members/{userId}",
  tags: ["group-members"],
  summary: "Update or claim a group member record",
  request: {
    params: z.object({
      userId: z.string().uuid(),
    }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().uuid(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Group member updated",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const deleteGroupMemberRoute = createRoute({
  method: "delete",
  path: "/group-members/{userId}",
  tags: ["group-members"],
  summary: "Remove a member from a split group",
  request: {
    params: z.object({
      userId: z.string().uuid(),
    }),
    query: z.object({
      groupId: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: "Member removed or transitioned to FORMER_MEMBER",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const createGuestRoute = createRoute({
  method: "post",
  path: "/group-members/guests",
  tags: ["group-members"],
  summary: "Add a guest member to a split group",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().uuid(),
            name: z.string().min(1).max(100),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Guest member created",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const claimGuestRoute = createRoute({
  method: "post",
  path: "/group-members/guests/claim",
  tags: ["group-members"],
  summary: "Claim an existing guest member slot",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            groupId: z.string().uuid(),
            guestUserId: z.string().uuid(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Guest member claimed",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const groupMembersRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

groupMembersRoutes.openapi(patchGroupMemberRoute, async (c) => {
  const { userId } = c.req.valid("param");
  const { groupId } = c.req.valid("json");
  const payload = unwrap(
    await claimGroupGuestController({ groupId, guestUserId: userId }),
  );
  return c.json(payload, 200);
});

groupMembersRoutes.openapi(deleteGroupMemberRoute, async (c) => {
  const { userId } = c.req.valid("param");
  const { groupId } = c.req.valid("query");
  const payload = unwrap(
    await removeGroupMemberController({ groupId, targetUserId: userId }),
  );
  return c.json(payload, 200);
});

groupMembersRoutes.openapi(createGuestRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await createGroupGuestController(body));
  return c.json(payload, 201);
});

groupMembersRoutes.openapi(claimGuestRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await claimGroupGuestController(body));
  return c.json(payload, 200);
});
