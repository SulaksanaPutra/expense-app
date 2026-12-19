import { describe, expect, it, vi } from "vitest";
import { DatabaseOperationError, RecordNotFoundError } from "@/lib/errors";
import {
  createReceiptSignedUrl,
  uploadReceiptObject,
} from "@/lib/supabase/storage";
import { RECEIPT_ERROR_CODES } from "@/types";

describe("supabase storage mutation coverage", () => {
  describe("createReceiptSignedUrl", () => {
    it("returns the signed URL when storage succeeds", async () => {
      const createSignedUrl = vi.fn().mockResolvedValue({
        data: { signedUrl: "https://storage.example/signed/receipt.png" },
        error: null,
      });
      const from = vi.fn(() => ({ createSignedUrl }));

      const url = await createReceiptSignedUrl(
        { storage: { from } },
        "receipts",
        "group-1/file.png",
        300,
      );

      expect(url).toBe("https://storage.example/signed/receipt.png");
      expect(from).toHaveBeenCalledWith("receipts");
      expect(createSignedUrl).toHaveBeenCalledWith("group-1/file.png", 300);
    });

    it("throws RecordNotFoundError with RECEIPT_NOT_FOUND code when storage returns an error", async () => {
      const client = {
        storage: {
          from: vi.fn(() => ({
            createSignedUrl: vi.fn().mockResolvedValue({
              data: { signedUrl: "https://storage.example/ignored" },
              error: { message: "object missing" },
            }),
          })),
        },
      };

      await expect(
        createReceiptSignedUrl(client, "receipts", "missing.png", 60),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(RecordNotFoundError);
        expect((err as RecordNotFoundError).details).toEqual({ code: 
          RECEIPT_ERROR_CODES.RECEIPT_NOT_FOUND,
         });
        return true;
      });
    });

    it("throws RecordNotFoundError with RECEIPT_NOT_FOUND code when signedUrl is missing", async () => {
      const client = {
        storage: {
          from: vi.fn(() => ({
            createSignedUrl: vi.fn().mockResolvedValue({
              data: null,
              error: null,
            }),
          })),
        },
      };

      await expect(
        createReceiptSignedUrl(client, "receipts", "empty.png", 60),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(RecordNotFoundError);
        expect((err as RecordNotFoundError).details).toEqual({ code: 
          RECEIPT_ERROR_CODES.RECEIPT_NOT_FOUND,
         });
        return true;
      });
    });
  });

  describe("uploadReceiptObject", () => {
    it("uploads bytes with exact bucket, path, contentType, and upsert: false", async () => {
      const upload = vi.fn().mockResolvedValue({ error: null });
      const from = vi.fn(() => ({ upload }));
      const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

      await uploadReceiptObject(
        { storage: { from } },
        "receipts",
        "group-1/receipt.png",
        payload,
        "image/png",
      );

      expect(from).toHaveBeenCalledWith("receipts");
      expect(upload).toHaveBeenCalledWith("group-1/receipt.png", payload, {
        contentType: "image/png",
        upsert: false,
      });
    });

    it("throws DatabaseOperationError with RECEIPT_UPLOAD_UNAVAILABLE when upload returns an error", async () => {
      const client = {
        storage: {
          from: vi.fn(() => ({
            upload: vi.fn().mockResolvedValue({
              error: { message: "bucket quota exceeded" },
            }),
          })),
        },
      };

      await expect(
        uploadReceiptObject(
          client,
          "receipts",
          "group-1/receipt.png",
          Buffer.from("bytes"),
          "image/png",
        ),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(DatabaseOperationError);
        expect((err as DatabaseOperationError).details).toEqual({ code: 
          RECEIPT_ERROR_CODES.RECEIPT_UPLOAD_UNAVAILABLE,
         });
        return true;
      });
    });
  });
});
