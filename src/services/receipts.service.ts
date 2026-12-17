import { createReceiptSignedUrl, uploadReceiptObject } from "@/lib/supabase/storage";
import type {
  GetReceiptSignedUrlOutput,
  UploadReceiptOutput,
  UploadReceiptRequest,
} from "@/dto/receipts";
import {
  AccessDeniedError,
  DatabaseOperationError,
  DomainConflictError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import { queryGroupSettingsByGroup } from "@/services/readers/group-settings";
import { queryGroupById } from "@/services/readers/groups";
import { sessionService } from "@/services/session.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_STATUS,
  MEMBER_ROLE,
  RECEIPT_ALLOWED_EXTENSIONS,
  RECEIPT_ALLOWED_MIME_TYPES,
  RECEIPT_CONSTANTS,
  RECEIPT_ERROR_CODES,
  RECEIPT_HEIF_BRANDS,
  type GroupSetting,
  type MemberRole,
} from "@/types";

const MAX_SINGLE_RECEIPT_BYTES = 25 * 1024 * 1024;
const MAX_USER_RECEIPT_STORAGE_BYTES = 250 * 1024 * 1024;
const RECEIPT_SIGNED_URL_TTL_SECONDS = 60;

const ALLOWED_RECEIPT_MIME_TYPES = new Set<string>(
  Object.values(RECEIPT_ALLOWED_MIME_TYPES),
);

const ALLOWED_RECEIPT_EXTENSIONS = new Set<string>(
  Object.values(RECEIPT_ALLOWED_EXTENSIONS),
);

const HEIF_BRANDS = new Set<string>(Object.values(RECEIPT_HEIF_BRANDS));

function sumEntrySizes(
  entries: ReadonlyArray<{ metadata?: { size?: unknown } | null }>,
): number {
  return entries.reduce((sum, entry) => {
    const size = entry?.metadata?.size;
    return typeof size === "number" && Number.isFinite(size) ? sum + size : sum;
  }, 0);
}

async function assertGroupUploadAllowed(
  groupId: string,
  memberRole: MemberRole,
): Promise<void> {
  const supabase = await sessionService.getClient();
  const group = await queryGroupById(supabase, groupId);
  if (group.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({
      code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
    });
  }

  let settings: GroupSetting | null = null;
  try {
    settings = await queryGroupSettingsByGroup(supabase, groupId);
  } catch (err) {
    if (!(err instanceof RecordNotFoundError)) {
      throw err;
    }
  }

  if (
    settings &&
    settings.allow_any_member_add_expense === false &&
    memberRole !== MEMBER_ROLE.ADMIN
  ) {
    throw new AccessDeniedError({
      code: RECEIPT_ERROR_CODES.EXPENSE_CREATION_RESTRICTED,
    });
  }
}

async function getSignedUrl(
  storagePath: string,
): Promise<GetReceiptSignedUrlOutput> {
  const supabase = await sessionService.getClient();
  const signedUrl = await createReceiptSignedUrl(
    supabase,
    RECEIPT_CONSTANTS.BUCKET,
    storagePath,
    RECEIPT_SIGNED_URL_TTL_SECONDS,
  );

  return {
    signedUrl,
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
    throw new ValidationDomainError({
      code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_FILE,
    });
  }

  if (!Number.isFinite(request.sizeBytes) || request.sizeBytes <= 0) {
    throw new ValidationDomainError({
      code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_FILE,
    });
  }

  const mime = request.mimeType.trim().toLowerCase();
  const trimmedName = request.fileName.trim();
  const dotIndex = trimmedName.lastIndexOf(".");
  const hasExtension = dotIndex !== -1;
  const ext = hasExtension ? trimmedName.slice(dotIndex + 1).toLowerCase() : "";
  const isAllowedMetadata =
    !(hasExtension && !ALLOWED_RECEIPT_EXTENSIONS.has(ext)) &&
    (mime
      ? ALLOWED_RECEIPT_MIME_TYPES.has(mime)
      : hasExtension && ALLOWED_RECEIPT_EXTENSIONS.has(ext));
  if (!isAllowedMetadata) {
    throw new ValidationDomainError({
      code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_TYPE,
    });
  }

  if (request.sizeBytes > MAX_SINGLE_RECEIPT_BYTES) {
    throw new ValidationDomainError({
      code: RECEIPT_ERROR_CODES.RECEIPT_TOO_LARGE,
    });
  }

  const magic = fileBytes.slice(0, 16);
  const isPdf =
    magic.length >= 5 &&
    magic[0] === 0x25 &&
    magic[1] === 0x50 &&
    magic[2] === 0x44 &&
    magic[3] === 0x46 &&
    magic[4] === 0x2d;
  const isPng =
    magic.length >= 8 &&
    magic[0] === 0x89 &&
    magic[1] === 0x50 &&
    magic[2] === 0x4e &&
    magic[3] === 0x47 &&
    magic[4] === 0x0d &&
    magic[5] === 0x0a &&
    magic[6] === 0x1a &&
    magic[7] === 0x0a;
  const isJpeg =
    magic.length >= 3 &&
    magic[0] === 0xff &&
    magic[1] === 0xd8 &&
    magic[2] === 0xff;
  const isGif =
    magic.length >= 6 &&
    magic[0] === 0x47 &&
    magic[1] === 0x49 &&
    magic[2] === 0x46 &&
    magic[3] === 0x38 &&
    (magic[4] === 0x37 || magic[4] === 0x39) &&
    magic[5] === 0x61;
  const isWebp =
    magic.length >= 12 &&
    magic[0] === 0x52 &&
    magic[1] === 0x49 &&
    magic[2] === 0x46 &&
    magic[3] === 0x46 &&
    magic[8] === 0x57 &&
    magic[9] === 0x45 &&
    magic[10] === 0x42 &&
    magic[11] === 0x50;
  const isHeif =
    magic.length >= 12 &&
    magic[4] === 0x66 &&
    magic[5] === 0x74 &&
    magic[6] === 0x79 &&
    magic[7] === 0x70 &&
    HEIF_BRANDS.has(
      String.fromCharCode(magic[8], magic[9], magic[10], magic[11]),
    );

  if (!isPdf && !isPng && !isJpeg && !isGif && !isWebp && !isHeif) {
    throw new ValidationDomainError({
      code: RECEIPT_ERROR_CODES.INVALID_RECEIPT_MAGIC_BYTES,
    });
  }

  let existingBytes = 0;
  const bucket = supabase.storage.from(RECEIPT_CONSTANTS.BUCKET);
  if (bucket && typeof bucket.list === "function") {
    const listResult = await bucket.list(userId, { limit: 1000 });
    if (listResult.error) {
      throw new DatabaseOperationError({
        code: RECEIPT_ERROR_CODES.RECEIPT_STORAGE_LIST_FAILED,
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
    throw new DomainConflictError({
      code: RECEIPT_ERROR_CODES.STORAGE_QUOTA_EXCEEDED,
    });
  }

  const groupId = request.groupId?.trim();
  const sanitizedName =
    request.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) ||
    RECEIPT_CONSTANTS.FALLBACK_FILE_NAME;
  const storagePath = `${userId}/${groupId || RECEIPT_CONSTANTS.DEFAULT_GROUP_FOLDER}/${Date.now()}-${sanitizedName}`;
  const payloadBytes = Buffer.from(fileBytes);

  await uploadReceiptObject(
    supabase,
    RECEIPT_CONSTANTS.BUCKET,
    storagePath,
    payloadBytes,
    request.mimeType || RECEIPT_CONSTANTS.DEFAULT_MIME_TYPE,
  );

  return {
    receiptUrl: `${RECEIPT_CONSTANTS.URL_SCHEME}${storagePath}`,
    storagePath,
    sizeBytes: request.sizeBytes,
  };
}

export const receiptsService = {
  assertGroupUploadAllowed,
  getSignedUrl,
  upload,
};
