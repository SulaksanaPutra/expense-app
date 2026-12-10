import { z } from "zod";
import {
  type GetReceiptSignedUrlResponse,
  ReceiptSignedUrlResource,
  ReceiptUploadResource,
  type UploadReceiptResponse,
} from "@/dto/receipts";
import {
  AccessDeniedError,
  DomainConflictError,
  RecordNotFoundError,
} from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupSettingsService } from "@/services/group-settings.service";
import { groupsService } from "@/services/groups.service";
import { receiptsService } from "@/services/receipts.service";
import { sessionService } from "@/services/session.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  RECEIPT_CONSTANTS,
  RECEIPT_ERROR_CODES,
  RESPONSE_FORMAT,
} from "@/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getSignedUrl(
  rawInput: unknown,
): Promise<GetReceiptSignedUrlResponse> {
  const request = parseInput(
    z.object({
      path: z
        .string()
        .trim()
        .min(1)
        .transform((rawPath) => {
          const withoutScheme = rawPath.startsWith(RECEIPT_CONSTANTS.URL_SCHEME)
            ? rawPath.slice(RECEIPT_CONSTANTS.URL_SCHEME.length)
            : rawPath;
          return withoutScheme.replace(/^\/+/, "");
        })
        .refine(
          (normalized) =>
            normalized.length > 0 &&
            !normalized.includes("..") &&
            !normalized.includes("\\") &&
            normalized.split("/").length >= 3,
          { message: RECEIPT_ERROR_CODES.INVALID_RECEIPT_PATH },
        ),
      format: z
        .enum([RESPONSE_FORMAT.JSON, RESPONSE_FORMAT.REDIRECT])
        .optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const storagePath = request.path;

  const [ownerId, groupId] = storagePath.split("/");
  if (ownerId !== userId) {
    if (!groupId || !UUID_REGEX.test(groupId)) {
      throw new AccessDeniedError({ code: RECEIPT_ERROR_CODES.FORBIDDEN });
    }

    let membership: Awaited<
      ReturnType<typeof groupMembersService.getByGroupAndUser>
    > | null = null;
    try {
      membership = await groupMembersService.getByGroupAndUser(groupId, userId);
    } catch (err) {
      if (!(err instanceof RecordNotFoundError)) {
        throw err;
      }
    }

    if (
      !membership ||
      (membership.status !== MEMBER_STATUS.ACTIVE &&
        membership.status !== MEMBER_STATUS.FORMER_MEMBER)
    ) {
      throw new AccessDeniedError({ code: RECEIPT_ERROR_CODES.FORBIDDEN });
    }
  }

  const result = await receiptsService.getSignedUrl(storagePath);

  return {
    data: ReceiptSignedUrlResource.from(result),
  };
}

async function upload(
  rawInput: unknown,
  fileBytes?: Uint8Array,
): Promise<UploadReceiptResponse> {
  const parsed = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      fileName: z.string().min(1),
      mimeType: z
        .string()
        .optional()
        .default(RECEIPT_CONSTANTS.DEFAULT_MIME_TYPE),
      sizeBytes: z.coerce.number().int().min(0).optional().default(0),
      fileBytes: z.instanceof(Uint8Array).optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();

  if (parsed.groupId) {
    const group = await groupsService.getById(parsed.groupId);
    if (group.status === GROUP_STATUS.ARCHIVED) {
      throw new DomainConflictError({
        code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      });
    }

    let membership: Awaited<
      ReturnType<typeof groupMembersService.getByGroupAndUser>
    >;
    try {
      membership = await groupMembersService.getByGroupAndUser(
        parsed.groupId,
        userId,
      );
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: RECEIPT_ERROR_CODES.FORBIDDEN });
      }
      throw err;
    }

    if (membership.status !== MEMBER_STATUS.ACTIVE) {
      throw new AccessDeniedError({ code: RECEIPT_ERROR_CODES.FORBIDDEN });
    }

    let settings: Awaited<
      ReturnType<typeof groupSettingsService.getByGroup>
    > | null = null;
    try {
      settings = await groupSettingsService.getByGroup(parsed.groupId);
    } catch (err) {
      if (!(err instanceof RecordNotFoundError)) {
        throw err;
      }
    }

    if (
      settings &&
      settings.allow_any_member_add_expense === false &&
      membership.role !== MEMBER_ROLE.ADMIN
    ) {
      throw new AccessDeniedError({
        code: RECEIPT_ERROR_CODES.EXPENSE_CREATION_RESTRICTED,
      });
    }
  }

  const result = await receiptsService.upload(
    userId,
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

export const receiptsController = {
  getSignedUrl,
  upload,
};
