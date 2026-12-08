import { z } from "zod";
import {
  type GetReceiptSignedUrlResponse,
  ReceiptSignedUrlResource,
  ReceiptUploadResource,
  type UploadReceiptResponse,
} from "@/dto/receipts";
import { parseInput } from "@/lib/validation";
import {
  getReceiptSignedUrl,
  uploadReceipt,
} from "@/services/receipts.service";

export async function getReceiptSignedUrlController(
  rawInput: unknown,
): Promise<GetReceiptSignedUrlResponse> {
  const request = parseInput(
    z.object({
      path: z.string().min(1),
      format: z.enum(["json", "redirect"]).optional(),
    }),
    rawInput,
  );
  const result = await getReceiptSignedUrl(request);

  return {
    data: ReceiptSignedUrlResource.from(result),
  };
}

export async function uploadReceiptController(
  rawInput: unknown,
  fileBytes?: Uint8Array,
): Promise<UploadReceiptResponse> {
  const parsed = parseInput(
    z.object({
      groupId: z.string().uuid().optional(),
      fileName: z.string().min(1, "Invalid receipt upload payload."),
      mimeType: z.string().optional().default("application/octet-stream"),
      sizeBytes: z.coerce.number().int().min(0).optional().default(0),
      fileBytes: z.instanceof(Uint8Array).optional(),
    }),
    rawInput,
  );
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
    data: ReceiptUploadResource.from(result),
  };
}
