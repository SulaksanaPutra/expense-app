import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { handlePasskeyProxyController } from "@/controllers/auth.controller";
import {
  createSettlementHandleController,
  deletePasskeyController,
  deleteSettlementHandleController,
  getSecuritySessionsController,
  getSettingsController,
  getSettingsReportController,
  listPasskeysController,
  listSettlementHandlesController,
  revokeSessionsController,
  updateSettingsController,
  updateSettlementHandleController,
} from "@/controllers/settings.controller";
import type { ActionResult } from "@/dto/common";
import type { RequestDeviceMeta } from "@/services/settings.service";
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

function extractDeviceMeta(headers: Headers): RequestDeviceMeta {
  return {
    userAgent: headers.get("user-agent"),
    ipAddress:
      headers.get("x-forwarded-for") || headers.get("x-real-ip") || null,
    location:
      headers.get("x-vercel-ip-city") || headers.get("cf-ipcity") || null,
  };
}

const genericEnvelopeSchema = z.object({
  data: z.unknown(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

const providerSchema = z.enum([
  "VENMO",
  "ZELLE",
  "CASH_APP",
  "PAYPAL",
  "WISE",
  "REVOLUT",
  "BANK_TRANSFER",
  "CUSTOM",
]);

const getSettingsRoute = createRoute({
  method: "get",
  path: "/settings",
  tags: ["settings"],
  summary: "Get user settings and settlement handles",
  request: {
    query: z.object({
      includeHandles: z
        .enum(["true", "false"])
        .optional()
        .transform((v) => v !== "false"),
    }),
  },
  responses: {
    200: {
      description: "Settings profile",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const updateSettingsRoute = createRoute({
  method: "patch",
  path: "/settings",
  tags: ["settings"],
  summary: "Update user profile and preferences",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            fullName: z.string().min(2).max(100).optional(),
            phoneNumber: z.string().max(32).nullable().optional(),
            avatarUrl: z.string().nullable().optional(),
            timezone: z.string().max(80).optional(),
            displayCurrency: z.string().min(3).max(3).optional(),
            personalShareCapCents: z.number().int().min(0).nullable().optional(),
            autoIncludeInExpenses: z.boolean().optional(),
            notificationPrefs: z
              .object({
                newExpenseAdded: z.boolean().optional(),
                settlementRecorded: z.boolean().optional(),
                cycleCloseReminder: z.boolean().optional(),
                monthlySummaryDigest: z.boolean().optional(),
              })
              .optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Settings updated",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const getSettingsReportRoute = createRoute({
  method: "get",
  path: "/settings/report",
  tags: ["settings"],
  summary: "Get unpaginated capped JSON report of user expenses",
  request: {
    query: z.object({
      groupId: z.string().uuid().optional(),
    }),
  },
  responses: {
    200: {
      description: "Settings JSON report",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const listHandlesRoute = createRoute({
  method: "get",
  path: "/settings/settlement-handles",
  tags: ["settings"],
  summary: "List user settlement handles",
  responses: {
    200: {
      description: "Settlement handles",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const createHandleRoute = createRoute({
  method: "post",
  path: "/settings/settlement-handles",
  tags: ["settings"],
  summary: "Create a settlement handle",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            provider: providerSchema,
            handle: z.string().min(1).max(120),
            displayNote: z.string().max(120).nullable().optional(),
            isDefault: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: "Settlement handle created",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const updateHandleRoute = createRoute({
  method: "patch",
  path: "/settings/settlement-handles/{handleId}",
  tags: ["settings"],
  summary: "Update a settlement handle",
  request: {
    params: z.object({ handleId: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            provider: providerSchema.optional(),
            handle: z.string().min(1).max(120).optional(),
            displayNote: z.string().max(120).nullable().optional(),
            isDefault: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Settlement handle updated",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const deleteHandleRoute = createRoute({
  method: "delete",
  path: "/settings/settlement-handles/{handleId}",
  tags: ["settings"],
  summary: "Delete a settlement handle",
  request: {
    params: z.object({ handleId: z.string().uuid() }),
  },
  responses: {
    200: {
      description: "Settlement handle deleted",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const getSessionsRoute = createRoute({
  method: "get",
  path: "/settings/sessions",
  tags: ["settings"],
  summary: "List active device sessions and SSO status",
  responses: {
    200: {
      description: "Security sessions",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const revokeSessionsRoute = createRoute({
  method: "delete",
  path: "/settings/sessions",
  tags: ["settings"],
  summary: "Revoke other or current device sessions",
  request: {
    query: z.object({
      scope: z.enum(["others", "local"]).optional(),
      sessionId: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: "Sessions revoked",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const listPasskeysRoute = createRoute({
  method: "get",
  path: "/settings/passkeys",
  tags: ["settings"],
  summary: "List enrolled passkeys",
  responses: {
    200: {
      description: "Enrolled passkeys",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const createPasskeyRoute = createRoute({
  method: "post",
  path: "/settings/passkeys",
  tags: ["settings"],
  summary: "Passkey enrollment proxy",
  responses: {
    501: {
      description: "Passkeys not enabled",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

const deletePasskeyRoute = createRoute({
  method: "delete",
  path: "/settings/passkeys",
  tags: ["settings"],
  summary: "Delete an enrolled passkey",
  request: {
    query: z.object({
      passkeyId: z.string().min(1),
    }),
  },
  responses: {
    200: {
      description: "Passkey deleted",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const settingsRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

settingsRoutes.openapi(getSettingsRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await getSettingsController(query));
  return c.json(payload, 200);
});

settingsRoutes.openapi(updateSettingsRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await updateSettingsController(body));
  return c.json(payload, 200);
});

settingsRoutes.openapi(getSettingsReportRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await getSettingsReportController(query));
  return c.json(payload, 200);
});

settingsRoutes.openapi(listHandlesRoute, async (c) => {
  const payload = unwrap(await listSettlementHandlesController());
  return c.json(payload, 200);
});

settingsRoutes.openapi(createHandleRoute, async (c) => {
  const body = c.req.valid("json");
  const payload = unwrap(await createSettlementHandleController(body));
  return c.json(payload, 201);
});

settingsRoutes.openapi(updateHandleRoute, async (c) => {
  const { handleId } = c.req.valid("param");
  const body = c.req.valid("json");
  const payload = unwrap(
    await updateSettlementHandleController({ handleId, ...body }),
  );
  return c.json(payload, 200);
});

settingsRoutes.openapi(deleteHandleRoute, async (c) => {
  const { handleId } = c.req.valid("param");
  const payload = unwrap(await deleteSettlementHandleController({ handleId }));
  return c.json(payload, 200);
});

settingsRoutes.openapi(getSessionsRoute, async (c) => {
  const meta = extractDeviceMeta(c.req.raw.headers);
  const payload = unwrap(await getSecuritySessionsController(meta));
  return c.json(payload, 200);
});

settingsRoutes.openapi(revokeSessionsRoute, async (c) => {
  const query = c.req.valid("query");
  const meta = extractDeviceMeta(c.req.raw.headers);
  const payload = unwrap(await revokeSessionsController(query, meta));
  return c.json(payload, 200);
});

settingsRoutes.openapi(listPasskeysRoute, async (c) => {
  const payload = unwrap(await listPasskeysController());
  return c.json(payload, 200);
});

settingsRoutes.openapi(createPasskeyRoute, async (c) => {
  unwrap(await handlePasskeyProxyController());
  return c.json({ data: null }, 501);
});

settingsRoutes.openapi(deletePasskeyRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await deletePasskeyController(query));
  return c.json(payload, 200);
});
