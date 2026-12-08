import { createTransformer } from "@/lib/transform";
import type { SettlementHandle, SettlementHandleProvider } from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

export interface ListSettlementHandlesRequest {
  userId?: Uuid;
}

export interface CreateSettlementHandleRequest {
  provider: SettlementHandleProvider;
  handle: string;
  displayNote?: string | null;
  isDefault?: boolean;
}

export interface UpdateSettlementHandleRequest {
  handleId: Uuid;
  provider?: SettlementHandleProvider;
  handle?: string;
  displayNote?: string | null;
  isDefault?: boolean;
}

export interface DeleteSettlementHandleRequest {
  handleId: Uuid;
}

export interface ListSettlementHandlesOutput {
  handles: SettlementHandle[];
}

export interface MutateSettlementHandleOutput {
  handle: SettlementHandle;
}

export interface DeleteSettlementHandleOutput {
  deletedHandleId: Uuid;
}

export interface SettlementHandleResource {
  id: Uuid;
  userId: Uuid;
  provider: SettlementHandleProvider;
  handle: string;
  displayNote: string | null;
  isDefault: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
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
  deletedHandleId: Uuid;
}>;
