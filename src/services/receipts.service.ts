import type {
  GetReceiptSignedUrlOutput,
  UploadReceiptOutput,
  UploadReceiptRequest,
} from "@/dto/receipts";
import {
  DatabaseOperationError,
  DomainConflictError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import {
  hasValidReceiptMagicBytes,
  isAllowedReceiptMetadata,
} from "@/lib/receipts";
import { sessionService } from "@/services/session.service";

const MAX_SINGLE_RECEIPT_BYTES = 25 * 1024 * 1024;
const MAX_USER_RECEIPT_STORAGE_BYTES = 250 * 1024 * 1024;
const RECEIPT_SIGNED_URL_TTL_SECONDS = 60;
const RECEIPTS_BUCKET = "receipts";

function sumEntrySizes(
  entries: ReadonlyArray<{ metadata?: { size?: unknown } | null }>,
): number {
  return entries.reduce((sum, entry) => {
    const size = entry?.metadata?.size;
    return typeof size === "number" && Number.isFinite(size) ? sum + size : sum;
  }, 0);
}

async function getSignedUrl(
  storagePath: string,
): Promise<GetReceiptSignedUrlOutput> {
  const supabase = await sessionService.getClient();
  const signResult = await supabase.storage
    .from(RECEIPTS_BUCKET)
    .createSignedUrl(storagePath, RECEIPT_SIGNED_URL_TTL_SECONDS);

  if (signResult.error || !signResult.data?.signedUrl) {
    throw new RecordNotFoundError({ code: "RECEIPT_NOT_FOUND" });
  }

  return {
    signedUrl: signResult.data.signedUrl,
    storagePath,
    expiresInSeconds: RECEIPT_SIGNED_URL_TTL_SECONDS,
  };
}

async function upload(
  userId: string,
  request: UploadReceiptRequest,
  fileBytes?: Uint8Array,
): Promise<UploadReceiptOutput> {
  const supabase = await sessionService.getClient();

  if (!fileBytes || fileBytes.byteLength === 0) {
    throw new ValidationDomainError({ code: "INVALID_RECEIPT_FILE" });
  }

  if (!Number.isFinite(request.sizeBytes) || request.sizeBytes <= 0) {
    throw new ValidationDomainError({ code: "INVALID_RECEIPT_FILE" });
  }

  if (!isAllowedReceiptMetadata(request.fileName, request.mimeType)) {
    throw new ValidationDomainError({ code: "INVALID_RECEIPT_TYPE" });
  }

  if (request.sizeBytes > MAX_SINGLE_RECEIPT_BYTES) {
    throw new ValidationDomainError({ code: "RECEIPT_TOO_LARGE" });
  }

  if (!hasValidReceiptMagicBytes(fileBytes.slice(0, 16))) {
    throw new ValidationDomainError({ code: "INVALID_RECEIPT_MAGIC_BYTES" });
  }

  let existingBytes = 0;
  const bucket = supabase.storage.from(RECEIPTS_BUCKET);
  if (bucket && typeof bucket.list === "function") {
    const listResult = await bucket.list(userId, { limit: 1000 });
    if (listResult.error) {
      throw new DatabaseOperationError({
        code: "RECEIPT_STORAGE_LIST_FAILED",
      });
    }

    const entries = Array.isArray(listResult.data) ? listResult.data : [];
    const directBytes = sumEntrySizes(entries);
    const nestedTargets = entries
      .filter(
        (entry) =>
          !(
            typeof entry?.metadata?.size === "number" &&
            Number.isFinite(entry.metadata.size)
          ) && Boolean(entry?.name),
      )
      .map((entry) => `${userId}/${entry.name}`);

    const nestedResults = await Promise.all(
      nestedTargets.map((prefix) => bucket.list(prefix, { limit: 1000 })),
    );
    const nestedBytes = nestedResults.reduce((sum, res) => {
      if (res.error || !Array.isArray(res.data)) {
        return sum;
      }
      return sum + sumEntrySizes(res.data);
    }, 0);

    existingBytes = directBytes + nestedBytes;
  }

  if (existingBytes + request.sizeBytes > MAX_USER_RECEIPT_STORAGE_BYTES) {
    throw new DomainConflictError({ code: "STORAGE_QUOTA_EXCEEDED" });
  }

  const groupId = request.groupId?.trim();
  const sanitizedName =
    request.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "receipt";
  const storagePath = `${userId}/${groupId || "general"}/${Date.now()}-${sanitizedName}`;
  const payloadBytes = Buffer.from(fileBytes);

  const uploadResult = await supabase.storage
    .from(RECEIPTS_BUCKET)
    .upload(storagePath, payloadBytes, {
      contentType: request.mimeType || "application/octet-stream",
      upsert: false,
    });

  if (uploadResult.error) {
    throw new DatabaseOperationError({ code: "RECEIPT_UPLOAD_UNAVAILABLE" });
  }

  return {
    receiptUrl: `receipts://${storagePath}`,
    storagePath,
    sizeBytes: request.sizeBytes,
  };
}

export const receiptsService = {
  getSignedUrl,
  upload,
};
