import type { ActionResult } from "@/dto/common";
import type {
  GetReceiptSignedUrlRequest,
  GetReceiptSignedUrlResponse,
  UploadReceiptRequest,
  UploadReceiptResponse,
} from "@/dto/receipts";
import {
  getReceiptSignedUrl,
  uploadReceipt,
} from "@/services/receipts.service";

export async function getReceiptSignedUrlController(
  request: GetReceiptSignedUrlRequest,
): Promise<ActionResult<GetReceiptSignedUrlResponse>> {
  const result = await getReceiptSignedUrl(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        signedUrl: result.data.signedUrl,
        storagePath: result.data.storagePath,
        expiresInSeconds: result.data.expiresInSeconds,
      },
    },
  };
}

export async function uploadReceiptController(
  request: UploadReceiptRequest,
  fileBytes?: Uint8Array,
): Promise<ActionResult<UploadReceiptResponse>> {
  const result = await uploadReceipt(request, fileBytes);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        receiptUrl: result.data.receiptUrl,
        storagePath: result.data.storagePath,
        sizeBytes: result.data.sizeBytes,
      },
    },
  };
}
