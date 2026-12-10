import type { UpdateUserProfileRequest } from "@/dto/users";
import { sessionService } from "@/services/session.service";
import {
  COMMON_DB_SELECT,
  USERS_COLUMN,
  USERS_TABLE,
  type User,
  type UserUpdate,
} from "@/types";

async function getById(userId: string): Promise<User> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(USERS_TABLE.USERS)
    .select(COMMON_DB_SELECT.ALL)
    .eq(USERS_COLUMN.ID, userId)
    .single();
}

async function listByIds(userIds: string[]): Promise<User[]> {
  const uniqueIds = Array.from(new Set(userIds));
  const supabase = await sessionService.getClient();
  return supabase
    .from(USERS_TABLE.USERS)
    .select(COMMON_DB_SELECT.ALL)
    .in(USERS_COLUMN.ID, uniqueIds);
}

async function ensureProfile(input: {
  id: string;
  email: string;
  fullName: string;
}): Promise<void> {
  const supabase = await sessionService.getClient();
  await supabase.from(USERS_TABLE.USERS).upsert(
    {
      id: input.id,
      email: input.email,
      full_name: input.fullName,
    },
    { onConflict: USERS_COLUMN.ID, ignoreDuplicates: true },
  );
}

async function updateProfile(
  userId: string,
  request: UpdateUserProfileRequest,
): Promise<User> {
  const supabase = await sessionService.getClient();
  const payload: UserUpdate = {
    ...(request.fullName !== undefined ? { full_name: request.fullName } : {}),
    ...(request.phoneNumber !== undefined
      ? { phone_number: request.phoneNumber }
      : {}),
    ...(request.timezone !== undefined ? { timezone: request.timezone } : {}),
    ...(request.displayCurrency !== undefined
      ? { display_currency: request.displayCurrency }
      : {}),
    ...(request.personalShareCapCents !== undefined
      ? { personal_share_cap_cents: request.personalShareCapCents }
      : {}),
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from(USERS_TABLE.USERS)
    .update(payload)
    .eq(USERS_COLUMN.ID, userId)
    .select(COMMON_DB_SELECT.ALL)
    .single();
}

export const usersService = {
  getById,
  listByIds,
  ensureProfile,
  updateProfile,
};
