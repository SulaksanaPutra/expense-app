import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  getReceiptSignedUrlController,
  uploadReceiptController,
} from "@/controllers/receipts.controller";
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

const getReceiptRoute = createRoute({
  method: "get",
  path: "/receipts",
  tags: ["receipts"],
  summary: "Generate a short-lived signed URL for a receipt object",
  request: {
    query: z.object({
      path: z.string().min(1),
      format: z.enum(["json", "redirect"]).optional(),
    }),
  },
  responses: {
    200: {
      description: "Signed receipt URL",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
    302: {
      description: "Redirect to signed receipt URL",
    },
  },
});

const uploadReceiptRoute = createRoute({
  method: "post",
  path: "/receipts",
  tags: ["receipts"],
  summary: "Upload a receipt file (multipart/form-data or JSON metadata)",
  responses: {
    201: {
      description: "Receipt uploaded",
      content: { "application/json": { schema: genericEnvelopeSchema } },
    },
  },
});

export const receiptsRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

receiptsRoutes.openapi(getReceiptRoute, async (c) => {
  const query = c.req.valid("query");
  const payload = unwrap(await getReceiptSignedUrlController(query));
  if (query.format === "redirect") {
    return c.redirect(payload.data.signedUrl, 302);
  }
  return c.json(payload, 200);
});

receiptsRoutes.openapi(uploadReceiptRoute, async (c) => {
  const contentType = c.req.header("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await c.req.formData();
    const fileEntry = formData.get("file");
    const groupIdEntry = formData.get("groupId");
    const groupId =
      typeof groupIdEntry === "string" && groupIdEntry.trim()
        ? groupIdEntry.trim()
        : undefined;

    if (!(fileEntry instanceof File)) {
      throw new ApiHttpError(
        "Receipt file is required in form field 'file'.",
        400,
        "INVALID_RECEIPT_FILE",
      );
    }

    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    const payload = unwrap(
      await uploadReceiptController(
        {
          groupId,
          fileName: fileEntry.name || "receipt",
          mimeType: fileEntry.type || "application/octet-stream",
          sizeBytes: bytes.byteLength,
        },
        bytes,
      ),
    );
    return c.json(payload, 201);
  }

  const rawBody = (await c.req.json().catch(() => null)) as {
    groupId?: string;
    fileName?: string;
    mimeType?: string;
    sizeBytes?: number;
  } | null;

  if (!rawBody || typeof rawBody.fileName !== "string") {
    throw new ApiHttpError(
      "Invalid receipt upload payload.",
      400,
      "VALIDATION_ERROR",
    );
  }

  const payload = unwrap(
    await uploadReceiptController({
      groupId: rawBody.groupId,
      fileName: rawBody.fileName,
      mimeType: rawBody.mimeType ?? "application/octet-stream",
      sizeBytes: Number(rawBody.sizeBytes ?? 0),
    }),
  );
  return c.json(payload, 201);
});
