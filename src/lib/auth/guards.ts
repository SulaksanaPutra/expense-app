import { cache } from "react";
import { cookies } from "next/headers";
import type { User } from "@supabase/supabase-js";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { isE2EMockSupabaseEnabled } from "@/lib/supabase/mock";
import { createClient } from "@/lib/supabase/server";

export function hasSupabaseEnv(): boolean {
  if (isE2EMockSupabaseEnabled()) {
    return true;
  }
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
  );
}

export const getAuthenticatedUser = cache(async (): Promise<User | null> => {
  await cookies();

  if (!hasSupabaseEnv()) {
    return null;
  }

  let resolvedUser: User | null = null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (!error) {
      resolvedUser = user ?? null;
    }
  } catch (err) {
    console.error("[auth/guards] Failed to resolve authenticated user", err);
  }
  return resolvedUser;
});

export async function assertActiveGroupAdmin(
  loadMembership: () => Promise<{ status: string; role: string }>,
  errorCode = "ADMIN_REQUIRED",
): Promise<void> {
  let membership: { status: string; role: string };
  try {
    membership = await loadMembership();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      throw new AccessDeniedError({ code: errorCode });
    }
    throw err;
  }

  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    throw new AccessDeniedError({ code: errorCode });
  }
}

export async function assertActiveGroupMember<T extends { status: string }>(
  loadUserId: () => Promise<string>,
  loadMembership: (userId: string) => Promise<T>,
  errorCode = "GROUP_MEMBER_REQUIRED",
): Promise<T> {
  const userId = await loadUserId();
  if (typeof userId !== "string" || !userId.trim()) {
    throw new AccessDeniedError({ code: errorCode });
  }

  const membership = await loadMembership(userId);
  if (!membership || membership.status !== "ACTIVE") {
    throw new AccessDeniedError({ code: errorCode });
  }
  return membership;
}
