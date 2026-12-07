import type { Database } from "@/types/database";
import type { ApiResponse } from "./common";

/**
 * Receipts 6-Tier Domain DTOs
 * Pure type-only module — zero runtime code.
 */

// ---------------------------------------------------------------------------
// Tier 1: API Request (Client -> BFF)
// ---------------------------------------------------------------------------

export interface GetReceiptSignedUrlRequest {
  path: string;
  format?: "json" | "redirect";
}

export interface UploadReceiptRequest {
  groupId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// Tier 2: Service Input (BFF -> Services)
// ---------------------------------------------------------------------------

export interface GetReceiptSignedUrlInput {
  actorUserId: string;
  storagePath: string;
}

export interface UploadReceiptInput {
  actorUserId: string;
  groupId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// Tier 3: DB Entities (Services only — 1:1 Supabase rows & storage record)
// ---------------------------------------------------------------------------

export type ReceiptGroupMemberEntity = Pick<
  Database["public"]["Tables"]["group_members"]["Row"],
  "group_id" | "user_id" | "status"
>;

export type ReceiptExpenseReferenceEntity = Pick<
  Database["public"]["Tables"]["expenses"]["Row"],
  "id" | "group_id" | "receipt_url"
>;

export interface ReceiptStorageEntity {
  bucket: "receipts";
  storagePath: string;
  receiptUrl: string;
  ownerId: string;
  groupId: string;
  sizeBytes: number;
  contentType: string;
}

// ---------------------------------------------------------------------------
// Tier 5: API Resources (BFF -> Client UI)
// ---------------------------------------------------------------------------

export interface ReceiptSignedUrlResource {
  signedUrl: string;
  storagePath: string;
  expiresInSeconds: number;
}

export interface ReceiptUploadResource {
  receiptUrl: string;
  storagePath: string;
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// Tier 4: Service Output (Services -> SSR / BFF)
// ---------------------------------------------------------------------------

export type GetReceiptSignedUrlOutput = ReceiptSignedUrlResource;
export type UploadReceiptOutput = ReceiptUploadResource;

// ---------------------------------------------------------------------------
// Tier 6: API Response (BFF -> Client UI)
// ---------------------------------------------------------------------------

export type GetReceiptSignedUrlResponse =
  ApiResponse<ReceiptSignedUrlResource>;

export type UploadReceiptResponse = ApiResponse<ReceiptUploadResource>;
