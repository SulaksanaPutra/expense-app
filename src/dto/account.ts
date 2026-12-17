import type { ApiResponse } from "./common";

export type DeleteAccountResponse = ApiResponse<{ deletedUserId: string }>;
