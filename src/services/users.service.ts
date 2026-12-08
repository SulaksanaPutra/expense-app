import type { UpdateUserProfileRequest } from "@/dto/users";
import { sessionService } from "@/services/session.service";
import type { User, UserUpdate } from "@/types";

async function getById(userId: string): Promise<User> {
  const supabase = await sessionService.getClient();
  return supabase.from("users").select("*").eq("id", userId).single();
}

async function listByIds(userIds: string[]): Promise<User[]> {
  const uniqueIds = Array.from(new Set(userIds));
  const supabase = await sessionService.getClient();
  return supabase.from("users").select("*").in("id", uniqueIds);
}

async function ensureProfile(input: {
  id: string;
  email: string;
  fullName: string;
}): Promise<void> {
  const supabase = await sessionService.getClient();
  await supabase.from("users").upsert(
    {
      id: input.id,
      email: input.email,
      full_name: input.fullName,
    },
    { onConflict: "id", ignoreDuplicates: true },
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
    .from("users")
    .update(payload)
    .eq("id", userId)
    .select("*")
    .single();
}

export const usersService = {
  getById,
  listByIds,
  ensureProfile,
  updateProfile,
};
