export const USERS_TABLE = {
  USERS: "users",
} as const;

export const USERS_COLUMN = {
  ID: "id",
} as const;

export interface User {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  phone_verified: boolean;
  timezone: string;
  base_currency: string;
  display_currency: string;
  personal_share_cap_cents: number | null;
  is_guest: boolean;
  guest_created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type UserInsert = Pick<User, "id" | "full_name" | "email"> &
  Partial<Omit<User, "id" | "full_name" | "email">>;

export type UserUpdate = Partial<User>;
