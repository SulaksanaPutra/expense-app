import { z } from "zod";
import type {
  GetReceiptSignedUrlResponse,
  UploadReceiptResponse,
} from "@/dto/receipts";
import { ValidationError } from "@/lib/errors";
import {
  getReceiptSignedUrl,
  uploadReceipt,
} from "@/services/receipts.service";

const getReceiptSchema = z.object({
  path: z.string().min(1),
  format: z.enum(["json", "redirect"]).optional(),
});

const uploadReceiptSchema = z.object({
  groupId: z.string().uuid().optional(),
  fileName: z.string().min(1, "Invalid receipt upload payload."),
  mimeType: z.string().optional().default("application/octet-stream"),
  sizeBytes: z.coerce.number().int().min(0).optional().default(0),
  fileBytes: z.instanceof(Uint8Array).optional(),
});

function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message || "Request validation failed.";
    throw new ValidationError(firstMessage, parsed.error.flatten());
  }
  return parsed.data;
}

export async function getReceiptSignedUrlController(
  rawInput: unknown,
): Promise<GetReceiptSignedUrlResponse> {
  const request = parseInput(getReceiptSchema, rawInput);
  const result = await getReceiptSignedUrl(request);

  return {
    data: {
      signedUrl: result.signedUrl,
      storagePath: result.storagePath,
      expiresInSeconds: result.expiresInSeconds,
    },
  };
}

export async function uploadReceiptController(
  rawInput: unknown,
  fileBytes?: Uint8Array,
): Promise<UploadReceiptResponse> {
  const parsed = parseInput(uploadReceiptSchema, rawInput);
  const result = await uploadReceipt(
    {
      groupId: parsed.groupId,
      fileName: parsed.fileName,
      mimeType: parsed.mimeType,
      sizeBytes: parsed.sizeBytes,
    },
    fileBytes ?? parsed.fileBytes,
  );

  return {
    data: {
      receiptUrl: result.receiptUrl,
      storagePath: result.storagePath,
      sizeBytes: result.sizeBytes,
    },
  };
}
