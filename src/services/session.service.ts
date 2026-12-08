import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { UnauthenticatedError } from "@/lib/errors";
import {
  createWrappedAdminClient,
  type AdminSupabaseClient,
} from "@/lib/supabase/admin";
import {
  createWrappedClient,
  type WrappedServerSupabaseClient,
} from "@/lib/supabase/server";

export type RequestSupabaseClient = WrappedServerSupabaseClient;
export type RequestAdminSupabaseClient = AdminSupabaseClient;

interface RequestSessionStore {
  supabaseClientPromise?: Promise<RequestSupabaseClient>;
  adminClientPromise?: Promise<RequestAdminSupabaseClient>;
  userIdPromise?: Promise<string | null>;
}

const requestSessionStorage = new AsyncLocalStorage<RequestSessionStore>();

function runWithRequestSessionCache<T>(fn: () => Promise<T>): Promise<T> {
  return requestSessionStorage.run({}, fn);
}

async function resolveClientUncached(): Promise<RequestSupabaseClient> {
  return createWrappedClient();
}

const getClient = cache(async (): Promise<RequestSupabaseClient> => {
  const store = requestSessionStorage.getStore();
  if (store) {
    if (!store.supabaseClientPromise) {
      store.supabaseClientPromise = resolveClientUncached();
    }
    return store.supabaseClientPromise;
  }
  return resolveClientUncached();
});

async function resolveAdminClientUncached(): Promise<RequestAdminSupabaseClient> {
  return createWrappedAdminClient();
}

const getAdminClient = cache(async (): Promise<RequestAdminSupabaseClient> => {
  const store = requestSessionStorage.getStore();
  if (store) {
    if (!store.adminClientPromise) {
      store.adminClientPromise = resolveAdminClientUncached();
    }
    return store.adminClientPromise;
  }
  return resolveAdminClientUncached();
});

async function resolveOptionalUserIdUncached(): Promise<string | null> {
  const supabase = await getClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return null;
  }
  return user.id;
}

const getOptionalUserId = cache(async (): Promise<string | null> => {
  const store = requestSessionStorage.getStore();
  if (store) {
    if (!store.userIdPromise) {
      store.userIdPromise = resolveOptionalUserIdUncached();
    }
    return store.userIdPromise;
  }
  return resolveOptionalUserIdUncached();
});

async function getUserId(): Promise<string> {
  const userId = await getOptionalUserId();
  if (!userId) {
    throw new UnauthenticatedError();
  }
  return userId;
}

async function resolveRateLimitActorKey(): Promise<string> {
  const userId = await getOptionalUserId();
  return userId ?? "anonymous";
}

export const sessionService = {
  getClient,
  getAdminClient,
  getUserId,
  getOptionalUserId,
  resolveRateLimitActorKey,
  runWithRequestSessionCache,
};
