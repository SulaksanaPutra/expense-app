import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  GetReceiptSignedUrlResponse,
  UploadReceiptResponse,
} from "@/dto/receipts";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { assertGroupWritableForLedger } from "@/services/groups/ledger-guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

const MAX_SINGLE_RECEIPT_BYTES = 25 * 1024 * 1024; // 25 MB per file
export const MAX_USER_RECEIPT_STORAGE_BYTES = 250 * 1024 * 1024; // 250 MB per user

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

export function isAllowedReceiptFile(file: File): boolean {
  const mime = (file.type || "").trim().toLowerCase();
  const fileName = (file.name || "").trim();
  const dotIndex = fileName.lastIndexOf(".");
  const hasExtension = dotIndex !== -1;
  const ext = hasExtension ? fileName.slice(dotIndex + 1).toLowerCase() : "";

  if (hasExtension && !ALLOWED_RECEIPT_EXTENSIONS.has(ext)) {
    return false;
  }

  if (mime) {
    return ALLOWED_RECEIPT_MIME_TYPES.has(mime);
  }

  return hasExtension && ALLOWED_RECEIPT_EXTENSIONS.has(ext);
}

export function hasValidReceiptMagicBytes(bytes: Uint8Array): boolean {
  // PDF: %PDF-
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

  // PNG: 89 50 4E 47 0D 0A 1A 0A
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

  // JPEG: FF D8 FF
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return true;
  }

  // GIF87a / GIF89a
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

  // WebP: RIFF....WEBP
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

  // HEIC/HEIF: ISO BMFF ....ftyp<brand>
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

type StorageListEntry = {
  name?: string;
  metadata?: { size?: unknown } | null;
};

async function getUserReceiptStorageBytes(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<number> {
  try {
    const bucket = supabase?.storage?.from?.("receipts") as
      | {
          list?: (
            path?: string,
            options?: { limit?: number },
          ) => Promise<{ data: StorageListEntry[] | null; error: unknown }>;
        }
      | undefined;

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

function normalizeReceiptStoragePath(rawPath: string): string | null {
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

export async function GET(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const rawPath = request.nextUrl.searchParams.get("path") ?? "";
  const storagePath = normalizeReceiptStoragePath(rawPath);
  if (!storagePath) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Valid receipt storage path is required." },
      { status: 400 },
    );
  }

  const [ownerId, groupId] = storagePath.split("/");
  let authorized = ownerId === user.id;

  if (!authorized && groupId && UUID_REGEX.test(groupId)) {
    const { data: membership } = await supabase
      .from("group_members")
      .select("status")
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (
      membership &&
      (membership.status === "ACTIVE" || membership.status === "FORMER_MEMBER")
    ) {
      authorized = true;
    }
  }

  if (!authorized) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "You do not have access to this receipt." },
      { status: 403 },
    );
  }

  const { data: signed, error: signError } = await supabase.storage
    .from("receipts")
    .createSignedUrl(storagePath, 60);

  if (signError || !signed?.signedUrl) {
    return NextResponse.json<ApiErrorResponse>(
      { error: signError?.message || "Unable to generate receipt download link." },
      { status: 404 },
    );
  }

  if (request.nextUrl.searchParams.get("format") === "json") {
    return NextResponse.json<GetReceiptSignedUrlResponse>({
      data: {
        signedUrl: signed.signedUrl,
        storagePath,
        expiresInSeconds: 60,
      },
    });
  }

  return NextResponse.redirect(signed.signedUrl);
}

export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const rl = await checkRateLimit({
    key: `receipts:${user.id}`,
    limit: 20,
    windowSeconds: 15 * 60,
  });
  if (!rl.allowed) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Too many receipt uploads. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Invalid multipart form payload." },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  const groupId = String(formData.get("groupId") ?? "").trim();

  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "A non-empty receipt file is required." },
      { status: 400 },
    );
  }

  if (!isAllowedReceiptFile(file)) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Receipt must be an image (PNG, JPG, WebP, GIF, HEIC) or PDF." },
      { status: 400 },
    );
  }

  if (file.size > MAX_SINGLE_RECEIPT_BYTES) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Receipt file must be 25 MB or smaller." },
      { status: 400 },
    );
  }

  const headerSource =
    typeof file.slice === "function" ? file.slice(0, 16) : file;
  if (typeof headerSource.arrayBuffer === "function") {
    const headerBytes = new Uint8Array(await headerSource.arrayBuffer()).slice(
      0,
      16,
    );
    if (!hasValidReceiptMagicBytes(headerBytes)) {
      return NextResponse.json<ApiErrorResponse>(
        {
          error:
            "Receipt file contents do not match a supported image (PNG, JPG, WebP, GIF, HEIC) or PDF.",
        },
        { status: 400 },
      );
    }
  }

  if (groupId) {
    const guard = await assertGroupWritableForLedger(supabase, {
      groupId,
      userId: user.id,
      operation: "EXPENSE_CREATE",
    });
    if (!guard.ok) {
      return NextResponse.json<ApiErrorResponse>(
        { error: guard.message, code: guard.code },
        { status: guard.status },
      );
    }
  }

  const existingBytes = await getUserReceiptStorageBytes(supabase, user.id);
  if (existingBytes + file.size > MAX_USER_RECEIPT_STORAGE_BYTES) {
    return NextResponse.json<ApiErrorResponse>(
      {
        error: "Receipt storage quota exceeded (250 MB maximum per user).",
      },
      { status: 413 },
    );
  }

  const sanitizedName =
    file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "receipt";
  const storagePath = `${user.id}/${groupId || "general"}/${Date.now()}-${sanitizedName}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const { error: uploadError } = await supabase.storage
    .from("receipts")
    .upload(storagePath, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json<ApiErrorResponse>(
      {
        code: "RECEIPT_UPLOAD_UNAVAILABLE",
        error:
          "Receipt file storage is unavailable right now. Expense will be logged without receipt.",
      },
      { status: 503 },
    );
  }

  return NextResponse.json<UploadReceiptResponse>(
    {
      data: {
        receiptUrl: `receipts://${storagePath}`,
        storagePath,
        sizeBytes: file.size,
      },
    },
    { status: 201 },
  );
}
