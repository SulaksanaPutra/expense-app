import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { assertGroupWritableForLedger } from "@/lib/groups/ledger-guards";
import { createClient } from "@/lib/supabase/server";

const MAX_SINGLE_RECEIPT_BYTES = 25 * 1024 * 1024; // 25 MB per file
export const MAX_USER_RECEIPT_STORAGE_BYTES = 250 * 1024 * 1024; // 250 MB per user

const RECEIPT_UPLOAD_RATE_LIMIT = 20;
const RECEIPT_UPLOAD_WINDOW_MS = 15 * 60 * 1000;
const receiptUploadTimestampsByUser = new Map<string, number[]>();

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

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAllowedReceiptFile(file: File): boolean {
  const mime = (file.type || "").trim().toLowerCase();
  if (mime) {
    return ALLOWED_RECEIPT_MIME_TYPES.has(mime);
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return ALLOWED_RECEIPT_EXTENSIONS.has(ext);
}

function checkReceiptUploadRateLimit(
  userId: string,
  now: number = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const windowStart = now - RECEIPT_UPLOAD_WINDOW_MS;
  const recent = (receiptUploadTimestampsByUser.get(userId) ?? []).filter(
    (ts) => ts > windowStart,
  );

  if (recent.length >= RECEIPT_UPLOAD_RATE_LIMIT) {
    receiptUploadTimestampsByUser.set(userId, recent);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((recent[0] + RECEIPT_UPLOAD_WINDOW_MS - now) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }

  recent.push(now);
  receiptUploadTimestampsByUser.set(userId, recent);
  return { allowed: true };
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

    const { data: entries, error } = await bucket.list(userId, { limit: 1000 });
    if (error || !Array.isArray(entries)) {
      return 0;
    }

    let totalBytes = 0;
    for (const entry of entries) {
      const directSize = entry?.metadata?.size;
      if (typeof directSize === "number" && Number.isFinite(directSize)) {
        totalBytes += directSize;
        continue;
      }

      if (entry?.name) {
        const { data: nested, error: nestedError } = await bucket.list(
          `${userId}/${entry.name}`,
          { limit: 1000 },
        );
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
    return NextResponse.json(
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
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const rawPath = request.nextUrl.searchParams.get("path") ?? "";
  const storagePath = normalizeReceiptStoragePath(rawPath);
  if (!storagePath) {
    return NextResponse.json(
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
    return NextResponse.json(
      { error: "You do not have access to this receipt." },
      { status: 403 },
    );
  }

  const { data: signed, error: signError } = await supabase.storage
    .from("receipts")
    .createSignedUrl(storagePath, 60);

  if (signError || !signed?.signedUrl) {
    return NextResponse.json(
      { error: signError?.message || "Unable to generate receipt download link." },
      { status: 404 },
    );
  }

  if (request.nextUrl.searchParams.get("format") === "json") {
    return NextResponse.json({ ok: true, signedUrl: signed.signedUrl });
  }

  return NextResponse.redirect(signed.signedUrl);
}

export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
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
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const rateCheck = checkReceiptUploadRateLimit(user.id);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: "Too many receipt uploads. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart form payload." },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  const groupId = String(formData.get("groupId") ?? "").trim();

  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json(
      { error: "A non-empty receipt file is required." },
      { status: 400 },
    );
  }

  if (!isAllowedReceiptFile(file)) {
    return NextResponse.json(
      { error: "Receipt must be an image (PNG, JPG, WebP, GIF, HEIC) or PDF." },
      { status: 400 },
    );
  }

  if (file.size > MAX_SINGLE_RECEIPT_BYTES) {
    return NextResponse.json(
      { error: "Receipt file must be 25 MB or smaller." },
      { status: 400 },
    );
  }

  if (groupId) {
    const guard = await assertGroupWritableForLedger(supabase, {
      groupId,
      userId: user.id,
      operation: "EXPENSE_CREATE",
    });
    if (!guard.ok) {
      return NextResponse.json(
        { ok: false, error: guard.message, code: guard.code },
        { status: guard.status },
      );
    }
  }

  const existingBytes = await getUserReceiptStorageBytes(supabase, user.id);
  if (existingBytes + file.size > MAX_USER_RECEIPT_STORAGE_BYTES) {
    return NextResponse.json(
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
    return NextResponse.json(
      {
        ok: false,
        code: "RECEIPT_UPLOAD_UNAVAILABLE",
        error:
          "Receipt file storage is unavailable right now. Expense will be logged without receipt.",
      },
      { status: 503 },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      receiptUrl: `receipts://${storagePath}`,
      sizeBytes: file.size,
    },
    { status: 201 },
  );
}
