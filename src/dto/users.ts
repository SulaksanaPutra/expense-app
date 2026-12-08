import { createTransformer } from "@/lib/transform";
import type { User } from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";

export interface UpdateUserProfileRequest {
  fullName?: string;
  phoneNumber?: string | null;
  avatarUrl?: string | null;
  timezone?: string;
  displayCurrency?: CurrencyCode;
  personalShareCapCents?: number | null;
}

export interface GetUserProfileOutput {
  user: User;
  avatarUrl?: string | null;
}

export interface UpdateUserProfileOutput {
  user: User;
  avatarUrl?: string | null;
}

export interface UserResource {
  id: Uuid;
  fullName: string;
  email: string;
  avatarUrl: string | null;
}

export type UserResourceSource = User & {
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

export interface UserProfileResource {
  id: Uuid;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  phoneNumber: string | null;
  phoneVerified: boolean;
  timezone: string;
  baseCurrency: CurrencyCode;
  displayCurrency: CurrencyCode;
  personalShareCapCents: number | null;
  isGuest: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export const UserProfileResource = createTransformer<
  UserResourceSource,
  UserProfileResource
>("UserProfileResource", {
  id: "id",
  fullName: "full_name",
  email: "email",
  avatarUrl: (src) => src.avatarUrl ?? null,
  phoneNumber: "phone_number",
  phoneVerified: (src) => Boolean(src.phone_verified),
  timezone: "timezone",
  baseCurrency: "base_currency",
  displayCurrency: (src) => src.display_currency || src.base_currency,
  personalShareCapCents: "personal_share_cap_cents",
  isGuest: (src) => Boolean(src.is_guest),
  createdAt: "created_at",
  updatedAt: "updated_at",
});

export type GetUserProfileResponse = ApiResponse<UserProfileResource>;

export type UpdateUserProfileResponse = ApiResponse<UserProfileResource>;
