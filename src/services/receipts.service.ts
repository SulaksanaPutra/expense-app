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
import { sessionService } from "@/services/session.service";

const MAX_SINGLE_RECEIPT_BYTES = 25 * 1024 * 1024;
const MAX_USER_RECEIPT_STORAGE_BYTES = 250 * 1024 * 1024;
const RECEIPT_SIGNED_URL_TTL_SECONDS = 60;
const RECEIPTS_BUCKET = "receipts";

const ALLOWED_RECEIPT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

const ALLOWED_RECEIPT_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "heic",
  "heif",
  "pdf",
]);

const HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "heif",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
]);

function isAllowedReceiptMetadata(fileName: string, mimeType: string): boolean {
  const mime = mimeType.trim().toLowerCase();
  const trimmedName = fileName.trim();
  const dotIndex = trimmedName.lastIndexOf(".");
  const hasExtension = dotIndex !== -1;
  const ext = hasExtension ? trimmedName.slice(dotIndex + 1).toLowerCase() : "";

  if (hasExtension && !ALLOWED_RECEIPT_EXTENSIONS.has(ext)) {
    return false;
  }

  if (mime) {
    return ALLOWED_RECEIPT_MIME_TYPES.has(mime);
  }

  return hasExtension && ALLOWED_RECEIPT_EXTENSIONS.has(ext);
}

function hasValidReceiptMagicBytes(bytes: Uint8Array): boolean {
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return true;
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return true;
  }

  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return true;
  }

  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return true;
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }

  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (HEIF_BRANDS.has(brand)) {
      return true;
    }
  }

  return false;
}

function sumEntrySizes(
  entries: ReadonlyArray<{ metadata?: { size?: unknown } | null }>,
): number {
  return entries.reduce((sum, entry) => {
    const size = entry?.metadata?.size;
    return typeof size === "number" && Number.isFinite(size) ? sum + size : sum;
  }, 0);
}

async function getUserReceiptStorageBytes(userId: string): Promise<number> {
  const supabase = await sessionService.getClient();
  const bucket = supabase.storage.from(RECEIPTS_BUCKET);
  if (!bucket || typeof bucket.list !== "function") {
    return 0;
  }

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

  return directBytes + nestedBytes;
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

  const existingBytes = await getUserReceiptStorageBytes(userId);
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
  isAllowedReceiptMetadata,
  hasValidReceiptMagicBytes,
};
