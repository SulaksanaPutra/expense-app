import { DatabaseOperationError, RecordNotFoundError } from "@/lib/errors";
import { RECEIPT_ERROR_CODES } from "@/types";

export async function createReceiptSignedUrl(
  client: {
    storage: {
      from: (bucket: string) => {
        createSignedUrl: (
          path: string,
          ttl: number,
        ) => Promise<{ data: { signedUrl?: string } | null; error: unknown }>;
      };
    };
  },
  bucket: string,
  storagePath: string,
  ttlSeconds: number,
): Promise<string> {
  const result = await client.storage
    .from(bucket)
    .createSignedUrl(storagePath, ttlSeconds);
  if (result.error || !result.data?.signedUrl) {
    throw new RecordNotFoundError({
      code: RECEIPT_ERROR_CODES.RECEIPT_NOT_FOUND,
    });
  }
  return result.data.signedUrl;
}

export async function uploadReceiptObject(
  client: {
    storage: {
      from: (bucket: string) => {
        upload: (
          path: string,
          body: Buffer,
          opts: { contentType: string; upsert: boolean },
        ) => Promise<{ error: unknown }>;
      };
    };
  },
  bucket: string,
  storagePath: string,
  payloadBytes: Buffer,
  contentType: string,
): Promise<void> {
  const result = await client.storage
    .from(bucket)
    .upload(storagePath, payloadBytes, {
      contentType,
      upsert: false,
    });
  if (result.error) {
    throw new DatabaseOperationError({
      code: RECEIPT_ERROR_CODES.RECEIPT_UPLOAD_UNAVAILABLE,
    });
  }
}
