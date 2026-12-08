import type { ApiResponse, Uuid } from "./common";

export interface GetReceiptSignedUrlRequest {
  path: string;
  format?: "json" | "redirect";
}

export interface UploadReceiptRequest {
  groupId?: Uuid;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface GetReceiptSignedUrlOutput {
  signedUrl: string;
  storagePath: string;
  expiresInSeconds: number;
}

export interface UploadReceiptOutput {
  receiptUrl: string;
  storagePath: string;
  sizeBytes: number;
}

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

export type GetReceiptSignedUrlResponse =
  ApiResponse<ReceiptSignedUrlResource>;

export type UploadReceiptResponse = ApiResponse<ReceiptUploadResource>;
