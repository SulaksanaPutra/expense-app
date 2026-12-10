import { createTransformer } from "@/lib/transform";
import type { User } from "@/types";


export interface UpdateUserProfileRequest {
  fullName?: string;
  phoneNumber?: string | null;
  avatarUrl?: string | null;
  timezone?: string;
  displayCurrency?: string;
  personalShareCapCents?: number | null;
}

export interface UserResource {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
}

export const UserResource = createTransformer<
  User & { avatarUrl?: string | null },
  UserResource
>("UserResource", {
  id: "id",
  fullName: "full_name",
  email: "email",
  avatarUrl: (src) => src.avatarUrl ?? null,
});
