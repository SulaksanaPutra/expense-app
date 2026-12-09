import { createTransformer } from "@/lib/transform";
import type { User } from "@/types";
import type { CurrencyCode, Uuid } from "./common";

export interface UpdateUserProfileRequest {
  fullName?: string;
  phoneNumber?: string | null;
  avatarUrl?: string | null;
  timezone?: string;
  displayCurrency?: CurrencyCode;
  personalShareCapCents?: number | null;
}

export interface UserResource {
  id: Uuid;
  fullName: string;
  email: string;
  avatarUrl: string | null;
}

type UserResourceSource = User & {
  avatarUrl?: string | null;
};

export const UserResource = createTransformer<UserResourceSource, UserResource>(
  "UserResource",
  {
    id: "id",
    fullName: "full_name",
    email: "email",
    avatarUrl: (src) => src.avatarUrl ?? null,
  },
);
