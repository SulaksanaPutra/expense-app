import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import type { GroupMember, User } from "@/types";

export type RequestSupabaseClient = Awaited<ReturnType<typeof createClient>>;

interface RequestSessionStore {
  supabaseClientPromise?: Promise<RequestSupabaseClient | null>;
  userIdPromise?: Promise<string | null>;
  profilePromise?: Promise<User | null>;
  membershipsPromise?: Promise<GroupMember[]>;
}

const requestSessionStorage = new AsyncLocalStorage<RequestSessionStore>();

export function runWithRequestSessionCache<T>(
  fn: () => Promise<T>,
): Promise<T> {
  return requestSessionStorage.run({}, fn);
}

async function resolveRequestSupabaseClientUncached(): Promise<RequestSupabaseClient | null> {
  if (!hasSupabaseEnv()) {
    return null;
  }
  return createClient();
}

export const getRequestSupabaseClient = cache(
  async (): Promise<RequestSupabaseClient | null> => {
    const store = requestSessionStorage.getStore();
    if (store) {
      if (!store.supabaseClientPromise) {
        store.supabaseClientPromise = resolveRequestSupabaseClientUncached();
      }
      return store.supabaseClientPromise;
    }
    return resolveRequestSupabaseClientUncached();
  },
);

async function resolveAuthenticatedUserIdUncached(): Promise<string | null> {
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
}

export const getAuthenticatedUserId = cache(async (): Promise<string | null> => {
  const store = requestSessionStorage.getStore();
  if (store) {
    if (!store.userIdPromise) {
      store.userIdPromise = resolveAuthenticatedUserIdUncached();
    }
    return store.userIdPromise;
  }
  return resolveAuthenticatedUserIdUncached();
});

async function resolveAuthenticatedProfileUncached(): Promise<User | null> {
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
}

export const getAuthenticatedProfile = cache(async (): Promise<User | null> => {
  const store = requestSessionStorage.getStore();
  if (store) {
    if (!store.profilePromise) {
      store.profilePromise = resolveAuthenticatedProfileUncached();
    }
    return store.profilePromise;
  }
  return resolveAuthenticatedProfileUncached();
});

async function resolveAuthenticatedMembershipsUncached(): Promise<
  GroupMember[]
> {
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
}

export const getAuthenticatedMemberships = cache(
  async (): Promise<GroupMember[]> => {
    const store = requestSessionStorage.getStore();
    if (store) {
      if (!store.membershipsPromise) {
        store.membershipsPromise = resolveAuthenticatedMembershipsUncached();
      }
      return store.membershipsPromise;
    }
    return resolveAuthenticatedMembershipsUncached();
  },
);

export async function resolveRateLimitActorKey(): Promise<string> {
  const userId = await getAuthenticatedUserId();
  return userId ?? "anonymous";
}
