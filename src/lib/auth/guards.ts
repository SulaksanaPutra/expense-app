import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { sanitizeRedirectPath } from "./redirects";

export function hasSupabaseEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export const getAuthenticatedUser = cache(async (): Promise<User | null> => {
  await cookies();

  if (!hasSupabaseEnv()) {
    return null;
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    return user ?? null;
  } catch (err) {
    console.error("[auth/guards] Failed to resolve authenticated user", err);
    return null;
  }
});

export async function requireAuthenticatedUser(
  currentPath?: string,
): Promise<User> {
  const user = await getAuthenticatedUser();
  if (!user) {
    const safeNext = currentPath
      ? sanitizeRedirectPath(currentPath, "")
      : "";
    if (safeNext) {
      redirect(`/login?next=${encodeURIComponent(safeNext)}`);
    }
    redirect("/login");
  }

  return user;
}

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

  if (membership.status !== "ACTIVE" || membership.role !== "ADMIN") {
    throw new AccessDeniedError({ code: errorCode });
  }
}

export async function assertActiveGroupMember<T extends { status: string }>(
  loadUserId: () => Promise<string>,
  loadMembership: (userId: string) => Promise<T>,
  errorCode = "GROUP_MEMBER_REQUIRED",
): Promise<T> {
  const userId = await loadUserId();
  const membership = await loadMembership(userId);
  if (membership.status !== "ACTIVE") {
    throw new AccessDeniedError({ code: errorCode });
  }
  return membership;
}
