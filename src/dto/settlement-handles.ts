import { createTransformer } from "@/lib/transform";
import type { SettlementHandle, SettlementHandleProvider } from "@/types";
import type { ApiResponse } from "./common";

export interface CreateSettlementHandleRequest {
  provider: SettlementHandleProvider;
  handle: string;
  displayNote?: string | null;
  isDefault?: boolean;
}

export interface UpdateSettlementHandleRequest {
  handleId: string;
  provider?: SettlementHandleProvider;
  handle?: string;
  displayNote?: string | null;
  isDefault?: boolean;
}

export interface SettlementHandleResource {
  id: string;
  userId: string;
  provider: SettlementHandleProvider;
  handle: string;
  displayNote: string | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export const SettlementHandleResource = createTransformer<
  SettlementHandle,
  SettlementHandleResource
>("SettlementHandleResource", {
  id: "id",
  userId: "user_id",
  provider: "provider",
  handle: "handle",
  displayNote: "display_note",
  isDefault: (src) => Boolean(src.is_default),
  createdAt: "created_at",
  updatedAt: "updated_at",
});

export type ListSettlementHandlesResponse = ApiResponse<
  SettlementHandleResource[],
  { totalCount?: number }
>;

export type CreateSettlementHandleResponse =
  ApiResponse<SettlementHandleResource>;

export type UpdateSettlementHandleResponse =
  ApiResponse<SettlementHandleResource>;

export type DeleteSettlementHandleResponse = ApiResponse<{
  deletedHandleId: string;
}>;
