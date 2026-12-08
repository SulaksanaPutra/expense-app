import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import type { GroupMember, User } from "@/types";
import type { Database } from "@/types/database";

export const getRequestSupabaseClient = cache(
  async (): Promise<SupabaseClient<Database> | null> => {
    if (!hasSupabaseEnv()) {
      return null;
    }
    return createClient();
  },
);

export const getAuthenticatedUserId = cache(async (): Promise<string | null> => {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return null;
  }

  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return null;
    }
    return user.id;
  } catch {
    return null;
  }
});

export const getAuthenticatedProfile = cache(async (): Promise<User | null> => {
  const [supabase, userId] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
  ]);
  if (!supabase || !userId) {
    return null;
  }

  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }
  return data;
});

export const getAuthenticatedMemberships = cache(
  async (): Promise<GroupMember[]> => {
    const [supabase, userId] = await Promise.all([
      getRequestSupabaseClient(),
      getAuthenticatedUserId(),
    ]);
    if (!supabase || !userId) {
      return [];
    }

    const { data, error } = await supabase
      .from("group_members")
      .select("*")
      .eq("user_id", userId);

    if (error || !data) {
      return [];
    }
    return data;
  },
);

export async function resolveRateLimitActorKey(): Promise<string> {
  const userId = await getAuthenticatedUserId();
  return userId ?? "anonymous";
}
