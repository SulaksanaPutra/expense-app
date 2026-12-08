import type { ActionResult } from "@/dto/common";
import type {
  GetReceiptSignedUrlOutput,
  GetReceiptSignedUrlRequest,
  UploadReceiptOutput,
  UploadReceiptRequest,
} from "@/dto/receipts";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export const MAX_SINGLE_RECEIPT_BYTES = 25 * 1024 * 1024;
export const MAX_USER_RECEIPT_STORAGE_BYTES = 250 * 1024 * 1024;
const RECEIPT_SIGNED_URL_TTL_SECONDS = 60;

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

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAllowedReceiptMetadata(
  fileName: string,
  mimeType: string,
): boolean {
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

export function hasValidReceiptMagicBytes(bytes: Uint8Array): boolean {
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

export function normalizeReceiptStoragePath(rawPath: string): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  const withoutScheme = trimmed.startsWith("receipts://")
    ? trimmed.slice("receipts://".length)
    : trimmed;
  const normalized = withoutScheme.replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("..") ||
    normalized.includes("\\") ||
    normalized.split("/").length < 3
  ) {
    return null;
  }
  return normalized;
}

interface StorageListEntry {
  name?: string;
  metadata?: { size?: unknown } | null;
}

async function getUserReceiptStorageBytes(
  userId: string,
): Promise<number> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) return 0;

  try {
    const bucket = supabase.storage.from("receipts") as unknown as {
      list?: (
        path?: string,
        options?: { limit?: number },
      ) => Promise<{ data: StorageListEntry[] | null; error: unknown }>;
    };

    if (!bucket || typeof bucket.list !== "function") {
      return 0;
    }

    const listFiles = bucket.list.bind(bucket);
    const { data: entries, error } = await listFiles(userId, { limit: 1000 });
    if (error || !Array.isArray(entries)) {
      return 0;
    }

    let totalBytes = 0;
    const nestedTargets: string[] = [];
    for (const entry of entries) {
      const directSize = entry?.metadata?.size;
      if (typeof directSize === "number" && Number.isFinite(directSize)) {
        totalBytes += directSize;
        continue;
      }
      if (entry?.name) {
        nestedTargets.push(`${userId}/${entry.name}`);
      }
    }

    if (nestedTargets.length > 0) {
      const nestedResults = await Promise.all(
        nestedTargets.map((prefix) => listFiles(prefix, { limit: 1000 })),
      );
      for (const { data: nested, error: nestedError } of nestedResults) {
        if (!nestedError && Array.isArray(nested)) {
          for (const item of nested) {
            const itemSize = item?.metadata?.size;
            if (typeof itemSize === "number" && Number.isFinite(itemSize)) {
              totalBytes += itemSize;
            }
          }
        }
      }
    }

    return totalBytes;
  } catch {
    return 0;
  }
}

export async function getReceiptSignedUrl(
  request: GetReceiptSignedUrlRequest,
): Promise<ActionResult<GetReceiptSignedUrlOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const storagePath = normalizeReceiptStoragePath(request.path ?? "");
  if (!storagePath) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_RECEIPT_PATH",
      error: "Valid receipt storage path is required.",
    };
  }

  const [ownerId, groupId] = storagePath.split("/");
  let authorized = ownerId === userId;

  if (!authorized && groupId && UUID_REGEX.test(groupId)) {
    const { data: membership } = await supabase
      .from("group_members")
      .select("status")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .maybeSingle();

    if (
      membership &&
      (membership.status === "ACTIVE" || membership.status === "FORMER_MEMBER")
    ) {
      authorized = true;
    }
  }

  if (!authorized) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "You do not have access to this receipt.",
    };
  }

  const { data: signed, error: signError } = await supabase.storage
    .from("receipts")
    .createSignedUrl(storagePath, RECEIPT_SIGNED_URL_TTL_SECONDS);

  if (signError || !signed?.signedUrl) {
    return {
      ok: false,
      status: 404,
      code: "RECEIPT_NOT_FOUND",
      error: signError?.message || "Unable to generate receipt download link.",
    };
  }

  return {
    ok: true,
    data: {
      signedUrl: signed.signedUrl,
      storagePath,
      expiresInSeconds: RECEIPT_SIGNED_URL_TTL_SECONDS,
    },
  };
}

export async function uploadReceipt(
  request: UploadReceiptRequest,
  fileBytes?: Uint8Array,
): Promise<ActionResult<UploadReceiptOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const rl = await checkRateLimit({
    key: `receipts:${userId}`,
    limit: 20,
    windowSeconds: 15 * 60,
  });
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Too many receipt uploads. Please try again later.",
      details: { retryAfterSeconds: rl.retryAfterSeconds },
    };
  }

  if (!Number.isFinite(request.sizeBytes) || request.sizeBytes <= 0) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_RECEIPT_FILE",
      error: "A non-empty receipt file is required.",
    };
  }

  if (!isAllowedReceiptMetadata(request.fileName, request.mimeType)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_RECEIPT_TYPE",
      error: "Receipt must be an image (PNG, JPG, WebP, GIF, HEIC) or PDF.",
    };
  }

  if (request.sizeBytes > MAX_SINGLE_RECEIPT_BYTES) {
    return {
      ok: false,
      status: 400,
      code: "RECEIPT_TOO_LARGE",
      error: "Receipt file must be 25 MB or smaller.",
    };
  }

  if (fileBytes && !hasValidReceiptMagicBytes(fileBytes.slice(0, 16))) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_RECEIPT_MAGIC_BYTES",
      error:
        "Receipt file contents do not match a supported image (PNG, JPG, WebP, GIF, HEIC) or PDF.",
    };
  }

  const groupId = request.groupId?.trim();
  if (groupId) {
    const [{ data: group }, { data: membership }] = await Promise.all([
      supabase
        .from("groups")
        .select("id, status, allow_any_member_add_expense")
        .eq("id", groupId)
        .maybeSingle(),
      supabase
        .from("group_members")
        .select("role, status")
        .eq("group_id", groupId)
        .eq("user_id", userId)
        .maybeSingle(),
    ]);

    if (!group) {
      return {
        ok: false,
        status: 404,
        code: "NOT_FOUND",
        error: "Split group not found.",
      };
    }

    if (group.status === "ARCHIVED") {
      return {
        ok: false,
        status: 409,
        code: "GROUP_ARCHIVED",
        error: "Archived groups are strictly read-only.",
      };
    }

    if (!membership || membership.status !== "ACTIVE") {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        error: "Active group membership is required to upload receipts.",
      };
    }

    if (
      group.allow_any_member_add_expense === false &&
      membership.role !== "ADMIN"
    ) {
      return {
        ok: false,
        status: 403,
        code: "EXPENSE_CREATION_RESTRICTED",
        error: "Only group admins can add expenses in this group.",
      };
    }
  }

  const existingBytes = await getUserReceiptStorageBytes(userId);
  if (existingBytes + request.sizeBytes > MAX_USER_RECEIPT_STORAGE_BYTES) {
    return {
      ok: false,
      status: 413,
      code: "STORAGE_QUOTA_EXCEEDED",
      error: "Receipt storage quota exceeded (250 MB maximum per user).",
    };
  }

  const sanitizedName =
    request.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "receipt";
  const storagePath = `${userId}/${groupId || "general"}/${Date.now()}-${sanitizedName}`;
  const payloadBytes = fileBytes ? Buffer.from(fileBytes) : Buffer.alloc(0);

  const { error: uploadError } = await supabase.storage
    .from("receipts")
    .upload(storagePath, payloadBytes, {
      contentType: request.mimeType || "application/octet-stream",
      upsert: false,
    });

  if (uploadError) {
    return {
      ok: false,
      status: 503,
      code: "RECEIPT_UPLOAD_UNAVAILABLE",
      error:
        "Receipt file storage is unavailable right now. Expense will be logged without receipt.",
    };
  }

  return {
    ok: true,
    data: {
      receiptUrl: `receipts://${storagePath}`,
      storagePath,
      sizeBytes: request.sizeBytes,
    },
  };
}
